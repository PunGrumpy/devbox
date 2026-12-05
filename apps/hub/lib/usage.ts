import { bucketRanges } from "@/lib/buckets";
import { niceMax } from "@/lib/chart";
import type { Series } from "@/lib/chart";
import { BAR_COUNT, levelOf } from "@/lib/machines";
import type { Snapshot, VitalKey } from "@/lib/machines";
import { usageReadouts } from "@/lib/readout";

export const USAGES = [
  { key: "load", label: "Load" },
  { key: "cpu", label: "CPU" },
  { key: "memory", label: "Memory" },
  { key: "disk", label: "Disk" },
  { key: "network", label: "Network" },
] as const satisfies readonly { key: VitalKey; label: string }[];

/** What the Usage chart says when the hub has samples of the machine but none of its usage. */
export const NO_USAGE = "The machine reported no usage in the last 24 hours.";

/** One half hour of a usage chart: the mean of its samples and the highest of them. */
export interface UsageBucket {
  readonly average: number;
  readonly peak: number;
}

const PERCENT = 100;
const MS = 1000;
const THOUSAND = 1000;
const RATE_STEPS = [1, THOUSAND, THOUSAND ** 2];

const isReading = (value: number | null): value is number =>
  value !== null && Number.isFinite(value);

const known = (values: Series) => values.filter(isReading);

const meanOf = (values: readonly number[]) =>
  values.reduce((sum, value) => sum + value, 0) / values.length;

/** A machine's samples of one reading, or none when the hub has no usage of it. */
export const usageOf = (
  history: Snapshot["history"],
  name: string,
  key: VitalKey
) => history.vitals[name]?.[key] ?? [];

/**
 * The samples of one reading in `count` buckets that together cover a day, as the latency chart
 * buckets its own: each bucket's mean and peak, or null for a bucket with no sample.
 */
export const usageBuckets = (
  samples: Series,
  sampleSeconds: number,
  count: number = BAR_COUNT
) =>
  bucketRanges(samples.length, sampleSeconds, count).map(([start, end]) => {
    const values = known(samples.slice(start, end));

    return values.length === 0
      ? null
      : ({
          average: meanOf(values),
          peak: Math.max(...values),
        } satisfies UsageBucket);
  });

const perOf = (peak: number) =>
  RATE_STEPS.findLast((step) => peak >= step) ?? 1;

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
) => {
  const values = known(samples);
  const latest = values.at(-1);

  if (latest === undefined) {
    return null;
  }

  const peak = Math.max(...values);
  const at = samples.lastIndexOf(peak);

  const bucket = bucketRanges(samples.length, sampleSeconds, count).findIndex(
    ([start, end]) => at >= start && at < end
  );

  const per = key === "network" ? perOf(peak) : 1;

  return {
    average: Math.round(meanOf(values)),
    level: key === "network" ? "ok" : levelOf(key, latest),
    max:
      key === "network"
        ? Math.max(1, niceMax(peak / per))
        : Math.max(PERCENT, niceMax(peak)),
    peakAt:
      Date.parse(generatedAt) - (samples.length - 1 - at) * sampleSeconds * MS,
    peakBucket: bucket === -1 ? null : bucket,
    peak,
    per,
  };
};

/**
 * Everything a machine's page draws of each reading over the day: its buckets, what each bucket's
 * popover says, and the day's summary, null when there is no sample.
 */
export const machineUsage = (
  snapshot: Pick<Snapshot, "generatedAt" | "history">,
  name: string
) => {
  const dayOf = (key: VitalKey) => {
    const samples = usageOf(snapshot.history, name, key);
    const buckets = usageBuckets(samples, snapshot.history.sampleSeconds);

    return {
      buckets,
      readouts: usageReadouts(snapshot, buckets, key),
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

const DAY_SECONDS = 86_400;
const MIN_HOURS = 12;
const HOUR_SECONDS = 3600;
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
