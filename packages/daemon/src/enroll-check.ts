import path from "node:path";

import { Host } from "@devbox/machine/host.ts";
import { Output } from "@devbox/machine/output.ts";
import { WorkspaceStatus } from "@devbox/machine/vitals.ts";
import {
  AdoptCheck,
  AGENT_PROTOCOL,
  WORKSPACE_SOCKET,
} from "@devbox/machine/workspace.ts";
import { Effect, FileSystem, Option, Schema } from "effect";

import type { Account } from "./account.ts";
import { hubConnectedIn, workspaceStateIn } from "./agent-socket.ts";
import { ServiceError } from "./unit.ts";

/** The most of each of the user side's stdout and stderr `enroll` reads. */
export const CHECK_LIMIT_BYTES = 16 * 1024;

const RUNTIME_MAX_SEC = 120;

const USER_SIDE_MS = (RUNTIME_MAX_SEC + 10) * 1000;

/** How long `enroll` waits for devboxd to reach the hub, and then for the workspace agent to reach devboxd. */
export const AGENT_WITHIN_MS = 60_000;

const LOOK_EVERY_MS = 1000;

/** What `/bin/sh` runs as the user: their own `devbox`, found as they find it. */
export const USER_SIDE = 'exec "$HOME/.local/bin/devbox" workspace adopt "$@"';

/** Whose side of the machine `enroll` hands over, and to which hub. */
export interface Adopting {
  readonly account: Account;
  readonly hub: string;
  readonly trust: readonly string[];
}

/**
 * The command that runs `devbox workspace adopt`, or with `check` its `--check`, as the user, in a
 * unit of its own that systemd starts with that user's passwd entry and none of root's environment,
 * and kills, with what it left running, after two minutes.
 */
export const adoptArgv = (
  { account, hub, trust }: Adopting,
  check: boolean
) => [
  "systemd-run",
  `--uid=${account.uid}`,
  "--wait",
  "--pipe",
  "--quiet",
  "--collect",
  "-p",
  `RuntimeMaxSec=${RUNTIME_MAX_SEC}`,
  `--setenv=XDG_RUNTIME_DIR=/run/user/${account.uid}`,
  "--",
  "/bin/sh",
  "-c",
  USER_SIDE,
  "devbox",
  ...(check ? ["--check"] : []),
  "--hub",
  hub,
  ...trust.map((key) => `--trust=${key}`),
];

const CONTROL = /\p{Cc}/gu;

/** `text` with every control character gone, its lines joined by a space, so a terminal shows it as text. */
export const printable = (text: string) =>
  text
    .split("\n")
    .map((line) => line.replaceAll(CONTROL, "").trim())
    .filter((line) => line !== "")
    .join(" ");

const runUserSide = (adopting: Adopting, check: boolean) =>
  Effect.gen(function* () {
    const host = yield* Host;
    const argv = adoptArgv(adopting, check);

    if (argv.some((arg) => arg.includes("${"))) {
      return yield* new ServiceError({
        message: `the hub's URL ${adopting.hub} holds \${, which systemd would read as a variable`,
      });
    }

    return yield* host.run(argv, {
      stdin: "",
      timeoutMs: USER_SIDE_MS,
      limitBytes: CHECK_LIMIT_BYTES,
    });
  });

const saidBy = (ran: {
  readonly code: number;
  readonly stdout: string;
  readonly stderr: string;
}) =>
  printable(ran.stderr) ||
  printable(ran.stdout) ||
  `it exited with ${ran.code}`;

const USAGE_EXIT = 2;
const NOT_FOUND_EXIT = 127;

const Checked = Schema.fromJsonString(AdoptCheck);

const protocolFix = (theirs: number, user: string) =>
  theirs < AGENT_PROTOCOL
    ? `update devbox as ${user}, then run this again`
    : "update devboxd with daemon.sh, then run this again";

/**
 * Runs `devbox workspace adopt --check` as the user and gives what it says, or refuses, saying why,
 * when it refuses, when that user has no devbox or one that knows no such command, and when it speaks
 * another protocol. It reads at most `CHECK_LIMIT_BYTES` of what the check prints, and strips every
 * control character from it before root's terminal shows any.
 */
