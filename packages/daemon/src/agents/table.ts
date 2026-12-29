import path from "node:path";

import { AGENTS } from "@devbox/machine/agent-list.ts";
import { Host } from "@devbox/machine/host.ts";
import { Effect, FileSystem, Option } from "effect";

import { statusOf } from "../host/processes.ts";

const PS_MS = 1500;
const READS_AT_ONCE = 32;
const PS_WORDS = 2;

const PID = /^\d+$/u;
const DEAD = /^[XZ]/u;
const PARENT = 1;
const TERMINAL = 4;
const STARTED = 19;

/** One process of this machine. */
export interface ProcessHere {
  readonly pid: number;
  readonly parent: number;
  /** Its name, at most 15 characters on Linux, and the path of its program on a Mac. */
  readonly name: string;
  /** The terminal it runs in, or null for one that has none. */
  readonly terminal: string | null;
  /** When it started, in ticks after boot on Linux and as `ps` prints it on a Mac. */
  readonly started: string;
}

/** What a process of this user's own runs. It stays on the machine. */
export interface OwnProcess {
  readonly words: readonly string[];
  /** The folder it works in, or null where nothing says. */
  readonly folder: string | null;
}

/** When a program wrote down that it started: as `ProcessHere.started`, and in milliseconds. */
export interface Started {
  readonly started: string | null;
  readonly startedAt: number | null;
}

/** Every process of this machine, read once. */
export interface ProcessTable {
  readonly all: ReadonlyMap<number, ProcessHere>;
  /** None for a process that ended or that another user runs. */
  readonly own: (pid: number) => Effect.Effect<Option.Option<OwnProcess>>;
  /** The path of its program, or null where nothing says. */
  readonly programOf: (pid: number) => Effect.Effect<string | null>;
  /** Whether `process` is the one that wrote `at`, and not a later one that was given its pid. */
  readonly isSame: (process: ProcessHere, at: Started) => boolean;
}

const BY_BIN = new Map<string, string>(AGENTS.map(({ bin, id }) => [bin, id]));

/** The agent a process is by its name, or null for any other program. */
export const agentNamed = ({ name }: ProcessHere) =>
  BY_BIN.get(path.basename(name)) ?? null;

/** The processes `process` runs under, the nearest first. */
export const above = (table: ProcessTable, process: ProcessHere) => {
  const seen = new Map<number, ProcessHere>();
  let next = table.all.get(process.parent);

  while (
    next !== undefined &&
    next.pid !== process.pid &&
    !seen.has(next.pid)
  ) {
    seen.set(next.pid, next);
    next = table.all.get(next.parent);
  }

  return [...seen.values()];
};

/** The process `/proc/<pid>/stat` tells of, or null where it is not one that runs. */
export const processOf = (text: string) => {
  const open = text.indexOf("(");
  const close = text.lastIndexOf(")");

  if (open === -1 || close < open) {
    return null;
  }

  const pid = Number(text.slice(0, open));

  const fields = text
    .slice(close + 1)
    .trim()
    .split(" ");

  const parent = Number(fields[PARENT]);
  const started = fields[STARTED];

  if (
    !Number.isInteger(pid) ||
    !Number.isInteger(parent) ||
    started === undefined ||
    DEAD.test(fields[0] ?? "")
  ) {
    return null;
  }

  const terminal = fields[TERMINAL] ?? "0";

  return {
    pid,
    parent,
    started,
    name: text.slice(open + 1, close),
    terminal: terminal === "0" ? null : terminal,
  } satisfies ProcessHere;
};

const WORD = /\S+/gu;
const PS_STARTED = 4;
const PS_NAME = 9;

/** The process one line of `ps -axo pid=,ppid=,uid=,tty=,lstart=,comm=` tells of, with its user. */
export const psProcessOf = (line: string) => {
  const found = [...line.matchAll(WORD)];
  const words = found.map(([word]) => word);
  const [pid = "", parent, uid, terminal = "?"] = words;
  const name = found[PS_NAME];

  if (name === undefined || !PID.test(pid)) {
    return null;
  }

  return {
    uid: Number(uid),
    process: {
      name: line.slice(name.index).trimEnd(),
      parent: Number(parent),
      pid: Number(pid),
      started: words.slice(PS_STARTED, PS_NAME).join(" "),
      terminal: /^\?+$/u.test(terminal) ? null : terminal,
    } satisfies ProcessHere,
  };
};

const SECOND_MS = 1000;

const linuxTable = (proc: string, uid: number) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;

    const entries = yield* fs
      .readDirectory(proc)
      .pipe(Effect.orElseSucceed(() => []));

    const read = (pid: number | string, file: string) =>
      fs.readFileString(path.join(proc, String(pid), file)).pipe(Effect.option);

    const linked = (pid: number, file: string) =>
      fs
        .readLink(path.join(proc, String(pid), file))
        .pipe(Effect.orElseSucceed(() => null));

    const found = yield* Effect.forEach(
      entries.filter((entry) => PID.test(entry)),
      (pid) =>
        Effect.map(read(pid, "stat"), (stat) =>
          Option.toArray(
            Option.flatMap(stat, (text) => Option.fromNullOr(processOf(text)))
          )
        ),
      { concurrency: READS_AT_ONCE }
    );

    return {
      all: new Map(found.flat().map((each) => [each.pid, each])),
      own: (pid) =>
        Effect.gen(function* () {
          const status = Option.map(yield* read(pid, "status"), statusOf);

          if (!Option.exists(status, (each) => each?.uid === uid)) {
            return Option.none<OwnProcess>();
          }

          const words = Option.getOrElse(yield* read(pid, "cmdline"), () => "");

          return Option.some({
            words: words.split("\u0000").filter((word) => word !== ""),
            folder: yield* linked(pid, "cwd"),
          } satisfies OwnProcess);
        }),
      programOf: (pid) => linked(pid, "exe"),
      isSame: ({ started }, at) => at.started === started,
    } satisfies ProcessTable;
  });

const psTable = Effect.gen(function* () {
  const host = yield* Host;

  const ps = (...args: readonly string[]) =>
    Effect.map(
      host.run(["ps", ...args], { env: { LC_ALL: "C" }, timeoutMs: PS_MS }),
      ({ code, stdout }) => (code === 0 ? stdout : "")
    );

  const lines = (yield* ps("-axo", "pid=,ppid=,uid=,tty=,lstart=,comm="))
    .split("\n")
    .flatMap((line) => psProcessOf(line) ?? []);

  const users = new Map(lines.map(({ process, uid }) => [process.pid, uid]));

  return {
    all: new Map(lines.map(({ process }) => [process.pid, process])),
    own: (pid) =>
      users.get(pid) === host.uid
        ? Effect.map(ps("-o", "args=", "-p", String(pid)), (args) =>
            Option.some({
              words: args.trim().split(/\s+/u).slice(0, PS_WORDS),
              folder: null,
            } satisfies OwnProcess)
          )
        : Effect.succeed(Option.none<OwnProcess>()),
    programOf: () => Effect.succeed(null),
    isSame: ({ started }, { startedAt }) =>
      startedAt !== null && Date.parse(started) <= startedAt + SECOND_MS,
  } satisfies ProcessTable;
});

/**
 * This machine's processes: from `/proc`, and on a Mac, which has none, from `ps`. It reads no
 * process's environment.
 */
export const processTable = Effect.gen(function* () {
  const host = yield* Host;

  return yield* host.platform === "darwin"
    ? psTable
    : linuxTable(path.join(host.rootDir, "proc"), host.uid);
});
