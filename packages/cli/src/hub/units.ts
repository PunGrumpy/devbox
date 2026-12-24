import type { Snapshot } from "@devbox/machine/snapshot.ts";

import { own } from "./own.ts";

/** What the hub keeps about one unit between samples. */
export interface Counted {
  /** Its restart counter as last seen. */
  readonly seen: number;
  /** How many times it restarted in each of the last samples, oldest first. */
  readonly recent: readonly number[];
  /** Whether it was said to be restarting over and over, and not yet said to have stopped. */
  readonly looping: boolean;
  /** How many samples in a row its machine has gone without reporting. */
  readonly away?: number;
}

export interface Units {
  readonly [machine: string]: Readonly<Record<string, Counted>>;
}

export interface UnitNotice {
  readonly kind: "unit";
  readonly machine: string;
  readonly unit: string;
  readonly to: "looping" | "steady";
  /** How many times it restarted in the samples counted when this was said. */
  readonly restarts: number;
  readonly at: string;
}

/** A unit restarted this many times within `WINDOW` samples is said to be restarting over and over. */
export const RESTARTS = 3;

/** How many samples restarts are counted over, and how many without one end the restarting. */
export const WINDOW = 15;

const sum = (counts: readonly number[]) =>
  counts.reduce((total, count) => total + count, 0);

const FAILED = "failed";

const zeros = (count: number) => Array.from({ length: count }, () => 0);

const counted = (before: Counted, now: number, active: string | undefined) => {
  const missed = before.away ?? 0;
  const placed = missed < WINDOW;
  const since = placed && now >= before.seen ? now - before.seen : 0;

  const recent = placed
    ? [...before.recent, ...zeros(missed), since].slice(-WINDOW)
    : [since];

  const restarts = sum(recent);

  const quiet = recent.length === WINDOW && restarts === 0 && active !== FAILED;

  const looping = before.looping ? !quiet : restarts >= RESTARTS;

  return {
    restarts,
    said: looping === before.looping ? null : looping,
    counted: { seen: now, recent, looping } satisfies Counted,
  };
};

interface Known {
  [machine: string]: Readonly<Record<string, Counted>>;
}

/** A machine keeps a handful of units. A report that names more is read this far. */
export const UNITS_READ = 32;

/** `units` as they stand after their machine went `missed` more samples without reporting. */
export const awayOf = (units: Readonly<Record<string, Counted>>, missed = 1) =>
  Object.fromEntries(
    Object.entries(units).map(([unit, each]) => [
      unit,
      { ...each, away: (each.away ?? 0) + missed } satisfies Counted,
    ])
  );

/**
 * A unit that restarts 3 times within 15 samples is said once, and said again once it has gone 15
 * samples without a restart. The first sample of a unit only notes its counter. A counter that goes
 * down, as it does when the unit is started by hand or the machine boots, is the new count to go
 * from, and no restart. A unit its machine no longer reports counts as not restarting, and is
 * forgotten once nothing is left to say about it. A machine that reports no units, and one missing
 * from a sample, keeps what was said about it. When it reports again within 15 samples, the
 * restarts since are counted, for they did happen in that time. After longer they are only noted,
 * since the restarts of a day away are not the restarts of a minute. A unit that has failed is not said to
 * have stopped restarting. A counter that is not a whole number from 0 up is not read.
 */
export const nextUnits = (previous: Units | undefined, snapshot: Snapshot) => {
  const units: Known = Object.fromEntries(
    Object.entries(previous ?? {}).map(([name, each]) => [name, awayOf(each)])
  );

  const notices: UnitNotice[] = [];

  for (const { name, units: all } of snapshot.machines) {
    if (all === null) {
      continue;
    }

    const reported = all
      .filter(({ restarts }) => Number.isInteger(restarts) && restarts >= 0)
      .slice(0, UNITS_READ);

    const before = own(previous, name) ?? {};
    const now: Record<string, Counted> = {};
    const named = new Set(reported.map(({ unit }) => unit));
    const states = new Map(reported.map(({ unit, active }) => [unit, active]));

    const counters = new Map([
      ...Object.entries(before).map(
        ([unit, { seen }]) => [unit, seen] as const
      ),
      ...reported.map(({ unit, restarts }) => [unit, restarts] as const),
    ]);

    for (const [unit, counter] of counters) {
      const kept = own(before, unit);

      const next =
        kept === undefined
          ? {
              counted: { seen: counter, recent: [], looping: false },
              said: null,
              restarts: 0,
            }
          : counted(kept, counter, states.get(unit));

      if (named.has(unit) || next.counted.looping || next.restarts > 0) {
        now[unit] = next.counted;
      }

      if (next.said !== null) {
        notices.push({
          unit,
          kind: "unit",
          machine: name,
          to: next.said ? "looping" : "steady",
          restarts: next.restarts,
          at: snapshot.generatedAt,
        });
      }
    }

    units[name] = now;
  }

  return { units: units satisfies Units, notices };
};

/** The units said to be restarting over and over, by machine, for the machines that have one. */
export const loopingOf = (units: Units | undefined) =>
  Object.fromEntries(
    Object.entries(units ?? {}).flatMap(([machine, counts]) => {
      const looping = Object.entries(counts).flatMap(
        ([unit, { looping: is }]) => (is ? [unit] : [])
      );

      return looping.length === 0 ? [] : [[machine, looping] as const];
    })
  );

export const unitSentence = ({ machine, restarts, to, unit }: UnitNotice) =>
  to === "looping"
    ? `${unit} on ${machine} has restarted ${restarts} times in ${WINDOW} minutes`
    : `${unit} on ${machine} has stopped restarting`;
