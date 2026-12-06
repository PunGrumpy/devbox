import { bucketRanges } from "@/lib/buckets";
import { niceMax } from "@/lib/chart";
import type { Series } from "@/lib/chart";
import { BAR_COUNT, levelOf } from "@/lib/machines";
import type { Snapshot, VitalKey } from "@/lib/machines";
import type { Month } from "@/lib/month";
import { dayHeads, hourHeads, usageReadouts } from "@/lib/readout";

export const USAGES = [
  { key: "load", label: "Load" },
  { key: "cpu", label: "CPU" },
  { key: "memory", label: "Memory" },
  { key: "disk", label: "Disk" },
  { key: "network", label: "Network" },
] as const satisfies readonly { key: VitalKey; label: string }[];

/** How far back the Usage chart looks: the day of samples, or a week or a month of hours. */
export const SPANS = [
  { key: "day", label: "24h" },
  { key: "week", label: "7d" },
  { key: "month", label: "30d" },
] as const;

export type SpanKey = (typeof SPANS)[number]["key"];

export type LongSpan = Exclude<SpanKey, "day">;

const HOUR_SECONDS = 3600;

/**
 * What a span longer than the day draws: how many hours it covers, in how many buckets, what the
 * chart's axis says under it, and the span in words.
 */
export const LONG_SPANS = {
  month: {
    buckets: 120,
    hours: 720,
    times: ["30d", "25d", "20d", "15d", "10d", "5d", "now"],
    words: "30 days",
  },
  week: {
    buckets: 84,
    hours: 168,
    times: ["7d", "6d", "5d", "4d", "3d", "2d", "1d", "now"],
    words: "7 days",
  },
} as const satisfies Record<
  LongSpan,
  { buckets: number; hours: number; times: readonly string[]; words: string }
>;

/** What the Usage chart says when the hub has samples of the machine but none of its usage. */
export const noUsageIn = (words: string) =>
  `The machine reported no usage in the last ${words}.`;

export const NO_USAGE = noUsageIn("24 hours");

/** One bucket of a usage chart: the mean of its samples and the highest of them. */
export interface UsageBucket {
  readonly average: number;
  readonly peak: number;
}

interface Readings {
  readonly average: Series;
  readonly peak: Series;
}

interface Slots {
  readonly count: number;
  readonly slotSeconds: number;
  readonly spanSeconds: number;
}

const PERCENT = 100;
const MS = 1000;
const THOUSAND = 1000;
const RATE_STEPS = [1, THOUSAND, THOUSAND ** 2];
const DAY_SECONDS = 86_400;

const isReading = (value: number | null): value is number =>
  value !== null && Number.isFinite(value);

const known = (values: Series) => values.filter(isReading);

const meanOf = (values: readonly number[]) =>
  values.reduce((sum, value) => sum + value, 0) / values.length;

const daySlots = (sampleSeconds: number, count: number) =>
  ({
    count,
    slotSeconds: sampleSeconds,
    spanSeconds: DAY_SECONDS,
  }) satisfies Slots;

/** A machine's samples of one reading, or none when the hub has no usage of it. */
export const usageOf = (
  history: Snapshot["history"],
  name: string,
  key: VitalKey
) => history.vitals[name]?.[key] ?? [];

const bucketsOf = (
  { average, peak }: Readings,
  { count, slotSeconds, spanSeconds }: Slots
) =>
  bucketRanges(average.length, slotSeconds, count, spanSeconds).map(
    ([start, end]) => {
      const means = known(average.slice(start, end));
      const highs = known(peak.slice(start, end));

      return means.length === 0 || highs.length === 0
        ? null
        : ({
            average: meanOf(means),
            peak: Math.max(...highs),
          } satisfies UsageBucket);
    }
  );

/**
 * The samples of one reading in `count` buckets that together cover a day, as the latency chart
 * buckets its own: each bucket's mean and peak, or null for a bucket with no sample.
 */
export const usageBuckets = (
  samples: Series,
  sampleSeconds: number,
  count: number = BAR_COUNT
) =>
  bucketsOf(
    { average: samples, peak: samples },
    daySlots(sampleSeconds, count)
  );

const perOf = (peak: number) =>
  RATE_STEPS.findLast((step) => peak >= step) ?? 1;

const summaryOf = (
  readings: Readings,
  key: VitalKey,
  newestAt: number,
  { count, slotSeconds, spanSeconds }: Slots
) => {
  const averages = known(readings.average);
  const latest = averages.at(-1);

  if (latest === undefined) {
    return null;
  }

  const peak = Math.max(...known(readings.peak));
  const { length } = readings.peak;
  const at = readings.peak.lastIndexOf(peak);

  const bucket = bucketRanges(
    length,
    slotSeconds,
    count,
    spanSeconds
  ).findIndex(([start, end]) => at >= start && at < end);

  const per = key === "network" ? perOf(peak) : 1;

  return {
    average: Math.round(meanOf(averages)),
    level: key === "network" ? "ok" : levelOf(key, latest),
    max:
      key === "network"
        ? Math.max(1, niceMax(peak / per))
        : Math.max(PERCENT, niceMax(peak)),
    peakAt: newestAt - (length - 1 - at) * slotSeconds * MS,
    peakBucket: bucket === -1 ? null : bucket,
    peak,
    per,
  };
};

/**
 * What a reading did over the day: its mean and peak, as whole percents or for network whole
 * kilobytes a second, which bucket and when the peak fell, the newest sample's level, and the top
 * of a scale that holds every sample. A load past 100% raises the scale; CPU, memory and disk
 * never pass it. Network has no level and no 100%: its scale fits its peak, counted in `per`
 * samples to each step of the scale. Null when there is no sample.
 */
