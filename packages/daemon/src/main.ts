#!/usr/bin/env bun
import {
  DaemonConfig,
  daemonConfigFile,
  daemonJoinFile,
} from "@devbox/machine/daemon-config.ts";
import { hintOf } from "@devbox/machine/errors.ts";
import { Report } from "@devbox/machine/fleet.ts";
import { Host } from "@devbox/machine/host.ts";
import { Http } from "@devbox/machine/http.ts";
import { tailnet } from "@devbox/machine/machines.ts";
import { Output } from "@devbox/machine/output.ts";
import { fingerprint, isRootOp } from "@devbox/machine/signed.ts";
import type { RootOp } from "@devbox/machine/signed.ts";
import type { SelfKind } from "@devbox/machine/vitals.ts";
import { HostFrame } from "@devbox/machine/wire.ts";
import { BunRuntime, BunServices } from "@effect/platform-bun";
import {
  Cause,
  Effect,
  FileSystem,
  Layer,
  Option,
  Runtime,
  Schema,
} from "effect";
import { CliConfig, CliError, Command, GlobalFlag } from "effect/cli";

import packageJson from "../package.json" with { type: "json" };
import { actionLogFile } from "./action-log.ts";
import { answerer } from "./answer.ts";
import { dial } from "./dial.ts";
import { enroll, enrollWithCode } from "./enroll.ts";
import { inventoryReader } from "./host/inventory.ts";
import { rosterOf } from "./report.ts";
import { kindHere } from "./spoke.ts";
import { disconnect, uninstall } from "./uninstall.ts";
import { etcFlag, stateFlag } from "./unit.ts";

/** Settings `devboxd` cannot run without, missing or not as it reads them. */
export class SettingsError extends Schema.TaggedError<SettingsError>()(
  "SettingsError",
  { message: Schema.String }
) {}

const JsonObject = Schema.fromJsonString(
  Schema.Record(Schema.String, Schema.Unknown)
);

const readText = (file: string, what: string) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;

    return yield* fs.readFileString(file).pipe(
      Effect.mapError(
        (error) =>
          new SettingsError({
            message:
              error.reason._tag === "NotFound"
                ? `there is no ${what} in ${file}`
                : `cannot read ${file}: ${error.reason._tag}`,
          })
      )
    );
  });

const firstWrongKey = (settings: typeof JsonObject.Type) =>
  Object.entries(DaemonConfig.fields).find(([key, field]) =>
    Option.isNone(Schema.decodeUnknownOption(field)(settings[key]))
  )?.[0];

/** devboxd's settings, with the ops it allows apart from the names in `ops` it does not do. */
export interface Settings extends Omit<DaemonConfig, "ops"> {
  readonly ops: readonly RootOp[];
  readonly ignored: readonly string[];
}

/**
 * The settings in `<etc>/daemon.json`. A file that is missing, unreadable, or not as `DaemonConfig`
 * says, fails with the first key that is wrong, and never with a value, since a value may be a key.
 */
export const readSettings = (etc: string) =>
  Effect.gen(function* () {
    const file = daemonConfigFile(etc);
    const text = yield* readText(file, "settings file");
    const json = Schema.decodeUnknownOption(JsonObject)(text);

    if (Option.isNone(json)) {
      return yield* new SettingsError({
        message: `${file} is not a JSON object`,
      });
    }

    const settings = Schema.decodeUnknownOption(DaemonConfig)(json.value);

    if (Option.isNone(settings)) {
      const key = firstWrongKey(json.value);

      return yield* new SettingsError({
        message:
          key === undefined
            ? `${file} does not hold devboxd's settings`
            : `${file} has no valid "${key}"`,
      });
    }

    return {
      ...settings.value,
      hubUrl: settings.value.hubUrl.replace(/\/$/u, ""),
      ops: settings.value.ops.filter(isRootOp),
      ignored: settings.value.ops.filter((op) => !isRootOp(op)),
    } satisfies Settings;
  });

const hasJoinToken = (file: string) =>
  Effect.gen(function* () {
    const text = yield* readText(file, "join token");

    if (text.trim() === "") {
      return yield* new SettingsError({
        message: `${file} holds no join token`,
      });
    }
  });

