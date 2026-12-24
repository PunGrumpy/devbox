import { randomBytes } from "node:crypto";
import path from "node:path";

import { lastSetUp, pathsOf } from "@devbox/machine/config.ts";
import { Host } from "@devbox/machine/host.ts";
import type { Proc } from "@devbox/machine/host.ts";
import { Installing } from "@devbox/machine/vitals.ts";
import type { Run, RunStatus, RunWhat } from "@devbox/machine/vitals.ts";
import { DateTime, Effect, FileSystem, Option, Schema } from "effect";

import {
  redactLines,
  standing,
  withoutUnfinished,
  withoutUserinfo,
} from "./redact.ts";

/** How many runs stay on disk, and how many a report carries. */
export const KEPT_RUNS = 20;
export const SHOWN_RUNS = 5;

/** The most of a run's output a report carries. */
export const TAIL_LINES = 20;
export const LINE_CHARS = 200;

/** The most of the end of a run's log a report reads to find its tail. */
export const TAIL_BYTES = 64 * 1024;

/**
 * Where a hub's runs of `devbox up` are recorded, one run to an id: `<id>.json` says what it was
 * and when it started, `<id>.log` holds what it printed, and `<id>.exit` how it ended.
 */
export const runsDir = (data: string) => path.join(pathsOf(data).logs, "runs");

export const filesOf = (dir: string, id: string) => ({
  id,
  record: path.join(dir, `${id}.json`),
  log: path.join(dir, `${id}.log`),
  exit: path.join(dir, `${id}.exit`),
});

export type RunFiles = ReturnType<typeof filesOf>;

const Started = Schema.fromJsonString(
  Schema.Struct({
    what: Schema.String,
    startedAt: Schema.String,
    install: Schema.optional(Installing),
  })
);

const Ended = Schema.fromJsonString(
  Schema.Struct({ code: Schema.Int, endedAt: Schema.String })
);

const NO_NAMES: readonly string[] = [];

const idOf = (name: string) => name.split(".")[0] ?? name;

const newestFirst = (ids: Iterable<string>) =>
  [...new Set(ids)].toSorted().toReversed();

const isAlive = (at: RunFiles, alive: readonly Proc[]) =>
  alive.some((p) => p.argv.join(" ").includes(at.exit));

const liveIn = (dir: string, names: readonly string[]) =>
  Effect.gen(function* () {
    const host = yield* Host;

    if (names.length === 0) {
      return new Set<string>();
    }

    const alive = yield* host.processes;

    return new Set(
      newestFirst(names.map(idOf)).filter((id) =>
        isAlive(filesOf(dir, id), alive)
      )
    );
  });

const namesIn = (dir: string) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;

    return yield* fs
      .readDirectory(dir)
      .pipe(Effect.orElseSucceed(() => NO_NAMES));
  });

/**
 * Whether any run recorded in `dir` is still going, however old its id or broken its record: its
 * wrapper's command line holds its exit path, and every file there names a run.
 */
export const anyRunning = (dir: string) =>
  Effect.map(
    Effect.flatMap(namesIn(dir), (names) => liveIn(dir, names)),
    (live) => live.size > 0
  );

const MOST_ANCESTORS = 32;

const parentIn = (stat: string) => {
  const parent = Number(
    stat
      .slice(stat.lastIndexOf(")") + 1)
      .trim()
      .split(" ")[1]
  );

  return Number.isInteger(parent) && parent > 1
    ? Option.some(parent)
    : Option.none<number>();
};

const ancestorsOf = (pid: number) =>
  Effect.gen(function* () {
    const host = yield* Host;
    const fs = yield* FileSystem.FileSystem;
    const found = new Set<number>();
    let at = Option.some(pid);

    while (Option.isSome(at) && found.size < MOST_ANCESTORS) {
      const stat = yield* fs
        .readFileString(
          path.join(host.rootDir, "proc", String(at.value), "stat")
        )
        .pipe(Effect.option);

      at = Option.filter(
        Option.flatMap(stat, parentIn),
        (parent) => !found.has(parent)
      );

      if (Option.isSome(at)) {
        found.add(at.value);
      }
    }

    return found;
  });

