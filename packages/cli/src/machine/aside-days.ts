import { readFileSync } from "node:fs";

import { ASIDE_DAYS } from "@devbox/machine/skill-aside.ts";
import { Context, Schema } from "effect";

import { orNull } from "../clean/folder.ts";

export const DAY_MS = 24 * 60 * 60 * 1000;

const KEPT_MS = ASIDE_DAYS * DAY_MS;

/** Which boot of the machine this is, and for how long it has been up. */
export interface UpFor {
  readonly boot: string;
  readonly ms: number;
}

/** How long this machine has been up, or null where the system does not say. A test takes its place. */
export const Uptime = Context.Reference<() => UpFor | null>(
  "devbox/machine/Uptime",
  {
    defaultValue: () => () =>
      orNull(() => {
        const boot = readFileSync("/proc/sys/kernel/random/boot_id", "utf-8");
        const [seconds] = readFileSync("/proc/uptime", "utf-8").split(" ");

        return { boot: boot.trim(), ms: Number(seconds) * 1000 };
      }),
  }
);

/** What the clock says, and for how long the machine has been up. */
export interface Now {
  readonly wall: number;
  readonly up: UpFor | null;
}

/** How many days this machine counted, and when it counted the last one. */
export const Counted = Schema.Struct({
  days: Schema.Int,
  boot: Schema.NullOr(Schema.String),
  /** How long the machine had been up by then, in milliseconds. */
  steady: Schema.Number,
  wall: Schema.Number,
  /** The day it last looked for what is over. */
  swept: Schema.Int,
});

export type Counted = typeof Counted.Type;

/** The start of a count, at `days`. */
export const countingFrom = (days: number, { up, wall }: Now) =>
  ({
    days,
    wall,
    boot: up?.boot ?? null,
    steady: up?.ms ?? 0,
    swept: days,
  }) satisfies Counted;

/**
 * The days counted by now. The clock people set may jump, so a day counts once the machine has been up
 * for 24 hours more, which no clock changes. Where it started again since, or does not say how long it
 * is up, the clock has to do, and then one look counts one day at most, however far it went.
 */
export const countedBy = (last: Counted, now: Now) => {
  const { up, wall } = now;

  const from = {
    ...last,
    boot: up?.boot ?? null,
    steady: up?.ms ?? 0,
    wall,
  };

  if (up !== null && up.boot === last.boot && up.ms >= last.steady) {
    const more = Math.floor((up.ms - last.steady) / DAY_MS);
    const steady = last.steady + more * DAY_MS;

    return more === 0
      ? last
      : ({
          ...from,
          steady,
          days: last.days + more,
          wall: wall - (up.ms - steady),
        } satisfies Counted);
  }

  if (wall < last.wall) {
    return from satisfies Counted;
  }

  return wall - last.wall < DAY_MS
    ? last
    : ({ ...from, days: last.days + 1 } satisfies Counted);
};

/** When a skill was taken off: by the clock, and by the days counted. */
export interface Taken {
  readonly at: number;
  readonly day: number;
}

/** When it goes for good, by the clock. A machine that was off for a while keeps it for longer. */
export const goesAt = ({ at, day }: Taken, { days, wall }: Counted) => {
  const byDays = wall + (ASIDE_DAYS - (days - day)) * DAY_MS;

  return at - wall > DAY_MS ? byDays : Math.max(at + KEPT_MS, byDays);
};

/** Whether its 30 days are over, both by the days counted and by the clock. */
export const isOver = ({ at, day }: Taken, { days }: Counted, wall: number) =>
  days - day >= ASIDE_DAYS && (at > wall || wall - at >= KEPT_MS);