interface Reporting {
  readonly name: string;
  readonly kind: SelfKind;
  readonly trusts: readonly string[];
}

/** What the daemon tells the hub each minute, as the frame it sends. Its disk is the one at `/`. */
export const daemonReport = (reporting: Reporting, hubMs: number | null) =>
  Effect.gen(function* () {
    const host = yield* Host;

    const [nodes, vitals] = yield* Effect.all([tailnet, host.vitals("/")], {
      concurrency: 2,
    });

    return Schema.encodeSync(Report)({
      ...reporting,
      hubMs,
      vitals,
      devbox: { version: packageJson.version, commit: null },
      daemon: { version: packageJson.version },
      t3: null,
      links: [],
      platform: null,
      tailnet: Option.getOrNull(Option.map(nodes, rosterOf)),
    });
  });

const run = Command.make(
  "run",
  {
    etc: etcFlag,
    state: stateFlag,
  },
  ({ etc, state }) =>
    Effect.gen(function* () {
      const settings = yield* readSettings(etc);
      const joinFile = daemonJoinFile(state);
      yield* hasJoinToken(joinFile);
      const host = yield* Host;

      if (settings.ignored.length > 0) {
        yield* (yield* Output).log(
          `devboxd: allows none of ${settings.ignored.map((op) => JSON.stringify(op)).join(", ")} from ${daemonConfigFile(etc)}'s ops, since it does not do them`
        );
      }

      const kind = yield* kindHere;
      const inventory = inventoryReader();

      const reporting = {
        kind,
        name: settings.name ?? host.hostname,
        trusts: settings.trust.map(fingerprint),
      } satisfies Reporting;

      return yield* dial({
        joinFile,
        hub: settings.hubUrl,
        who: "devboxd",
        rejoin: `make a new code on the hub's page and run enroll again with this machine's other flags: ${enrollWithCode(settings.hubUrl)}`,
        report: (hubMs) => daemonReport(reporting, hubMs),
        afterReport: Effect.map(inventory, (inv) =>
          Schema.encodeSync(HostFrame)({
            kind: "host",
            host: { ...inv, ops: settings.ops },
          })
        ),
        answer: answerer({
          trust: settings.trust,
          ops: settings.ops,
          log: actionLogFile(host.rootDir),
        }),
      });
    })
).pipe(
  Command.withDescription(
    "Report this machine to the hub in daemon.json each minute, with its disks, processes, services, listening ports and pending updates, and do the ops daemon.json allows when a hub it trusts asks"
  )
);

/** `devboxd`, the agent each machine runs to report to its hub. */
export const devboxd = Command.make("devboxd").pipe(
  Command.withDescription(
    "Report this machine to a devbox hub, over one socket it dials"
  ),
  Command.withSubcommands([run, enroll, disconnect, uninstall])
);

const isHelp = (error: unknown): error is CliError.ShowHelp =>
  CliError.isCliError(error) && error._tag === "ShowHelp";

/** Runs `devboxd` with `args`, and gives the code it exits with. */
export const runDaemon = (args: readonly string[]) =>
  Command.runWith(devboxd, { version: packageJson.version })(args).pipe(
    Effect.as(0),
    Effect.catch((error) =>
      Effect.gen(function* () {
        if (isHelp(error)) {
          return error.errors.length === 0 ? 0 : 2;
        }

        yield* (yield* Output).error(error.message, hintOf(error));

        return Runtime.getErrorExitCode(error);
      })
    ),
    Effect.catchCause((cause) =>
      Effect.gen(function* () {
        yield* (yield* Output).error(String(Cause.squash(cause)));

        return 1;
      })
    ),
    Effect.provide(
      CliConfig.layer({ builtIns: [GlobalFlag.Help, GlobalFlag.Version] })
    )
  );

if (import.meta.main) {
  BunRuntime.runMain(
    runDaemon(process.argv.slice(2)).pipe(
      Effect.flatMap((code) =>
        Effect.sync(() => {
          process.exitCode = code;
        })
      ),
      Effect.provide(
        Layer.mergeAll(Output.layer, Host.layer, Http.layer).pipe(
          Layer.provideMerge(BunServices.layer)
        )
      )
    )
  );
}
