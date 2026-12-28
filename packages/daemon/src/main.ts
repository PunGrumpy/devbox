#!/usr/bin/env bun

import {
  DaemonConfig,
  daemonConfigFile,
  daemonJoinFile,
} from "@devbox/machine/daemon-config.ts";
import { Report } from "@devbox/machine/fleet.ts";
import { Host } from "@devbox/machine/host.ts";
import { Http } from "@devbox/machine/http.ts";
import { tailnet } from "@devbox/machine/machines.ts";
import { exitCodeOf, Output } from "@devbox/machine/output.ts";
import {
  fingerprint,
  isRootOp,
  WORKSPACE_ENTRY,
} from "@devbox/machine/signed.ts";
import type { RootOp } from "@devbox/machine/signed.ts";
import type { SelfKind, WorkspaceStatus } from "@devbox/machine/vitals.ts";
import * as BunRuntime from "@effect/platform-bun/BunRuntime";
import * as BunServices from "@effect/platform-bun/BunServices";
import { Effect, FileSystem, Layer, Option, Schema } from "effect";
import { CliConfig, Command, GlobalFlag } from "effect/cli";

import packageJson from "../package.json" with { type: "json" };
import { actionLogFile } from "./action-log.ts";
import { carryWorkspace, hubConnectedIn } from "./agent-socket.ts";
import { answerer } from "./answer.ts";
import type { Allowing, Carried } from "./answer.ts";
import { backup } from "./backup-command.ts";
import { connectionsHere, NO_CONNECTIONS } from "./connections/connections.ts";
import { databasesHere } from "./databases/databases.ts";
import { VISITOR_PORTS } from "./deploy/files.ts";
import { projectsHere } from "./deploy/projects.ts";
import { dial } from "./dial.ts";
import { enroll, enrollWithCode } from "./enroll.ts";
import { hostFrameOf } from "./host/frame.ts";
import { inventoryReader } from "./host/inventory.ts";
import { dropTrust, heldJoin, isFrom } from "./join.ts";
import { rosterOf } from "./report.ts";
import { settleWorkspaceFile } from "./settings.ts";
import { kindHere } from "./spoke.ts";
import { disconnect, uninstall } from "./uninstall.ts";
import { etcFlag, runtimeFlag, stateFlag } from "./unit.ts";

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

/**
 * devboxd's settings: root's ops it allows, whether `ops` holds the workspace's entry, and apart
 * from both, the names in `ops` it does not do.
 */
export interface Settings extends Omit<DaemonConfig, "ops"> {
  readonly ops: readonly RootOp[];
  readonly workspaceAllowed: boolean;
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
      workspaceAllowed: settings.value.ops.includes(WORKSPACE_ENTRY),
      ignored: settings.value.ops.filter(
        (op) => !isRootOp(op) && op !== WORKSPACE_ENTRY
      ),
    } satisfies Settings;
  });

interface Reporting {
  readonly name: string;
  readonly kind: SelfKind;
  readonly trusts: readonly string[];
  readonly workspace?: WorkspaceStatus;
}

/**
 * What the daemon tells the hub each minute, as the frame it sends. Its disk is the one at `/`, and
 * the workspace it carries, if any, is as its link says now.
 */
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

const settleWorkspace = (
  { etc, runtime }: { readonly etc: string; readonly runtime: string },
  settings: Settings
) =>
  Effect.gen(function* () {
    const out = yield* Output;

    yield* settleWorkspaceFile(etc, settings.workspace).pipe(
      Effect.catch(({ message }) => out.log(`devboxd: ${message}`))
    );

    if (settings.workspace === null) {
      return null;
    }

    const { user } = settings.workspace;

    const carried: Carried = {
      user,
      allowed: settings.workspaceAllowed,
      link: yield* carryWorkspace({ user, runtime }),
      hubUrl: settings.hubUrl,
    };

    return carried;
  });

const CHANGES_GAP_MS = 1000;

const markConnected = (runtime: string) => (now: boolean) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const file = hubConnectedIn(runtime);

    yield* now
      ? fs.writeFileString(file, "", { mode: 0o644 })
      : fs.remove(file, { force: true });
  }).pipe(Effect.ignore);

