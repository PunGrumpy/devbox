import { HubUrl, Name } from "@devbox/machine/config.ts";
import {
  DaemonConfig,
  daemonConfigFile,
  daemonJoinFile,
} from "@devbox/machine/daemon-config.ts";
import { Host } from "@devbox/machine/host.ts";
import { Output } from "@devbox/machine/output.ts";
import { isRootOp, PublicKey, ROOT_OPS } from "@devbox/machine/signed.ts";
import type { RootOp } from "@devbox/machine/signed.ts";
import { DAEMON_UNIT } from "@devbox/machine/unit-names.ts";
import { Config, Effect, FileSystem, Option, Redacted, Schema } from "effect";
import { Command, Flag } from "effect/cli";

import { settleActionLogDir } from "./action-log.ts";
import { joinHub } from "./dial.ts";
import {
  asRootWithSystemd,
  daemonUnitFile,
  daemonUnitPath,
  etcFlag,
  ServiceError,
  settleFile,
  stateFlag,
  systemctl,
  unitSays,
} from "./unit.ts";

/** The variable a join code reaches `devboxd enroll` in, so no process list or sudo log shows it. */
export const JOIN_VARIABLE = "DEVBOX_JOIN";

/** The command that gives `devboxd enroll` a code for `hub`, with sudo passing it on. */
export const enrollWithCode = (hub: string) =>
  `${JOIN_VARIABLE}=<code> sudo --preserve-env=${JOIN_VARIABLE} devboxd enroll --hub ${hub}`;

const tokenIn = (file: string) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const text = yield* fs.readFileString(file).pipe(Effect.option);

    return Option.filter(
      Option.map(text, (t) => t.trim()),
      (t) => t !== ""
    );
  });

const codeFromEnv = Effect.gen(function* () {
  const code = yield* Config.option(Config.Redacted(JOIN_VARIABLE)).pipe(
    Effect.orElseSucceed(Option.none<Redacted.Redacted>)
  );

  return Option.filter(code, (c) => Redacted.value(c) !== "");
});

/**
 * The ops a comma list names, each once, or why it is refused: a name `ROOT_OPS` does not hold,
 * said with the names it does.
 */
export const opsOf = (list: string) => {
  const names = [
    ...new Set(
      list
        .split(",")
        .map((name) => name.trim())
        .filter((name) => name !== "")
    ),
  ];

  const unknown = names.find((name) => !isRootOp(name));

  return unknown === undefined
    ? Effect.succeed<readonly RootOp[]>(names.filter(isRootOp))
    : Effect.fail(
        new ServiceError({
          message: `--ops names ${JSON.stringify(unknown)}, which is not an op devboxd does`,
          hint: `name any of ${ROOT_OPS.join(", ")}, with a comma between`,
        })
      );
};

interface Joining {
  readonly hub: string;
  readonly code: Option.Option<Redacted.Redacted>;
  readonly state: string;
}

const settleToken = ({ hub, code, state }: Joining) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const out = yield* Output;
    const file = daemonJoinFile(state);
    const before = yield* tokenIn(file);

    if (Option.isSome(code)) {
      const name = yield* joinHub(hub, Redacted.value(code.value), file);
      yield* out.log(`joined the hub at ${hub} as ${name}`);
    } else if (Option.isNone(before)) {
      return yield* new ServiceError({
        message: `there is no join token in ${file}, and no code to trade for one`,
        hint: `make a code on the hub's page, and give it in ${JOIN_VARIABLE}: ${enrollWithCode(hub)}`,
      });
    }

    yield* fs.chmod(file, 0o600).pipe(
      Effect.mapError(
        (error) =>
          new ServiceError({
            message: `cannot set the mode of ${file}: ${error.reason._tag}`,
          })
      )
    );

    const after = yield* tokenIn(file);

    return Option.getOrUndefined(before) !== Option.getOrUndefined(after);
  });