/**
 * Whether a run recorded in `dir` is going that this process is not part of. A run's `devbox up`,
 * whether the run started it or the run's `devbox update` did, has the run's wrapper among the
 * processes it runs under, as `/proc/<pid>/stat` names each one's parent, so its own run does not
 * count. Where there is no `/proc`, every run that is going counts.
 */
export const anotherRunning = (dir: string) =>
  Effect.gen(function* () {
    const host = yield* Host;
    const names = yield* namesIn(dir);

    if (names.length === 0) {
      return false;
    }

    const mine = yield* ancestorsOf(host.pid);
    const others = (yield* host.processes).filter((p) => !mine.has(p.pid));

    return newestFirst(names.map(idOf)).some((id) =>
      isAlive(filesOf(dir, id), others)
    );
  });

const KEPT_HERE = "[link kept in the log on the machine]";

const ONE_TIME = [
  /(?<=in to Tailscale at )\S+/gu,
  /https?:\/\/login\.tailscale\.com\/\S*/gu,
  /(?<=(?=[?#&][\w-]*(?:token|code|key|secret|auth))[?#&][\w-]*=)[^&\s#]+/giu,
];

export const withoutLinks = (line: string) => {
  let kept = withoutUserinfo(line);

  for (const link of ONE_TIME) {
    kept = kept.replaceAll(link, KEPT_HERE);
  }

  return kept;
};

/**
 * The last lines of `text` that say something, without terminal codes, secrets or one-time links,
 * each cut to its end. A one-time link lets whoever opens it sign a device in or pair with it: the
 * one devbox up prints for Rex Server, whatever its control server, any Tailscale sign-in link, and
 * any link with a token, code, key or secret in its query or fragment, such as T3's pairing link.
 * The log on the machine keeps them. `cut` says `text` lacks the start of the log.
 */
export const tailOf = (text: string, cut: boolean) => {
  const lines = text.split("\n").map(standing);
  const unfinished = lines.at(-1)?.text !== "";

  const redacted = redactLines(
    lines
      .filter((line) => line.text !== "")
      .map((line) => ({ ...line, text: withoutLinks(line.text) })),
    cut
  ).slice(-TAIL_LINES);

  return redacted
    .map((line, i) =>
      unfinished && i === redacted.length - 1 ? withoutUnfinished(line) : line
    )
    .map((line) => line.slice(0, LINE_CHARS));
};

/** Where `devbox up` last kept this machine's data, else the home directory. */
export const dataOf = (home: string) =>
  Effect.map(lastSetUp(home), (setUp) =>
    Option.match(setUp, { onNone: () => home, onSome: ({ data }) => data })
  );

const readOption = (file: string) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;

    return yield* fs.readFileString(file).pipe(Effect.option);
  });

const tailIn = (file: string) =>
  Effect.scoped(
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const handle = yield* fs.open(file);
      const { size } = yield* handle.stat;
      const from = size > BigInt(TAIL_BYTES) ? size - BigInt(TAIL_BYTES) : 0n;
      const read = yield* handle.readAlloc(TAIL_BYTES, { position: from });

      const text = Option.match(read, {
        onNone: () => "",
        onSome: (bytes) => new TextDecoder().decode(bytes),
      });

      if (from === 0n) {
        return tailOf(text, false);
      }

      const redraw = text.search(/[\r\n]/u);

      return redraw === -1 ? [] : tailOf(text.slice(redraw + 1), true);
    })
  ).pipe(Effect.option);

/** How a run stands: going, or ended as its exit record says, or without saying how. */
export interface RunState {
  readonly status: RunStatus;
  readonly endedAt: string | null;
  /** The exit code its record holds, or null while it runs and when it ended without saying. */
  readonly code: number | null;
}

const stateOf = (exit: Option.Option<string>, running: boolean) => {
  const ended = Option.flatMap(exit, Schema.decodeUnknownOption(Ended));

  return Option.match(ended, {
    onNone: () => ({
      status: running ? "running" : "failed",
      endedAt: null,
      code: null,
    }),
    onSome: ({ code, endedAt }) => ({
      status: code === 0 ? "ok" : "failed",
      endedAt,
      code,
    }),
  }) satisfies RunState;
};

