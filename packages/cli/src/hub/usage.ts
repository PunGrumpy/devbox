import type { Snapshot } from "@devbox/machine/snapshot.ts";

import { usageOf } from "./history.ts";
import { own } from "./own.ts";

export type Reading = "disk" | "memory" | "load";

export type Level = "ok" | "warning" | "high";

/** What was last said about one reading, and a level seen since that has not yet held. */
export interface Told {
  readonly said: Level;
  readonly pending?: { readonly level: Level; readonly samples: number };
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

const READINGS: readonly Reading[] = ["disk", "memory", "load"];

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

interface Known {
  [machine: string]: Readonly<Record<string, Told>>;
}

/**
 * A reading that rises a level is said once it has held there, and said again when it is back to
 * ok. A level already said holds until the reading is 5 points under where it starts, so a
 * reading that sits on the line is said once. A sample at a level further off counts for the level
 * short of it too, so a disk that reads 95% and 94% in turn has held over 80%. A machine that
 * reports no vitals keeps what was said about it, and so does one missing from a sample, so neither
 * is said twice when it answers again.
 */
export const nextUsage = (previous: Usage | undefined, snapshot: Snapshot) => {
  const usage: Known = { ...previous };
  const notices: UsageNotice[] = [];

  for (const { name, vitals } of snapshot.machines) {
    const before = own(previous, name) ?? {};

    if (vitals === null) {
      usage[name] = Object.fromEntries(
        Object.entries(before).map(([reading, { said }]) => [reading, { said }])
      );
      continue;
    }

    const percents = usageOf(vitals);
    const now: Record<string, Told> = {};

    for (const reading of READINGS) {
      const percent = percents[reading];

      if (percent === null) {
        const kept = before[reading];

        if (kept !== undefined) {
          now[reading] = { said: kept.said };
        }

        continue;
      }

      const { told, say } = nextTold(
        RULES[reading],
        before[reading] ?? OK,
        percent
      );

      now[reading] = told;

      if (say) {
        notices.push({
          kind: "usage",
          machine: name,
          to: told.said,
          at: snapshot.generatedAt,
          reading,
          percent,
        });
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

export const usageSentence = ({
  machine,
  percent,
  reading,
  to,
}: UsageNotice) => {
  if (to === "ok") {
    return `${NAMED[reading]} on ${machine} is back to ${percent}%`;
  }

  if (reading === "disk") {
    return `The disk on ${machine} is ${percent}% full`;
  }

  return reading === "memory"
    ? `Memory on ${machine} has been ${HIGH_FROM}% full or more for ${minutes(reading)}`
    : `${machine} has had more work than cores for ${minutes(reading)}`;
};