export const usageSummary = (
  samples: Series,
  key: VitalKey,
  {
    generatedAt,
    sampleSeconds,
  }: Pick<Snapshot, "generatedAt"> & Pick<Snapshot["history"], "sampleSeconds">,
  count: number = BAR_COUNT
) =>
  summaryOf(
    { average: samples, peak: samples },
    key,
    Date.parse(generatedAt),
    daySlots(sampleSeconds, count)
  );

/**
 * Everything a machine's page draws of each reading over the day: its buckets, what each bucket's
 * popover says, and the day's summary, null when there is no sample.
 */
export const machineUsage = (
  snapshot: Pick<Snapshot, "generatedAt" | "history">,
  name: string
) => {
  const heads = dayHeads(snapshot);

  const dayOf = (key: VitalKey) => {
    const samples = usageOf(snapshot.history, name, key);
    const buckets = usageBuckets(samples, snapshot.history.sampleSeconds);

    return {
      buckets,
      readouts: usageReadouts(heads, buckets, key),
      summary: usageSummary(samples, key, {
        generatedAt: snapshot.generatedAt,
        sampleSeconds: snapshot.history.sampleSeconds,
      }),
    };
  };

  return {
    cpu: dayOf("cpu"),
    disk: dayOf("disk"),
    load: dayOf("load"),
    memory: dayOf("memory"),
    network: dayOf("network"),
  } satisfies Record<VitalKey, ReturnType<typeof dayOf>>;
};

export type MachineUsage = ReturnType<typeof machineUsage>;

/**
 * What a machine's page draws of each reading over the last week or month, as `machineUsage` does
 * for the day, from the hours the hub keeps. A bucket is the mean of its hours' means and the
 * highest of their peaks. A machine the hub has kept fewer hours of than the span has a chart
 * empty to the left of its first hour, and its mean and peak are of the hours there are.
 */
export const spanUsage = (
  month: Month,
  name: string,
  span: LongSpan,
  now: number
) => {
  const { buckets: count, hours } = LONG_SPANS[span];
  const hourAt = Date.parse(month.hourAt);

  const slots = {
    count,
    slotSeconds: HOUR_SECONDS,
    spanSeconds: hours * HOUR_SECONDS,
  } satisfies Slots;

  const heads = hourHeads(hourAt, count, hours / count, now);

  const spanOf = (key: VitalKey) => {
    const kept = month.vitals[name]?.[key];

    const readings = {
      average: kept?.average.slice(-hours) ?? [],
      peak: kept?.peak.slice(-hours) ?? [],
    } satisfies Readings;

    const buckets = bucketsOf(readings, slots);

    return {
      buckets,
      readouts: usageReadouts(heads, buckets, key),
      summary: summaryOf(readings, key, hourAt, slots),
    };
  };

  return {
    cpu: spanOf("cpu"),
    disk: spanOf("disk"),
    load: spanOf("load"),
    memory: spanOf("memory"),
    network: spanOf("network"),
  } satisfies MachineUsage;
};

const MIN_HOURS = 12;
const MIN_RISE = 2;
const HORIZON_DAYS = 14;
const FRESH_SECONDS = 1800;
const STEADY_SHARE = 0.4;

interface Point {
  readonly index: number;
  readonly value: number;
}

const slopeOf = (points: readonly Point[]) => {
  const meanIndex = meanOf(points.map(({ index }) => index));
  const meanValue = meanOf(points.map(({ value }) => value));

  const spread = points.reduce(
    (sum, { index }) => sum + (index - meanIndex) ** 2,
    0
  );

  return spread === 0
    ? 0
    : points.reduce(
        (sum, { index, value }) =>
          sum + (index - meanIndex) * (value - meanValue),
        0
      ) / spread;
};

/**
 * When a disk that grew all day will be full, if it will be within two weeks: in about how many
 * whole days, its newest percent, and how many points it gains in a day, by a straight line through
 * the day. Each half of the day must rise at two fifths of that rate or more, so one jump, such as
 * an install, or a fill that stopped says nothing. Null
 * too when the samples span under 12 hours, the newest is over half an hour old or below the day's
 * highest, or the rise is under 2 points.
 */
export const diskForecast = (samples: Series, sampleSeconds: number) => {
  const points = samples.flatMap((value, index) =>
    isReading(value) ? [{ index, value } satisfies Point] : []
  );

  const newest = points.at(-1);
  const [oldest] = points;

  if (newest === undefined || oldest === undefined) {
    return null;
  }

  const span = newest.index - oldest.index;
  const middle = oldest.index + span / 2;

  if (
    span * sampleSeconds < MIN_HOURS * HOUR_SECONDS ||
    (samples.length - 1 - newest.index) * sampleSeconds > FRESH_SECONDS ||
    newest.value < Math.max(...points.map(({ value }) => value)) ||
    newest.value >= PERCENT
  ) {
    return null;
  }

  const slope = slopeOf(points);

  const slowerHalf = Math.min(
    slopeOf(points.filter(({ index }) => index <= middle)),
    slopeOf(points.filter(({ index }) => index >= middle))
  );

  const perDay = (slope * DAY_SECONDS) / sampleSeconds;
  const days = (PERCENT - newest.value) / perDay;

  if (
    slope * span < MIN_RISE ||
    slowerHalf < slope * STEADY_SHARE ||
    days > HORIZON_DAYS
  ) {
    return null;
  }

  return { days: Math.max(1, Math.round(days)), now: newest.value, perDay };
};