export const adoptCheck = (adopting: Adopting) =>
  Effect.gen(function* () {
    const user = adopting.account.name;
    const ran = yield* runUserSide(adopting, true);

    if (ran.code === NOT_FOUND_EXIT) {
      return yield* new ServiceError({
        message: `${user} has no devbox at ~/.local/bin/devbox`,
        hint: `install devbox as ${user}, then run this again`,
      });
    }

    if (ran.code === USAGE_EXIT) {
      return yield* new ServiceError({
        message: `${user}'s devbox does not know devbox workspace adopt --check as devboxd asks it`,
        hint: `update devbox as ${user}, then run this again`,
      });
    }

    if (ran.code !== 0) {
      return yield* new ServiceError({
        message: `${user}'s devbox refused to hand this machine to devboxd: ${saidBy(ran)}`,
        hint: "nothing has changed; fix what it names, then run this again",
      });
    }

    const [line = ""] = ran.stdout.split("\n");
    const checked = Schema.decodeUnknownOption(Checked)(line);

    if (Option.isNone(checked)) {
      return yield* new ServiceError({
        message: `${user}'s devbox did not say whether it runs a spoke`,
        hint: `update devbox as ${user}, then run this again`,
      });
    }

    if (checked.value.protocol !== AGENT_PROTOCOL) {
      return yield* new ServiceError({
        message: `${user}'s devbox speaks protocol ${checked.value.protocol}, and devboxd speaks ${AGENT_PROTOCOL}`,
        hint: protocolFix(checked.value.protocol, user),
      });
    }

    if (checked.value.recorded === undefined) {
      return yield* new ServiceError({
        message: `${user}'s devbox does not say whether devbox up has run, which devboxd asks before it takes over`,
        hint: `update devbox as ${user}, then run this again`,
      });
    }

    return checked.value;
  });

const State = Schema.fromJsonString(WorkspaceStatus);

const NO_STATE = "devboxd has not said how the workspace is";

const runtimeOf = (rootDir: string) =>
  path.join(rootDir, path.dirname(WORKSPACE_SOCKET));

const NO_HUB = "devboxd has no connection to the hub";

const hubMissingNow = Effect.gen(function* () {
  const host = yield* Host;
  const fs = yield* FileSystem.FileSystem;

  const connected = yield* fs
    .exists(hubConnectedIn(runtimeOf(host.rootDir)))
    .pipe(Effect.orElseSucceed(() => false));

  return connected ? null : NO_HUB;
});

const missingNow = (user: string) =>
  Effect.gen(function* () {
    const host = yield* Host;
    const fs = yield* FileSystem.FileSystem;

    const text = yield* fs
      .readFileString(workspaceStateIn(runtimeOf(host.rootDir)))
      .pipe(Effect.option);

    return Option.match(
      Option.filter(
        Option.flatMap(text, Schema.decodeUnknownOption(State)),
        (state) => state.user === user
      ),
      { onNone: () => NO_STATE, onSome: ({ missing }) => missing }
    );
  });

const untilConnected = <E, R>(look: Effect.Effect<string | null, E, R>) =>
  Effect.gen(function* () {
    let missing = yield* look;

    for (
      let waited = 0;
      missing !== null && waited < AGENT_WITHIN_MS;
      waited += LOOK_EVERY_MS
    ) {
      yield* Effect.sleep(LOOK_EVERY_MS);
      missing = yield* look;
    }

    return missing;
  });

/**
 * Waits, when there is a spoke to retire, for the hub to take devboxd's connection, then runs `devbox workspace adopt` as the user,
 * which starts the workspace agent and retires the spoke, then waits for devboxd to hear the agent.
 * By now devboxd holds the machine's name, so any of them failing names `again`, the command that
 * finishes it.
 */
export const handOver = (
  adopting: Adopting,
  { spoke }: AdoptCheck,
  again: string
) =>
  Effect.gen(function* () {
    const out = yield* Output;
    const user = adopting.account.name;
    const unheard = spoke ? yield* untilConnected(hubMissingNow) : null;

    if (unheard !== null) {
      return yield* new ServiceError({
        message: `devboxd holds this machine's name, and after ${AGENT_WITHIN_MS / 1000} s ${unheard} at ${adopting.hub}`,
        hint: `nothing of ${user}'s has changed. journalctl -u devboxd says why: when the hub refused the join token, make a new code for this machine on the hub's page, and otherwise finish with the same command: ${again}`,
      });
    }

    const ran = yield* runUserSide(adopting, false);

    if (ran.code !== 0) {
      return yield* new ServiceError({
        message: `devboxd reports this machine now, and ${user}'s devbox has yet to hand over its side: ${saidBy(ran)}`,
        hint: `T3 Code runs on. Once what it names is fixed, finish with the same command: ${again}`,
      });
    }

    const missing = yield* untilConnected(missingNow(user));

    if (missing !== null) {
      return yield* new ServiceError({
        message: `devboxd reports this machine now, and after ${AGENT_WITHIN_MS / 1000} s ${missing}`,
        hint: `T3 Code runs on. journalctl -u devboxd says more. Finish with the same command: ${again}`,
      });
    }

    yield* out.success(
      `the workspace agent of ${user} is connected, so a hub reaches that side through devboxd`
    );
  });