const runUnit = (changed: boolean, unitChanged: boolean) =>
  Effect.gen(function* () {
    if (unitChanged) {
      yield* systemctl("daemon-reload");
    }

    if ((yield* unitSays("is-enabled")) !== "enabled") {
      yield* systemctl("enable", DAEMON_UNIT);
    }

    if ((yield* unitSays("is-active")) !== "active") {
      yield* systemctl("start", DAEMON_UNIT);

      return `started ${DAEMON_UNIT}`;
    }

    if (changed) {
      yield* systemctl("restart", DAEMON_UNIT);

      return `restarted ${DAEMON_UNIT}, since what it reads changed`;
    }

    return `${DAEMON_UNIT} already runs with these settings`;
  });

/**
 * `devboxd enroll`: joins a hub with the code in `DEVBOX_JOIN`, writes `daemon.json`, and installs `devboxd.service`,
 * which runs `devboxd run` as root. Run again with the same settings, it changes nothing. A state
 * directory it makes, only root can open, and one that was already there keeps its mode. The action
 * log's directory it makes, or sets back, as a directory only root opens, before it trades a code or
 * writes a setting, so an enroll that cannot keep the log changes nothing devboxd reads.
 */
export const enroll = Command.make(
  "enroll",
  {
    hub: Flag.String("hub").pipe(
      Flag.withDescription(
        "the hub to report to, such as https://hub.example.com"
      ),
      Flag.withSchema(HubUrl),
      Flag.map((url) => url.replace(/\/$/u, ""))
    ),
    trust: Flag.String("trust").pipe(
      Flag.withDescription(
        "a hub key, printed by `devbox hub key`, to take signed requests from (repeatable)"
      ),
      Flag.withSchema(PublicKey),
      Flag.atLeast(0)
    ),
    ops: Flag.String("ops").pipe(
      Flag.withDescription(
        `the ops a trusted hub may ask root to do here, with a comma between, from ${ROOT_OPS.join(", ")} (default none)`
      ),
      Flag.withDefault("")
    ),
    name: Flag.String("name").pipe(
      Flag.withDescription("the name to report, the hostname when not given"),
      Flag.withSchema(Name),
      Flag.optional
    ),
    etc: etcFlag,
    state: stateFlag,
  },
  ({ hub, trust, ops, name, etc, state }) =>
    Effect.gen(function* () {
      const allowed = yield* opsOf(ops);
      yield* asRootWithSystemd("enroll");
      const host = yield* Host;
      const out = yield* Output;

      yield* settleActionLogDir(host.rootDir).pipe(
        Effect.mapError(
          ({ message }) =>
            new ServiceError({
              message: `cannot keep devboxd's action log: ${message}`,
            })
        )
      );

      const tokenChanged = yield* settleToken({
        hub,
        state,
        code: yield* codeFromEnv,
      });

      const settings = {
        hubUrl: hub,
        trust,
        workspace: null,
        ops: allowed,
        ...Option.match(name, {
          onNone: () => ({}),
          onSome: (n) => ({ name: n }),
        }),
      } satisfies DaemonConfig;

      const settingsChanged = yield* settleFile(
        daemonConfigFile(etc),
        `${JSON.stringify(Schema.encodeSync(DaemonConfig)(settings), null, 2)}\n`,
        0o600
      );

      const unitFile = daemonUnitPath(host.etc);

      const unitChanged = yield* settleFile(
        unitFile,
        daemonUnitFile(host.self, { etc, state }),
        0o644
      );

      for (const [changed, file] of [
        [settingsChanged, daemonConfigFile(etc)],
        [unitChanged, unitFile],
      ] as const) {
        if (changed) {
          yield* out.log(`wrote ${file}`);
        }
      }

      const did = yield* runUnit(
        tokenChanged || settingsChanged || unitChanged,
        unitChanged
      );

      yield* out.success(`${did}, reporting this machine to ${hub} as root`);
    })
).pipe(
  Command.withDescription(
    `Join a hub and install devboxd.service, which runs devboxd as root and reports this machine to that hub. The one-time code from the hub's page comes in ${JOIN_VARIABLE} alone, never as a flag, so no process list or sudo log shows it: ${enrollWithCode("https://hub.example.com")}. Without it, the token already saved is kept`
  )
);
