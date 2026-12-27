import { HubUrl, Name } from "@devbox/machine/config.ts";
import {
  daemonConfigFile,
  daemonJoinFile,
  LocalUser,
} from "@devbox/machine/daemon-config.ts";
import type { DaemonConfig, Workspace } from "@devbox/machine/daemon-config.ts";
import { Host } from "@devbox/machine/host.ts";
import { Output } from "@devbox/machine/output.ts";
import { shellQuote } from "@devbox/machine/settings.ts";
import {
  isRootOp,
  PublicKey,
  ROOT_OPS,
  WORKSPACE_ENTRY,
} from "@devbox/machine/signed.ts";
import { DAEMON_UNIT } from "@devbox/machine/unit-names.ts";
import { carriedUserFile } from "@devbox/machine/workspace.ts";
import type { AdoptCheck } from "@devbox/machine/workspace.ts";
import { Config, Effect, FileSystem, Option, Redacted, Schema } from "effect";
import { Command, Flag } from "effect/cli";

import { accountOf } from "./account.ts";
import { settleActionLogDir } from "./action-log.ts";
import { adoptCheck, handOver } from "./enroll-check.ts";
import type { Adopting } from "./enroll-check.ts";
import { heldJoin, isFrom, settleJoin } from "./join.ts";
import type { Held } from "./join.ts";
import { sameOrigin } from "./leave.ts";
import {
  aloneWithSettings,
  isUnloaded,
  markLoaded,
  markUnloaded,
  settingsBefore,
  settingsText,
  settleWorkspaceFile,
  workspaceFileIn,
  workspaceNamedIn,
} from "./settings.ts";
import {
  asRootWithSystemd,
  daemonUnitFile,
  daemonUnitPath,
  DEFAULT_ETC,
  DEFAULT_STATE,
  etcFlag,
  holds,
  ServiceError,
  settleFile,
  stateFlag,
  systemctl,
  unitSays,
} from "./unit.ts";
import type { Places } from "./unit.ts";

/** The variable a join code reaches `devboxd enroll` in, so no process list or sudo log shows it. */
export const JOIN_VARIABLE = "DEVBOX_JOIN";

/** The command that gives `devboxd enroll` a code for `hub`, with sudo passing it on. */
export const enrollWithCode = (hub: string) =>
  `${JOIN_VARIABLE}=<code> sudo --preserve-env=${JOIN_VARIABLE} devboxd enroll --hub ${hub}`;

const codeFromEnv = Effect.gen(function* () {
  const code = yield* Config.option(Config.Redacted(JOIN_VARIABLE)).pipe(
    Effect.orElseSucceed(Option.none<Redacted.Redacted>)
  );

  return Option.filter(code, (c) => Redacted.value(c) !== "");
});

const OPS = [...ROOT_OPS, WORKSPACE_ENTRY];

const NONE = "none";

/**
 * The ops a comma list names, each once, and none for `none`, or why it is refused: a name that is
 * neither in `ROOT_OPS` nor the workspace's entry, said with the names it takes.
 */
export const opsOf = (list: string) => {
  const names = [
    ...new Set(
      (list.trim() === NONE ? "" : list)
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
          hint: `name any of ${OPS.join(", ")}, with a comma between, or ${NONE} alone`,
        })
      );
};

/** What `--workspace` takes to give up the workspace `daemon.json` names. */
export const NO_WORKSPACE_USER = NONE;

const NamedKey = Schema.Union([PublicKey, Schema.Literal(NONE)]);

const keysOf = (named: readonly string[]) =>
  Effect.gen(function* () {
    if (named.includes(NONE) && named.length > 1) {
      return yield* new ServiceError({
        message: `--trust ${NONE} trusts no hub key, and this run names one too`,
        hint: `give --trust ${NONE} alone, or only the keys`,
      });
    }

    return named.length === 0
      ? Option.none<readonly string[]>()
      : Option.some(named.filter((key) => key !== NONE));
  });

interface Naming {
  readonly etc: string;
  readonly named: Option.Option<string>;
  readonly hub: string;
  readonly trust: readonly string[];
}

interface Carrying extends Adopting {
  readonly side: AdoptCheck;
}

const carryingOf = ({ etc, named, hub, trust }: Naming) =>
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

    const adopting: Adopting = { account: account.value, hub, trust };

    return {
      ...adopting,
      side: yield* adoptCheck(adopting),
    } satisfies Carrying;
  });

interface Asked {
  readonly hub: string;
  readonly trust: readonly string[];
  readonly allowed: readonly string[];
  readonly name: Option.Option<string>;
  readonly code: Option.Option<Redacted.Redacted>;
  readonly etc: string;
  readonly state: string;
}

