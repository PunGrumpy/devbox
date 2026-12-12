import { Host } from "@devbox/machine/host.ts";
import { AdoptCheck, AGENT_PROTOCOL } from "@devbox/machine/workspace.ts";
import { Effect, Option, Schema } from "effect";

import type { Account } from "./account.ts";
import { ServiceError } from "./unit.ts";

/** The most of each of the check's stdout and stderr `enroll` reads. */
export const CHECK_LIMIT_BYTES = 16 * 1024;

const RUNTIME_MAX_SEC = 120;

const CHECK_MS = (RUNTIME_MAX_SEC + 10) * 1000;

/** What `/bin/sh` runs as the user: their own `devbox`, found as they find it. */
export const USER_SIDE = 'exec "$HOME/.local/bin/devbox" workspace adopt "$@"';

/**
 * The command that runs `devbox workspace adopt --check` as `account`, in a unit of its own that
 * systemd starts with that user's passwd entry and none of root's environment, and kills, with what
 * it left running, after two minutes.
 */
export const adoptCheckArgv = (
  account: Account,
  hub: string,
  trust: readonly string[]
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
  "--check",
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

const Checked = Schema.fromJsonString(AdoptCheck);

const protocolFix = (theirs: number, user: string) =>
  theirs < AGENT_PROTOCOL
    ? `update devbox as ${user}, then run this again`
    : "update devboxd with daemon.sh, then run this again";

/**
 * Runs `devbox workspace adopt --check` as `account`'s user and refuses, saying why, when it
 * refuses, when it speaks another protocol, and while that user's devbox runs a spoke, which this
 * devboxd cannot take over yet. It reads at most `CHECK_LIMIT_BYTES` of what the check prints, and
 * strips every control character from it before root's terminal shows any.
 */
export const adoptCheck = (
  account: Account,
  hub: string,
  trust: readonly string[]
) =>
  Effect.gen(function* () {
    const host = yield* Host;
    const user = account.name;
    const argv = adoptCheckArgv(account, hub, trust);

    if (argv.some((arg) => arg.includes("${"))) {
      return yield* new ServiceError({
        message: `the hub's URL ${hub} holds \${, which systemd would read as a variable`,
      });
    }

    const ran = yield* host.run(argv, {
      stdin: "",
      timeoutMs: CHECK_MS,
      limitBytes: CHECK_LIMIT_BYTES,
    });

    if (ran.code !== 0) {
      const said =
        printable(ran.stderr) ||
        printable(ran.stdout) ||
        `it exited with ${ran.code}`;

      return yield* new ServiceError({
        message: `${user}'s devbox refused to hand this machine to devboxd: ${said}`,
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

    if (checked.value.spoke) {
      return yield* new ServiceError({
        message: `${user}'s devbox runs a spoke, and this devboxd cannot take a spoke over yet`,
        hint: `run devbox up as ${user} without --spoke, then run this again`,
      });
    }
  });
