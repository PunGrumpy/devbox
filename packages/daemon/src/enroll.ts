import { HubUrl, Name } from "@devbox/machine/config.ts";
import {
  daemonConfigFile,
  daemonJoinFile,
  LocalUser,
} from "@devbox/machine/daemon-config.ts";
import type { DaemonConfig, Workspace } from "@devbox/machine/daemon-config.ts";
import { Host } from "@devbox/machine/host.ts";
import { Output } from "@devbox/machine/output.ts";
import {
  isRootOp,
  PublicKey,
  ROOT_OPS,
  WORKSPACE_ENTRY,
} from "@devbox/machine/signed.ts";
import { DAEMON_UNIT } from "@devbox/machine/unit-names.ts";
import { carriedUserFile } from "@devbox/machine/workspace.ts";
import { Config, Effect, FileSystem, Option, Redacted } from "effect";
import { Command, Flag } from "effect/cli";

import { accountOf } from "./account.ts";
import { settleActionLogDir } from "./action-log.ts";
import { joinHub } from "./dial.ts";
import { adoptCheck } from "./enroll-check.ts";
import {
  settingsText,
  settleWorkspaceFile,
  workspaceFileIn,
  workspaceNamedIn,
} from "./settings.ts";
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

const OPS = [...ROOT_OPS, WORKSPACE_ENTRY];

/**
 * The ops a comma list names, each once, or why it is refused: a name that is neither in `ROOT_OPS`
 * nor the workspace's entry, said with the names it takes.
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

  const unknown = names.find(
    (name) => !isRootOp(name) && name !== WORKSPACE_ENTRY
  );

  return unknown === undefined
    ? Effect.succeed<readonly string[]>(names)
    : Effect.fail(
        new ServiceError({
          message: `--ops names ${JSON.stringify(unknown)}, which is not an op devboxd does`,
          hint: `name any of ${OPS.join(", ")}, with a comma between`,
        })
      );
};

/** What `--workspace` takes to give up the workspace `daemon.json` names. */
export const NO_WORKSPACE_USER = "none";

interface Naming {
  readonly etc: string;
  readonly named: Option.Option<string>;
  readonly hub: string;
  readonly trust: readonly string[];
}

const workspaceOf = ({ etc, named, hub, trust }: Naming) =>
  Effect.gen(function* () {
    if (Option.isNone(named)) {
      const before = yield* workspaceNamedIn(etc);

      if (before === null) {
        return null;
      }

      return yield* new ServiceError({
        message: `${daemonConfigFile(etc)} names the workspace of ${before.user}, and this run names none`,
        hint: `run this again with --workspace ${before.user} to keep it, or --workspace ${NO_WORKSPACE_USER} to give it up`,
      });
    }

    if (named.value === NO_WORKSPACE_USER) {
      return null;
    }

    if (trust.length === 0) {
      return yield* new ServiceError({
        message:
          "--workspace needs a --trust, the key of the hub that may ask for the workspace",
        hint: "give the key devbox hub key prints as --trust=<key>",
      });
    }

    const account = yield* accountOf(named.value);

    if (Option.isNone(account)) {
      return yield* new ServiceError({
        message: `there is no user ${named.value} here`,
        hint: "name the local user T3 Code and the agents run as",
      });
    }

    if (account.value.uid === 0) {
      return yield* new ServiceError({
        message: `${named.value} is uid 0, and devboxd carries no workspace as root`,
        hint: "name the local user T3 Code and the agents run as",
      });
    }

    yield* adoptCheck(account.value, hub, trust);

    const workspace: Workspace = { user: account.value.name };

    return workspace;
  });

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
    workspace: Flag.String("workspace").pipe(
      Flag.withDescription(
        `the local user whose side of this machine devboxd carries, or ${NO_WORKSPACE_USER} to give up the one daemon.json names. Without it, a daemon.json that names one is refused`
      ),
      Flag.withSchema(LocalUser),
      Flag.optional
    ),
    name: Flag.String("name").pipe(
      Flag.withDescription("the name to report, the hostname when not given"),
      Flag.withSchema(Name),
      Flag.optional
    ),
    etc: etcFlag,
    state: stateFlag,
  },
  ({ hub, trust, ops, workspace: named, name, etc, state }) =>
    Effect.gen(function* () {
      const allowed = yield* opsOf(ops);
      yield* asRootWithSystemd("enroll");
      const host = yield* Host;
      const out = yield* Output;
      const workspace = yield* workspaceOf({ etc, named, hub, trust });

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
        workspace,
        ops: allowed,
        ...Option.match(name, {
          onNone: () => ({}),
          onSome: (n) => ({ name: n }),
        }),
      } satisfies DaemonConfig;

      const settingsChanged = yield* settleFile(
        daemonConfigFile(etc),
        settingsText(settings),
        0o600
      );

      const workspaceChanged = yield* settleWorkspaceFile(etc, workspace);
      const unitFile = daemonUnitPath(host.etc);

      const unitChanged = yield* settleFile(
        unitFile,
        daemonUnitFile(host.self, { etc, state }, workspace !== null),
        0o644
      );

      for (const [changed, file] of [
        [settingsChanged, daemonConfigFile(etc)],
        [workspaceChanged && workspace !== null, workspaceFileIn(etc)],
        [unitChanged, unitFile],
      ] as const) {
        if (changed) {
          yield* out.log(`wrote ${file}`);
        }
      }

      if (workspaceChanged && workspace === null) {
        yield* out.log(`removed ${workspaceFileIn(etc)}`);
      }

      if (
        workspace !== null &&
        workspaceFileIn(etc) !== carriedUserFile(host.etc)
      ) {
        yield* out.warn(
          `devbox up reads ${carriedUserFile(host.etc)} alone, so as ${workspace.user} it will not see that devboxd carries that user: --etc names ${etc}`
        );
      }

      const did = yield* runUnit(
        tokenChanged || settingsChanged || workspaceChanged || unitChanged,
        unitChanged
      );

      yield* out.success(
        workspace === null
          ? `${did}, reporting this machine to ${hub} as root`
          : `${did}, reporting this machine to ${hub} as root, and carrying the workspace of ${workspace.user}`
      );
    })
).pipe(
  Command.withDescription(
    `Join a hub and install devboxd.service, which runs devboxd as root and reports this machine to that hub. The one-time code from the hub's page comes in ${JOIN_VARIABLE} alone, never as a flag, so no process list or sudo log shows it: ${enrollWithCode("https://hub.example.com")}. Without it, the token already saved is kept`
  )
);