interface Given extends Omit<Asked, "trust" | "allowed"> {
  readonly trust: Option.Option<readonly string[]>;
  readonly allowed: Option.Option<readonly string[]>;
}

const lostOf = (before: DaemonConfig, asked: Asked) => {
  const keys = before.trust.filter((key) => !asked.trust.includes(key));
  const ops = before.ops.filter((op) => !asked.allowed.includes(op));

  return [
    ...keys.map((key) => `trusted the hub key ${key}`),
    ...(ops.length === 0 ? [] : [`allowed ${ops.join(", ")}`]),
    ...(before.name === undefined || Option.isSome(asked.name)
      ? []
      : [`named this machine ${before.name}`]),
  ];
};

const opsHeld = (
  before: DaemonConfig,
  { trust }: Given,
  named: Option.Option<string>
) => {
  const user = Option.getOrNull(
    Option.filter(named, (name) => name !== NO_WORKSPACE_USER)
  );

  const isTrusted = Option.match(trust, {
    onNone: () => true,
    onSome: (keys) => before.trust.some((key) => keys.includes(key)),
  });

  const isTheirs = (before.workspace?.user ?? null) === user;

  return before.ops.filter(
    (op) => isTrusted && (isTheirs || op !== WORKSPACE_ENTRY)
  );
};

const settledWith = (
  given: Given,
  held: Option.Option<DaemonConfig>,
  named: Option.Option<string>
) => {
  const before = Option.filter(held, ({ hubUrl }) =>
    sameOrigin(hubUrl, given.hub)
  );

  const orHeld = <A>(
    flag: Option.Option<A>,
    from: (config: DaemonConfig) => A
  ) => Option.orElse(flag, () => Option.map(before, from));

  const asked: Asked = {
    ...given,
    trust: Option.getOrElse(
      orHeld(given.trust, ({ trust }) => trust),
      () => []
    ),
    allowed: Option.getOrElse(
      orHeld(given.allowed, (config) => opsHeld(config, given, named)),
      () => []
    ),
    name: Option.orElse(given.name, () =>
      Option.flatMapNullishOr(before, ({ name }) => name)
    ),
  };

  const kept = [
    ...(Option.isSome(given.trust)
      ? []
      : asked.trust.map((key) => `--trust=${key}`)),
    ...(Option.isSome(given.allowed) || asked.allowed.length === 0
      ? []
      : [`--ops ${asked.allowed.join(",")}`]),
    ...(Option.isSome(given.name)
      ? []
      : Option.toArray(Option.map(asked.name, (name) => `--name ${name}`))),
  ];

  const lost = Option.match(held, {
    onNone: () => [],
    onSome: (config) => lostOf(config, asked),
  });

  const unnamed = Option.match(before, {
    onNone: () => [],
    onSome: ({ ops }) =>
      Option.isSome(given.allowed) || ops.length === asked.allowed.length
        ? []
        : ops,
  });

  return { asked, kept, lost, unnamed };
};

const commandAgain = (asked: Asked, user: string) =>
  [
    Option.isSome(asked.code)
      ? enrollWithCode(asked.hub)
      : `sudo devboxd enroll --hub ${asked.hub}`,
    ...asked.trust.map((key) => `--trust=${key}`),
    `--workspace ${user}`,
    `--ops ${asked.allowed.length === 0 ? NONE : asked.allowed.join(",")}`,
    ...Option.toArray(Option.map(asked.name, (name) => `--name ${name}`)),
    ...(asked.etc === DEFAULT_ETC ? [] : [`--etc ${shellQuote(asked.etc)}`]),
    ...(asked.state === DEFAULT_STATE
      ? []
      : [`--state ${shellQuote(asked.state)}`]),
  ].join(" ");