const run = Command.make(
  "run",
  {
    etc: etcFlag,
    state: stateFlag,
    runtime: runtimeFlag,
  },
  ({ etc, state, runtime }) =>
    Effect.gen(function* () {
      const settings = yield* readSettings(etc);
      const joinFile = daemonJoinFile(state);
      const host = yield* Host;

      if (settings.ignored.length > 0) {
        yield* (yield* Output).log(
          `devboxd: allows none of ${settings.ignored.map((op) => JSON.stringify(op)).join(", ")} from ${daemonConfigFile(etc)}'s ops, since it does not do them`
        );
      }

      const carried = yield* settleWorkspace({ etc, runtime }, settings);

      const projects = yield* projectsHere({
        etc,
        state,
        ports: VISITOR_PORTS,
      });

      const databases = yield* databasesHere({ etc, state }, projects);

      const connections = settings.ops.includes("connections")
        ? yield* connectionsHere
        : NO_CONNECTIONS;

      const kind = yield* kindHere;
      const inventory = inventoryReader();
      let { trust } = settings;

      const reporting = Effect.gen(function* () {
        const now: Reporting = {
          kind,
          name: settings.name ?? host.hostname,
          trusts: trust.map(fingerprint),
        };

        return carried === null
          ? now
          : ({
              ...now,
              workspace: yield* carried.link.status,
            } satisfies Reporting);
      });

      const allowing: Allowing = {
        trust,
        runs: { connections, databases, projects },
        ops: settings.ops,
        log: actionLogFile(host.rootDir),
        untrust: (key) =>
          Effect.tap(dropTrust({ etc, state }, key), (left) =>
            Effect.sync(() => {
              if (Option.isSome(left)) {
                trust = left.value;
              }
            })
          ),
      };

      return yield* dial({
        joinFile,
        hub: settings.hubUrl,
        token: Effect.map(heldJoin({ etc, state }), (held) =>
          Option.filter(held.token, () => isFrom(held, settings.hubUrl))
        ),
        who: "devboxd",
        rejoin: `make a new code on the hub's page and run enroll again with this machine's other flags: ${enrollWithCode(settings.hubUrl)}`,
        report: (hubMs) =>
          Effect.flatMap(reporting, (now) => daemonReport(now, hubMs)),
        afterReport: Effect.gen(function* () {
          const inv = yield* inventory;

          return hostFrameOf({
            ...inv,
            projects: yield* projects.list,
            databases: yield* databases.list,
            ops: settings.workspaceAllowed
              ? [...settings.ops, WORKSPACE_ENTRY]
              : settings.ops,
          });
        }),
        answer: answerer(
          carried === null ? allowing : { ...allowing, workspace: carried }
        ),
        pushed: [
          Effect.as(
            Effect.andThen(
              Effect.raceFirst(projects.changed, databases.changed),
              Effect.sleep(CHANGES_GAP_MS)
            ),
            { kind: "report" }
          ),
          ...(carried === null ? [] : [carried.link.pushed]),
        ],
        connected:
          carried === null ? () => Effect.void : markConnected(runtime),
      });
    }).pipe(Effect.scoped)
).pipe(
  Command.withDescription(
    "Report this machine to the hub in daemon.json each minute, with its disks, processes, services, listening ports and pending updates, do the ops daemon.json allows when a hub it trusts asks, and carry the workspace it names: the socket its agent connects to, and the requests a hub makes of it"
  )
);

/** `devboxd`, the agent each machine runs to report to its hub. */
export const devboxd = Command.make("devboxd").pipe(
  Command.withDescription(
    "Report this machine to a devbox hub, over one socket it dials"
  ),
  Command.withSubcommands([run, enroll, backup, disconnect, uninstall])
);

/** Runs `devboxd` with `args`, and gives the code it exits with. */
export const runDaemon = (args: readonly string[]) =>
  exitCodeOf(
    Command.runWith(devboxd, { version: packageJson.version })(args)
  ).pipe(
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
