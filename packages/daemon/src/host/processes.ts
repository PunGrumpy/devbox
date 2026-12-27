import path from "node:path";

import { Host } from "@devbox/machine/host.ts";
import type { Process } from "@devbox/machine/inventory.ts";
import { Effect, FileSystem, Option } from "effect";

/** The most processes of each kind a round sends: the busiest, and the largest. */
export const TOP = 25;

const TICKS_PER_SECOND = 100;
const PERCENT = 100;
const KIB = 1024;
const UTIME = 11;
const STIME = 12;
const STARTTIME = 19;
const PID = /^\d+$/u;

interface Stat {
  readonly name: string;
  readonly ticks: number;
  readonly start: string;
}

/** What `/proc/<pid>/stat` says of a process, or null where it is not one. */
export const statOf = (text: string) => {
  const open = text.indexOf("(");
  const close = text.lastIndexOf(")");

  if (open === -1 || close < open) {
    return null;
  }

  const fields = text
    .slice(close + 1)
    .trim()
    .split(" ");

  const ticks = Number(fields[UTIME]) + Number(fields[STIME]);
  const start = fields[STARTTIME];

  return Number.isFinite(ticks) && start !== undefined
    ? ({ ticks, start, name: text.slice(open + 1, close) } satisfies Stat)
    : null;
};

const lineOf = (text: string, key: string) =>
  new RegExp(`^${key}:\\s*(?<value>.*)$`, "mu").exec(text)?.groups?.value;

/** The real uid of a process and its resident bytes, from `/proc/<pid>/status`. */
export const statusOf = (text: string) => {
  const uid = Number(lineOf(text, "Uid")?.split(/\s+/u)[0]);

  const rss = /^(?<kib>\d+) kB$/u.exec(lineOf(text, "VmRSS") ?? "")?.groups
    ?.kib;

  return Number.isInteger(uid)
    ? { uid, memory: rss === undefined ? 0 : Number(rss) * KIB }
    : null;
};

/** The name of each uid in a `passwd` file. */
export const usersOf = (passwd: string) =>
  new Map(
    passwd.split("\n").flatMap((line) => {
      const [name, , uid] = line.split(":");

      return name === undefined || name === "" || uid === undefined
        ? []
        : [[Number(uid), name] as const];
    })
  );

/** The seconds since boot `/proc/uptime` gives, or null. */
export const uptimeOf = (text: string) => {
  const seconds = Number(text.split(" ")[0]);

  return Number.isFinite(seconds) ? seconds : null;
};

interface Read {
  readonly pid: number;
  readonly stat: Stat;
  readonly uid: number;
  readonly memory: number;
}

interface Round {
  readonly uptime: number;
  readonly ticksByStart: ReadonlyMap<string, number>;
}

const keyOf = (read: Read) => `${read.pid}:${read.stat.start}`;

/**
 * The busiest `TOP` by CPU, then those of the largest `TOP` by memory that are not among them, so
 * no process is sent twice.
 */
export const topOf = (all: readonly Process[]) => {
  const busiest = all
    .toSorted((a, b) => b.cpu - a.cpu || b.memory - a.memory)
    .slice(0, TOP);

  const sent = new Set(busiest.map(({ pid }) => pid));

  const largest = all
    .toSorted((a, b) => b.memory - a.memory)
    .slice(0, TOP)
    .filter(({ pid }) => !sent.has(pid));

  return [...busiest, ...largest];
};

/**
 * A reader of this machine's processes, which keeps the CPU ticks of each between its rounds: a
 * process's CPU is the percent of one core it used since the round before, 0 in the first round.
 * Each round gives the busiest and the largest, as `topOf` picks them. A process that ends while it
 * is read is left out. Null on a machine with no `/proc`, which cannot tell.
 */
export const processesReader = () => {
  let last: Round | null = null;

  return Effect.gen(function* () {
    const host = yield* Host;
    const fs = yield* FileSystem.FileSystem;
    const proc = path.join(host.rootDir, "proc");
    const read = (file: string) => fs.readFileString(file).pipe(Effect.option);

    const [entries, passwd, uptime] = yield* Effect.all([
      fs.readDirectory(proc).pipe(Effect.orElseSucceed(() => null)),
      read(path.join(host.etc, "passwd")),
      read(path.join(proc, "uptime")),
    ]);

    if (entries === null) {
      return null;
    }

    const users = usersOf(Option.getOrElse(passwd, () => ""));

    const now = Option.getOrNull(
      Option.flatMap(uptime, (u) => Option.fromNullOr(uptimeOf(u)))
    );

    const reads = yield* Effect.forEach(
      entries.filter((entry) => PID.test(entry)),
      (pid) =>
        Effect.map(
          Effect.all([
            read(path.join(proc, pid, "stat")),
            read(path.join(proc, pid, "status")),
          ]),
          ([stat, status]) => {
            const s = Option.getOrNull(Option.map(stat, statOf));
            const t = Option.getOrNull(Option.map(status, statusOf));

            return s === null || t === null
              ? []
              : [{ pid: Number(pid), stat: s, ...t } satisfies Read];
          }
        ),
      { concurrency: 32 }
    ).pipe(Effect.map((each) => each.flat()));

    const before = last;
    const seconds = now === null || before === null ? 0 : now - before.uptime;

    const cpuOf = (r: Read) => {
      const was = before?.ticksByStart.get(keyOf(r));

      return was === undefined || seconds <= 0
        ? 0
        : (Math.max(0, r.stat.ticks - was) / TICKS_PER_SECOND / seconds) *
            PERCENT;
    };

    last =
      now === null
        ? null
        : {
            uptime: now,
            ticksByStart: new Map(reads.map((r) => [keyOf(r), r.stat.ticks])),
          };

    return topOf(
      reads.map(
        (r) =>
          ({
            pid: r.pid,
            user: users.get(r.uid) ?? String(r.uid),
            name: r.stat.name,
            cpu: cpuOf(r),
            memory: r.memory,
          }) satisfies Process
      )
    );
  });
};
