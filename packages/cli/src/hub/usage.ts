import { diskKey, mountIn, watchedDisks } from "./disks.ts";
import type { DiskedSnapshot, Watched } from "./disks.ts";
import { usageOf } from "./history.ts";
import { own } from "./own.ts";

export type Reading = "disk" | "memory" | "load";

export type Level = "ok" | "warning" | "high";

/** What was last said about one reading, and a level seen since that has not yet held. */
export interface Told {
  readonly said: Level;
  readonly pending?: { readonly level: Level; readonly samples: number };
  /** Samples in a row that did not hold the disk this is about. */
  readonly missed?: number;
  /** The bytes of the disk this is about, when it was last seen. Absent on what an older hub kept. */
  readonly size?: number;
}

export interface Usage {
  readonly [machine: string]: Readonly<Record<string, Told>>;
}

export interface UsageNotice {
  readonly kind: "usage";
  readonly machine: string;
  readonly reading: Reading;
  readonly to: Level;
  /** The reading as a whole percent when this was said. */
  readonly percent: number;
  readonly at: string;
  /** Where the disk is mounted, on a machine that reports more than one. Absent otherwise. */
  readonly mount?: string;
}

interface Rule {
  readonly hold: number;
  readonly steps: readonly { readonly level: Level; readonly from: number }[];
}

const HIGH_FROM = 95;

/**
 * What is said of each reading: how many samples in a row a level must be seen for, and the
 * percent each level above ok starts at, lowest first. These are the page's own levels: a warning
 * from 80% and high from 95%, and a load that is high past the number of cores. A disk fills
 * slowly, so it is said at both. Memory and load swing with the work, so each is said only when
 * high, and only once it has stayed there.
 */
export const RULES = {
  disk: {
    hold: 2,
    steps: [
      { level: "warning", from: 80 },
      { level: "high", from: HIGH_FROM },
    ],
  },
  memory: { hold: 10, steps: [{ level: "high", from: HIGH_FROM }] },
  load: { hold: 15, steps: [{ level: "high", from: 101 }] },
} satisfies Record<Reading, Rule>;

const FORGOTTEN_AFTER = 60;

const SINGLE: readonly Reading[] = ["memory", "load"];

const RANK = { ok: 0, warning: 1, high: 2 } satisfies Record<Level, number>;

const LEAVES_UNDER = 5;

const levelOf = (rule: Rule, percent: number, said: Level) => {
  let level: Level = "ok";

  for (const step of rule.steps) {
    const held = RANK[step.level] <= RANK[said];

    if (percent >= (held ? step.from - LEAVES_UNDER : step.from)) {
      ({ level } = step);
    }
  }

  return level;
};

const OK: Told = { said: "ok" };

const isPast = (from: Level, seen: Level, to: Level) => {
  const far = RANK[seen] - RANK[from];
  const near = RANK[to] - RANK[from];

  return far * near > 0 && Math.abs(far) >= Math.abs(near);
};

const nextTold = (rule: Rule, before: Told, percent: number) => {
  const level = levelOf(rule, percent, before.said);

  if (level === before.said) {
    return { told: { said: level } satisfies Told, say: false };
  }

  const samples =
    before.pending !== undefined &&
    isPast(before.said, before.pending.level, level)
      ? before.pending.samples + 1
      : 1;

  if (samples < rule.hold) {
    return {
      told: { said: before.said, pending: { level, samples } } satisfies Told,
      say: false,
    };
  }

  return {
    told: { said: level } satisfies Told,
    say: level === "ok" || RANK[level] > RANK[before.said],
  };
};

const settled = ({ missed, said, size }: Told) =>
  ({
    said,
    ...(missed !== undefined && { missed }),
    ...(size !== undefined && { size }),
  }) satisfies Told;

interface Known {
  [machine: string]: Readonly<Record<string, Told>>;
}

const placed = (disk: Watched, before: Known[string]) => {
  const keys = Object.keys(before);

  if (disk.mount !== null || keys.every((key) => mountIn(key) === null)) {
    return [disk];
  }

  const same = keys.filter((key) => before[key]?.size === disk.size);

  return same.length === 1
    ? same.map((key) => ({ ...disk, mount: mountIn(key) ?? "/" }))
    : [];
};