const refuseUnjoinable = (
  asked: Asked,
  held: Held,
  carrying: Carrying | null,
  seen: boolean
) =>
  Effect.gen(function* () {
    const coded = Option.isSome(asked.code);

    if (carrying !== null && carrying.side.spoke && !seen) {
      const user = carrying.account.name;

      return yield* new ServiceError({
        message: `${user}'s devbox runs a spoke, and it can hand over only to a devboxd whose settings are in ${DEFAULT_ETC}: --etc names ${asked.etc}`,
        hint: "run this again without --etc",
      });
    }

    if (carrying !== null && carrying.side.spoke && !coded) {
      const user = carrying.account.name;

      return yield* new ServiceError({
        message: `${user}'s devbox runs a spoke, and without a code devboxd cannot tell that its join token is for that spoke's name`,
        hint: `give the code this machine joined with, or a new one the hub's page makes for its name: ${commandAgain({ ...asked, code: Option.some(Redacted.make("")) }, user)}`,
      });
    }

    if (!coded && Option.isNone(held.token)) {
      return yield* new ServiceError({
        message: `there is no join token in ${daemonJoinFile(asked.state)}, and no code to trade for one`,
        hint: `make a code on the hub's page, and give it in ${JOIN_VARIABLE}: ${enrollWithCode(asked.hub)}`,
      });
    }

    if (!coded && !isFrom(held, asked.hub)) {
      return yield* new ServiceError({
        message: `the join token in ${daemonJoinFile(asked.state)} is not known to be for this hub, and there is no code to trade for one`,
        hint: `make a code on this hub's page, and give it in ${JOIN_VARIABLE}: ${enrollWithCode(asked.hub)}`,
      });
    }
  });

