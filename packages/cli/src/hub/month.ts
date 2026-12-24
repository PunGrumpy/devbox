import type { History, Series, UsageSeries } from "./history.ts";
import type { Reply } from "./login.ts";
import { own } from "./own.ts";

/** One reading hour by hour: the mean of each hour's samples and the highest of them. */
interface Hours {
  readonly average: Series;
  readonly peak: Series;
}

type HourlyUsage = { readonly [Key in keyof UsageSeries]: Hours };

/**
 * A month of each machine's usage, one row an hour, newest last, null for an hour with no sample.
 * Every machine's rows end with the hour that began at `hourAt`, which the newest sample fell in,
 * so the newest row is that hour so far. A machine's rows start with the first hour it reported.
 */
export interface Month {
  readonly hourAt: string;
  readonly vitals: Readonly<Record<string, HourlyUsage>>;
}

/** Where the page asks for the month, apart from the day, which it asks for every few seconds. */
export const MONTH_PATH = "/api/month";

/** The month as `MONTH_PATH` answers with it, its numbers unindented. */
export const monthReply = (month: Month) =>
  ({
    status: 200,
    headers: {
      "cache-control": "no-store",
      "content-type": "application/json; charset=utf-8",
    },
    body: `${JSON.stringify(month)}\n`,
  }) satisfies Reply;

/** 30 days of hours. */
export const MONTH_LIMIT = 720;

const HOUR_MS = 3_600_000;
const MS = 1000;

const READINGS = ["load", "cpu", "memory", "disk", "network"] as const;

const isReading = (value: number | null): value is number => value !== null;

const nulls = (length: number) => Array.from({ length }, () => null);

/** A month with no rows yet, whose newest hour is the one `at` falls in. */
export const emptyMonth = (at: number) => {
  const empty: Month = {
    hourAt: new Date(Math.floor(at / HOUR_MS) * HOUR_MS).toISOString(),
    vitals: {},
  };

  return empty;
};

const rowOf = (samples: Series) => {
  const values = samples.filter(isReading);

  return values.length === 0
    ? { average: null, peak: null }
    : {
        average: Math.round(
          values.reduce((sum, value) => sum + value, 0) / values.length
        ),
        peak: Math.max(...values),
      };
};

const placed = (rows: Series, hours: number, value: number | null) => {
  if (rows.length === 0) {
    return [value];
  }

  return [
    ...(hours === 0
      ? rows.slice(0, -1)
      : [...rows, ...nulls(Math.min(hours - 1, MONTH_LIMIT))]),
    value,
  ].slice(-MONTH_LIMIT);
};

const NO_HOURS: Hours = { average: [], peak: [] };

/**
 * The month once `history` holds the sample taken at `at`. The row of the hour that sample fell in
 * is worked out again from the samples the history holds of that hour, so folding the same history
 * twice changes nothing, and a hub that starts again mid-hour neither loses nor counts twice the
 * samples it took before. Each hour since the month's newest is a row of null, and a machine with
 * no reading left in the month is dropped. A sample older than the month's newest hour changes
 * nothing.
 */
export const nextMonth = (
  previous: Month | undefined,
  history: History,
  at: number
) => {
  const hour = Math.floor(at / HOUR_MS);

  const before =
    previous === undefined
      ? hour
      : Math.floor(Date.parse(previous.hourAt) / HOUR_MS);

  if (previous !== undefined && before > hour) {
    return previous;
  }

  const moved = hour - before;

  const inHour =
    Math.floor((at - hour * HOUR_MS) / (history.sampleSeconds * MS)) + 1;

  const vitals: Record<string, HourlyUsage> = {};

  for (const name of new Set([
    ...Object.keys(previous?.vitals ?? {}),
    ...Object.keys(history.vitals),
  ])) {
    const kept = own(previous?.vitals, name);
    const minutes = own(history.vitals, name);

    const hoursOf = (key: keyof UsageSeries) => {
      const { average, peak } = kept?.[key] ?? NO_HOURS;
      const row = rowOf(minutes?.[key].slice(-inHour) ?? []);

      return {
        average: placed(average, moved, row.average),
        peak: placed(peak, moved, row.peak),
      };
    };

    const next = {
      load: hoursOf("load"),
      cpu: hoursOf("cpu"),
      memory: hoursOf("memory"),
      disk: hoursOf("disk"),
      network: hoursOf("network"),
    } satisfies HourlyUsage;

    if (READINGS.some((key) => next[key].average.some(isReading))) {
      vitals[name] = next;
    }
  }

  return { hourAt: emptyMonth(at).hourAt, vitals } satisfies Month;
};
