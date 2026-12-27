import { randomBytes } from "node:crypto";

import { Host, TIMED_OUT } from "@devbox/machine/host.ts";
import type { Ran } from "@devbox/machine/host.ts";
import { Effect } from "effect";

import { DockerError, reasonOf } from "../deploy/docker.ts";
import { serverOf } from "./docker.ts";

const PIPE_MS = 6 * 60 * 60_000;

const LOCK_WAIT = "60s";

const SAID_BYTES = 1024 * 1024;

const INTO = 'umask 077; file="$1"; shift; exec "$@" >"$file"';

const FROM = 'file="$1"; shift; exec "$@" <"$file"';

// WARNING: `docker exec` that is stopped exits with 0 and leaves half the work, so only this word, which nothing a project wrote can know, says that the command inside ended well.
const saying = (stream: "stderr" | "stdout") =>
  `word="$1"; shift; "$@" && printf '%s' "$word"${stream === "stderr" ? " >&2" : ""}`;

const whyNot = (ran: Ran) =>
  ran.code === 0 ? "it was stopped before it ended" : reasonOf(ran);

const piped = (
  { script, says }: { readonly script: string; readonly says: keyof Ran },
  file: string,
  argv: (word: string) => readonly string[]
) =>
  Effect.gen(function* () {
    const host = yield* Host;

    const word = yield* Effect.sync(() => randomBytes(16).toString("hex"));

    const ran = yield* host.run(
      ["/bin/sh", "-c", script, "devbox-dump", file, ...argv(word)],
      { limitBytes: SAID_BYTES, timeoutMs: PIPE_MS }
    );

    if (ran.code === TIMED_OUT || !String(ran[says]).endsWith(word)) {
      return yield* new DockerError({ message: whyNot(ran) });
    }
  });

/** Writes what `login` keeps in `database` to `file`, as it was when this began. */
export const dumpInto = (file: string, database: string, login: string) =>
  piped({ says: "stderr", script: INTO }, file, (word) => [
    "docker",
    "exec",
    "--user",
    "postgres",
    serverOf(database),
    "/bin/sh",
    "-c",
    saying("stderr"),
    "devbox-word",
    word,
    "pg_dump",
    "--format=custom",
    "--compress=zstd",
    `--lock-wait-timeout=${LOCK_WAIT}`,
    `--dbname=${login}`,
  ]);

// WARNING: the login that owns the database reads its own dump in, never PostgreSQL's owner: a dump holds functions the project wrote, and some of them run while it is read.
/** Reads `file`, a dump `dumpInto` wrote, into the empty database `login` owns in `database`. */
export const readFrom = (file: string, database: string, login: string) =>
  piped({ says: "stdout", script: FROM }, file, (word) => [
    "docker",
    "exec",
    "--interactive",
    "--user",
    "postgres",
    serverOf(database),
    "/bin/sh",
    "-c",
    saying("stdout"),
    "devbox-word",
    word,
    "pg_restore",
    "--exit-on-error",
    "--no-owner",
    "--no-privileges",
    `--username=${login}`,
    `--dbname=${login}`,
  ]);