const runUnit = (changed: boolean, reload: boolean) =>
  Effect.gen(function* () {
    if (reload) {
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

const settleSettings = (
  { etc, state }: Places,
  settings: DaemonConfig,
  leftOver: boolean
) =>
  Effect.gen(function* () {
    const host = yield* Host;
    const out = yield* Output;
    const fs = yield* FileSystem.FileSystem;
    const { workspace } = settings;
    const text = settingsText(settings);
    const unitFile = daemonUnitPath(host.etc);
    const unit = daemonUnitFile(host.self, { etc, state }, workspace !== null);

    const workspaceHolds =
      workspace === null
        ? Effect.map(
            fs
              .exists(workspaceFileIn(etc))
              .pipe(Effect.orElseSucceed(() => true)),
            (there) => !there
          )
        : holds(workspaceFileIn(etc), `${workspace.user}\n`);

    const same = yield* Effect.all([
      holds(daemonConfigFile(etc), text),
      workspaceHolds,
      holds(unitFile, unit),
    ]);

    if (same.includes(false)) {
      yield* markUnloaded(state);
    }

    const settingsChanged = yield* settleFile(
      daemonConfigFile(etc),
      text,
      0o600
    );

    const workspaceChanged = yield* settleWorkspaceFile(etc, workspace);
    const unitChanged = yield* settleFile(unitFile, unit, 0o644);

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

    const did = yield* runUnit(
      yield* isUnloaded(state),
      unitChanged || leftOver
    );

    yield* markLoaded(state);

    return did;
  });

const settle = (given: Given, named: Option.Option<string>) =>
  Effect.gen(function* () {
    const { asked, kept, lost, unnamed } = settledWith(
      given,
      yield* settingsBefore(given.etc),
      named
    );

    const { hub, trust, allowed, name, code, etc, state } = asked;
    const fs = yield* FileSystem.FileSystem;
    const host = yield* Host;
    const out = yield* Output;
    const carrying = yield* carryingOf({ etc, named, hub, trust });
    const held = yield* heldJoin({ etc, state });
    const seen = workspaceFileIn(etc) === carriedUserFile(host.etc);
    yield* refuseUnjoinable(asked, held, carrying, seen);

    if (
      carrying !== null &&
      carrying.side.spokeTookHub &&
      !allowed.includes(WORKSPACE_ENTRY)
    ) {
      yield* out.warn(
        `the page loses Apply, Update and the rest of ${carrying.account.name}'s workspace, which the spoke took from this hub, until --ops names ${WORKSPACE_ENTRY}`
      );
    }

    yield* settleActionLogDir(host.rootDir).pipe(
      Effect.mapError(
        ({ message }) =>
          new ServiceError({
            message: `cannot keep devboxd's action log: ${message}`,
          })
      )
    );

    const leftOver = yield* isUnloaded(state);

    if (Option.isSome(code)) {
      yield* settleJoin({ hub, held, state, code: code.value });
    }

    yield* fs.chmod(daemonJoinFile(state), 0o600).pipe(
      Effect.mapError(
        (error) =>
          new ServiceError({
            message: `cannot set the mode of ${daemonJoinFile(state)}: ${error.reason._tag}`,
          })
      )
    );

    if (kept.length > 0) {
      yield* out.log(
        `kept from ${daemonConfigFile(etc)}, since this run does not say otherwise: ${kept.join(" ")}`
      );
    }

    if (lost.length > 0) {
      yield* out.warn(
        `${daemonConfigFile(etc)} ${lost.join(", ")}, and no longer does`
      );
    }

    if (unnamed.length > 0) {
      yield* out.warn(
        `the ops a run leaves out stay only with the keys and the workspace user that had them. To allow the same ones again, add --ops ${unnamed.join(",")}`
      );
    }

    const workspace: Workspace | null =
      carrying === null ? null : { user: carrying.account.name };

    const did = yield* settleSettings(
      { etc, state },
      {
        hubUrl: hub,
        trust,
        workspace,
        ops: allowed,
        ...Option.match(name, {
          onNone: () => ({}),
          onSome: (n) => ({ name: n }),
        }),
      },
      leftOver
    );

    return { asked, carrying, did, seen };
  });

/**
 * `devboxd enroll`: joins a hub with the code in `DEVBOX_JOIN`, writes `daemon.json`, and installs
 * `devboxd.service`, which runs `devboxd run` as root. Run again with the same settings, it changes
 * nothing. A state directory it makes, only root can open, and one that was already there keeps its
 * mode. The action log's directory it makes, or sets back, as a directory only root opens, before
 * it trades a code or writes a setting, so an enroll that cannot keep the log changes nothing
 * devboxd reads. A `--trust`, `--ops` or `--name` it is not given stays as `daemon.json` has it for
 * the same hub. The ops stay only while a key that had them is still trusted, and the workspace's
 * entry only with its user, so neither a new key nor another user is given what nobody named for it.
 * Until devboxd runs with the settings, no other enroll and no leave changes them.
 *
 * With `--workspace`, it takes the machine over from that user's spoke: everything that can refuse
 * does so before the code is traded, and only then does the user's devbox start the workspace agent
 * and retire the spoke. Run again after it stopped anywhere, it finishes what is left.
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
        `a hub key, printed by \`devbox hub key\`, to take signed requests from (repeatable), or ${NONE}. Without it, the keys daemon.json trusts for this hub stay`
      ),
      Flag.withSchema(NamedKey),
      Flag.atLeast(0)
    ),
    ops: Flag.String("ops").pipe(
      Flag.withDescription(
        `the ops a trusted hub may ask root to do here, with a comma between, from ${ROOT_OPS.join(", ")}, or ${NONE}. Without it, the ops daemon.json allows this hub stay, unless --trust names none of the keys that had them`
      ),
      Flag.optional
    ),
    workspace: Flag.String("workspace").pipe(
      Flag.withDescription(
        `the local user whose side of this machine devboxd carries, or ${NO_WORKSPACE_USER} to give up the one daemon.json names. Without it, a daemon.json that names one is refused`
      ),
      Flag.withSchema(LocalUser),
      Flag.optional
    ),
    name: Flag.String("name").pipe(
      Flag.withDescription(
        "the name to report. Without it, the one daemon.json holds for this hub stays, and the hostname is reported when it holds none"
      ),
      Flag.withSchema(Name),
      Flag.optional
    ),
    etc: etcFlag,
    state: stateFlag,
  },
  ({ hub, trust: keys, ops, workspace: named, name, etc, state }) =>
    Effect.gen(function* () {
      const trust = yield* keysOf(keys);

      const allowed = yield* Option.match(ops, {
        onNone: () => Effect.succeed(Option.none<readonly string[]>()),
        onSome: (list) => Effect.asSome(opsOf(list)),
      });

      yield* asRootWithSystemd("enroll");
      const host = yield* Host;
      const out = yield* Output;
      const code = yield* codeFromEnv;

      const { asked, carrying, did, seen } = yield* aloneWithSettings(
        settle({ hub, trust, allowed, name, code, etc, state }, named)
      );

      if (carrying === null) {
        yield* out.success(`${did}, reporting this machine to ${hub} as root`);

        return;
      }

      const user = carrying.account.name;
      yield* out.success(
        `${did}, reporting this machine to ${hub} as root, and carrying the workspace of ${user}`
      );

      if (!seen) {
        yield* out.warn(
          `devbox up reads ${carriedUserFile(host.etc)} alone, so as ${user} it will not see that devboxd carries that user: --etc names ${etc}`
        );
      } else if (carrying.side.recorded === false) {
        yield* out.log(
          `${user} has not run devbox up yet. Run it as ${user}, and it starts the workspace agent`
        );
      } else {
        yield* handOver(carrying, carrying.side, commandAgain(asked, user));
      }
    })
).pipe(
  Command.withDescription(
    `Join a hub and install devboxd.service, which runs devboxd as root and reports this machine to that hub. The one-time code from the hub's page comes in ${JOIN_VARIABLE} alone, never as a flag, so no process list or sudo log shows it: ${enrollWithCode("https://hub.example.com")}. Without it, the token already saved is kept`
  )
);