const nowNamed = (before: Known[string], watched: readonly Watched[]) => {
  const { disk: told, ...rest } = before;

  const same = watched.flatMap((disk) =>
    disk.size === told?.size ? [diskKey(disk)] : []
  );

  const [key] = same;

  if (
    told === undefined ||
    key === undefined ||
    same.includes("disk") ||
    Object.keys(rest).some((each) => mountIn(each) !== null)
  ) {
    return before;
  }

  return same.length === 1 ? { ...rest, [key]: told } : rest;
};

/**
 * A reading that rises a level is said once it has held there, and said again when it is back to
 * ok. A level already said holds until the reading is 5 points under where it starts, so a
 * reading that sits on the line is said once. A sample at a level further off counts for the level
 * short of it too, so a disk that reads 95% and 94% in turn has held over 80%. A machine that
 * reports no vitals keeps what was said about it, and so does one missing from a sample, so neither
 * is said twice when it answers again.
 *
 * Each disk a machine reports is followed on its own, so a second disk that fills is said even
 * where the first already was. What was said of a disk that is no longer mounted is kept for an
 * hour, so a share that comes and goes is not said each time, nor is another disk at its place that
 * is as full. A disk that reports no size for a sample keeps what was said about it. While a machine
 * that had several disks names none, the one in its vitals is the one of that size, and where none
 * or several are, nothing is said of it. When a machine first names its disks, what was said of the
 * one in its vitals goes to the disk of that size, which is not the root where the home has its own.
 */
export const nextUsage = (
  previous: Usage | undefined,
  snapshot: DiskedSnapshot
) => {
  const usage: Known = { ...previous };
  const notices: UsageNotice[] = [];

  for (const machine of snapshot.machines) {
    const { name, vitals } = machine;
    const watched = watchedDisks(machine);
    const before = nowNamed(own(previous, name) ?? {}, watched);

    if (vitals === null) {
      usage[name] = Object.fromEntries(
        Object.entries(before).map(([reading, told]) => [
          reading,
          settled(told),
        ])
      );
      continue;
    }

    const percents = usageOf(vitals);
    const now: Record<string, Told> = {};

    const follow = (
      key: string,
      reading: Reading,
      percent: number | null,
      disk?: Watched & { readonly isNamed: boolean }
    ) => {
      const kept = before[key];

      if (percent === null) {
        if (kept !== undefined) {
          now[key] = settled(kept);
        }

        return;
      }

      const { told, say } = nextTold(RULES[reading], kept ?? OK, percent);

      now[key] = disk === undefined ? told : { ...told, size: disk.size };

      if (say) {
        const notice: UsageNotice = {
          kind: "usage",
          machine: name,
          to: told.said,
          at: snapshot.generatedAt,
          reading,
          percent,
        };

        notices.push(
          disk?.isNamed === true && disk.mount !== null
            ? { ...notice, mount: disk.mount }
            : notice
        );
      }
    };

    for (const reading of SINGLE) {
      follow(reading, reading, percents[reading]);
    }

    const disks = watched.flatMap((disk) => placed(disk, before));
    const isNamed = disks.length > 1 || watched[0]?.mount !== disks[0]?.mount;

    for (const disk of disks) {
      follow(diskKey(disk), "disk", disk.percent, { ...disk, isNamed });
    }

    for (const [key, told] of Object.entries(before)) {
      const { missed = 0 } = told;

      if (now[key] === undefined && missed < FORGOTTEN_AFTER) {
        now[key] = { ...settled(told), missed: missed + 1 };
      }
    }

    usage[name] = now;
  }

  return { usage: usage satisfies Usage, notices };
};

const NAMED = {
  disk: "The disk",
  memory: "Memory",
  load: "Load",
} satisfies Record<Reading, string>;

const minutes = (reading: Reading) => `${RULES[reading].hold} minutes`;

/**
 * What a notice says. A machine with one disk reads as it always has, `The disk on edge-7 is 95%
 * full`, and one with several names the disk the notice is about, `The disk at /home on edge-7 is 95% full`.
 */
export const usageSentence = ({
  machine,
  mount,
  percent,
  reading,
  to,
}: UsageNotice) => {
  const named = mount === undefined ? NAMED[reading] : `The disk at ${mount}`;

  if (to === "ok") {
    return `${named} on ${machine} is back to ${percent}%`;
  }

  if (reading === "disk") {
    return `${named} on ${machine} is ${percent}% full`;
  }

  return reading === "memory"
    ? `Memory on ${machine} has been ${HIGH_FROM}% full or more for ${minutes(reading)}`
    : `${machine} has had more work than cores for ${minutes(reading)}`;
};
