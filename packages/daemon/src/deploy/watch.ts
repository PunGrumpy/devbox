import { ProjectWatch, WATCHED_DAYS } from "@devbox/machine/project.ts";
import type { WatchedDay } from "@devbox/machine/project.ts";
import { Schema } from "effect";

/**
 * How long after one check of a live release the next is due. devboxd looks at a project every
 * `LOOK_MS`, so the second look after a check, about a minute later, checks again. It counts from when
 * the check began, so an app that hangs is asked as often as one that answers.
 */
export const WATCH_MS = 55_000;

/** How many checks in a row fail before a project is down. */
export const DOWN_AFTER = 2;

const IN_A_ROW_MS = 150_000;

const DAY_MS = 24 * 60 * 60 * 1000;

const DAY_CHARS = "2026-12-25".length;

/** What the checks of a project found, and when the last one was. */
export const Checked = Schema.Struct({
  at: Schema.String,
  watch: ProjectWatch,
});

export type Checked = typeof Checked.Type;

/** `Checked` as its file holds it. */
export const CheckedJson = Schema.fromJsonString(Checked);

/**
 * What devboxd knows of a project's checks. `misses` are the ones that failed in a row, which only
 * its memory holds, so a devboxd or a machine that starts again counts them from none.
 */
export interface Checks {
  readonly last: Checked | null;
  readonly misses: number;
}

const passedSince = ({ last }: Checks, at: string) =>
  last === null ? Number.NaN : Date.parse(at) - Date.parse(last.at);

/** Whether a check is due at `at`. One is, too, where the clock was set back since the last. */
export const isDue = (checks: Checks, at: string) => {
  const passed = passedSince(checks, at);

  return !(passed >= 0 && passed < WATCH_MS);
};

const countedIn = (
  days: readonly WatchedDay[],
  at: string,
  isMiss: boolean
) => {
  const day = at.slice(0, DAY_CHARS);
  const before = days.find((each) => each.day === day);

  const oldest = new Date(Date.parse(day) - (WATCHED_DAYS - 1) * DAY_MS)
    .toISOString()
    .slice(0, DAY_CHARS);

  return [
    ...days.filter((each) => each.day !== day && each.day >= oldest),
    {
      day,
      checks: (before?.checks ?? 0) + 1,
      failed: (before?.failed ?? 0) + (isMiss ? 1 : 0),
    } satisfies WatchedDay,
  ]
    .toSorted((a, b) => Date.parse(a.day) - Date.parse(b.day))
    .slice(-WATCHED_DAYS);
};

/**
 * `checks` with one more, begun at `at`, which met `why`, or null where the release answered. A project
 * goes down on the second in a row that fails, and up on the first that does not. One that comes
 * long after the last, as when the machine slept, starts the row again.
 */
export const checkedAt = (checks: Checks, why: string | null, at: string) => {
  const passed = passedSince(checks, at);
  const isInARow = passed > 0 && passed < IN_A_ROW_MS;
  const misses = why === null ? 0 : (isInARow ? checks.misses : 0) + 1;
  const before = checks.last?.watch ?? { up: true, since: at, days: [] };
  const up = why === null || (before.up && misses < DOWN_AFTER);

  return {
    misses,
    last: {
      at,
      watch: {
        up,
        since: up === before.up ? before.since : at,
        why: up ? null : why,
        days: countedIn(before.days, at, why !== null),
      },
    },
  } satisfies Checks;
};

/** `checks` once a new release settled at `at`, which has just answered, so the project is up. */
export const settledAt = ({ last }: Checks, at: string) =>
  ({
    misses: 0,
    last:
      last === null || last.watch.up
        ? last
        : { ...last, watch: { ...last.watch, up: true, since: at, why: null } },
  }) satisfies Checks;