const runOf = (dir: string, id: string, alive: readonly Proc[]) =>
  Effect.gen(function* () {
    const at = filesOf(dir, id);

    const [record, exit, log] = yield* Effect.all([
      readOption(at.record),
      readOption(at.exit),
      tailIn(at.log),
    ]);

    const started = Option.flatMap(record, Schema.decodeUnknownOption(Started));

    if (Option.isNone(started)) {
      return Option.none<Run>();
    }

    const { status, endedAt } = stateOf(exit, isAlive(at, alive));
    const { install } = started.value;

    const run: Run = {
      id,
      status,
      endedAt,
      what: started.value.what,
      startedAt: started.value.startedAt,
      tail: Option.getOrElse(log, () => []),
    };

    return Option.some(install === undefined ? run : { ...run, install });
  });

/**
 * How the run `id` recorded in `dir` stands, or none when no run has that id. Processes are read
 * before the exit record, for the reason `runsIn` gives.
 */
export const runState = (dir: string, id: string) =>
  Effect.gen(function* () {
    const host = yield* Host;
    const at = filesOf(dir, id);
    const record = yield* readOption(at.record);

    if (
      Option.isNone(Option.flatMap(record, Schema.decodeUnknownOption(Started)))
    ) {
      return Option.none<RunState>();
    }

    const alive = yield* host.processes;

    return Option.some(stateOf(yield* readOption(at.exit), isAlive(at, alive)));
  });

/**
 * The newest runs recorded in `dir`, newest first, at most `SHOWN_RUNS`. A run whose process is
 * alive runs; one with an exit record ended as it says; one with neither ended without saying how,
 * which counts as failed. Processes are read before exit records, since the wrapper writes its
 * record before it ends.
 */
export const runsIn = (dir: string) =>
  Effect.gen(function* () {
    const host = yield* Host;
    const names = yield* namesIn(dir);

    const ids = recordsIn(names).slice(0, SHOWN_RUNS);

    if (ids.length === 0) {
      return [];
    }

    const alive = yield* host.processes;
    const runs = yield* Effect.forEach(ids, (id) => runOf(dir, id, alive));

    return runs.flatMap(Option.toArray);
  });

/** The runs a hub asked this machine for, newest first. */
export const runsHere = (home: string) =>
  Effect.flatMap(dataOf(home), (data) => runsIn(runsDir(data)));

const recordsIn = (names: readonly string[]) =>
  newestFirst(
    names.flatMap((name) => (name.endsWith(".json") ? [idOf(name)] : []))
  );

const prune = (dir: string, begun: string) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const names = yield* fs.readDirectory(dir);
    const live = yield* liveIn(dir, names);

    const kept = new Set([
      begun,
      ...live,
      ...recordsIn(names).slice(0, KEPT_RUNS),
    ]);

    yield* Effect.forEach(
      names.filter((name) => !kept.has(idOf(name))),
      (name) => fs.remove(path.join(dir, name), { force: true })
    );
  });

/**
 * Records that a run of `what` starts now, under `<data>`, and keeps only the newest
 * `KEPT_RUNS`, besides this one and any whose process is alive, so a clock that went back does not
 * cost it its files. The record holds no flags, since flags can carry a join code or a key. An
 * install's record says where it went and what it chose.
 */
export const beginRun = (data: string, what: RunWhat, install?: Installing) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const startedAt = DateTime.formatIso(yield* DateTime.now);
    const dir = runsDir(data);

    const at = filesOf(
      dir,
      `${startedAt.replaceAll(/[-:.]/gu, "")}-${randomBytes(3).toString("hex")}`
    );

    const temporary = `${at.record}.tmp`;

    yield* fs.makeDirectory(dir, { recursive: true });
    yield* fs.writeFileString(
      temporary,
      JSON.stringify({ what, startedAt, install })
    );
    yield* fs.rename(temporary, at.record);
    yield* prune(dir, at.id);

    return at;
  });
