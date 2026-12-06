import { bucketRanges, bucketSize } from "@/lib/buckets";
import { latencyBands } from "@/lib/latency";
import {
  BAR_COUNT,
  fleetBuckets,
  latencyGap,
  LEVEL_WORD,
  levelRule,
  SAMPLE,
  STATE_LABEL,
  STATES,
  usageText,
} from "@/lib/machines";
import type {
  MachineState,
  networkOf,
  Snapshot,
  VitalKey,
  Vitals,
  vitalsMeters,
} from "@/lib/machines";
import type { UsageBucket, usageSummary } from "@/lib/usage";

/** What a popover says about one bar of a chart or one reading: a heading and the lines under it. */
export interface Readout {
  readonly head: string;
  readonly lines: readonly string[];
}

/** A readout as one phrase, as a screen reader says it. */
export const readoutText = ({ head, lines }: Readout) =>
  [head, ...lines].join(", ");

type Sampled = Pick<Snapshot, "generatedAt" | "history">;

type Fleet = Pick<Snapshot, "generatedAt" | "history" | "machines">;

const TIME_DIGITS = 2;
const MS = 1000;
const MINUTE_SECONDS = 60;
const PERCENT = 100;
const NO_SAMPLE = ["No sample"] as const;

const twoDigits = (value: number) => String(value).padStart(TIME_DIGITS, "0");

/** A time of day on the person's own clock, such as `14:32`. */
export const clockTime = (ms: number) => {
  const at = new Date(ms);

  return `${twoDigits(at.getHours())}:${twoDigits(at.getMinutes())}`;
};

const spansOf = ({ generatedAt, history: { sampleSeconds } }: Sampled) => {
  const per = bucketSize(sampleSeconds, BAR_COUNT) * sampleSeconds * MS;
  const newest = Date.parse(generatedAt);

  return Array.from({ length: BAR_COUNT }, (_, bar) => {
    const to = newest - (BAR_COUNT - 1 - bar) * per;

    return { from: clockTime(to - per), to: clockTime(to) };
  });
};

/** What each of the day's half hours is called in its popover, such as `14:00 to 14:30`. */
export const dayHeads = (snapshot: Sampled) =>
  spansOf(snapshot).map(({ from, to }) => `${from} to ${to}`);

const DATE = new Intl.DateTimeFormat("en", { day: "numeric", month: "short" });

/** A day and a time of day on the person's own clock, such as `Dec 3 14:00`. */
export const dayTime = (ms: number) => `${DATE.format(ms)} ${clockTime(ms)}`;

const HOUR_MS = 3_600_000;

const sameDay = (one: number, other: number) =>
  new Date(one).toDateString() === new Date(other).toDateString();

/**
 * What each of `count` buckets of `per` hours is called, the newest ending with the hour that
 * began at `hourAt`, or at `now` while that hour runs: `Dec 3 14:00 to 16:00`, or with both days
 * when a bucket runs past midnight.
 */
export const hourHeads = (
  hourAt: number,
  count: number,
  per: number,
  now: number
) =>
  Array.from({ length: count }, (_, bar) => {
    const end = hourAt + HOUR_MS - (count - 1 - bar) * per * HOUR_MS;
    const from = end - per * HOUR_MS;
    const to = Math.max(from, Math.min(end, now));

    return `${dayTime(from)} to ${sameDay(from, to) ? clockTime(to) : dayTime(to)}`;
  });

const plural = (count: number, word: string) =>
  `${count} ${word}${count === 1 ? "" : "s"}`;

const countOf = (samples: string, state: MachineState) =>
  samples.split(SAMPLE[state]).length - 1;

const minutesOf = (counts: readonly number[], sampleSeconds: number) => {
  const toMinutes = (samples: number) =>
    Math.round((samples * sampleSeconds) / MINUTE_SECONDS);

  let before = 0;

  return counts.map((count) => {
    const start = toMinutes(before);
    before += count;

    return toMinutes(before) - start;
  });
};

const forHowLong = (minutes: number) =>
  minutes === 0 ? "under 1 min" : `${minutes} min`;

/**
 * For each bar of a machine's state strip, the half hour it covers, the share of its samples that
 * were up, and how long the machine spent in each state. A half hour with no sample says so.
 */
export const stateReadouts = (snapshot: Sampled, name: string) => {
  const { sampleSeconds, states } = snapshot.history;
  const line = states[name] ?? "";
  const per = bucketSize(sampleSeconds, BAR_COUNT);
  const heads = dayHeads(snapshot);

  return bucketRanges(line.length, sampleSeconds, BAR_COUNT).map(
    ([start, end], bar) => {
      const head = heads[bar] ?? "";
      const samples = line.slice(start, end);

      const counts = STATES.map(
        (state) => [state, countOf(samples, state)] as const
      );

      const known = counts.reduce((sum, [, count]) => sum + count, 0);

      if (known === 0) {
        return { head, lines: NO_SAMPLE } satisfies Readout;
      }

      const up = known - countOf(samples, "offline");

      const spans = [
        ...counts.map(([state, count]) => [STATE_LABEL[state], count] as const),
        ["No sample", Math.max(0, per - known)] as const,
      ];

      const minutes = minutesOf(
        spans.map(([, count]) => count),
        sampleSeconds
      );

      return {
        head,
        lines: [
          `Up ${Math.round((up / known) * PERCENT)}%`,
          ...spans.flatMap(([what, count], index) =>
            count === 0 ? [] : [`${what} ${forHowLong(minutes[index] ?? 0)}`]
          ),
        ],
      } satisfies Readout;
    }
  );
};

/**
 * For each bar of the fleet's Machines online chart, how many of the fleet's machines were online
 * throughout the half hour, counted against the whole fleet as the chart's axis is, how many were
 * offline at some point in it, and how many the hub has no sample of.
 */
export const onlineReadouts = (fleet: Fleet) => {
  const heads = dayHeads(fleet);
  const total = fleet.machines.length;

  return fleetBuckets(fleet).map(({ known, up }, bar) => {
    const head = heads[bar] ?? "";

    if (known === 0) {
      return { head, lines: NO_SAMPLE } satisfies Readout;
    }

    return {
      head,
      lines: [
        `${up} of ${plural(total, "machine")} online throughout`,
        ...(known > up ? [`${known - up} offline at some point`] : []),
        ...(total > known ? [`No sample from ${total - known}`] : []),
      ],
    } satisfies Readout;
  });
};

const ms = (value: number) => `${Math.round(value)} ms`;

/**
 * For each bar of a latency chart over the named machines, the half hour it covers and the p50,
 * p95 and p99 of their latency to the hub in it. A half hour with no time says why, as
 * `latencyGap` does.
 */
export const latencyReadouts = (
  snapshot: Sampled,
  names: readonly string[]
) => {
  const { latency, sampleSeconds } = snapshot.history;

  const bands = latencyBands(
    names.map((name) => latency[name] ?? []),
    sampleSeconds
  );

  return dayHeads(snapshot).map((head, bar) => {
    const p50 = bands.p50[bar] ?? null;

    if (p50 === null) {
      return {
        head,
        lines: [latencyGap(snapshot.history, names, bar)],
      } satisfies Readout;
    }

    return {
      head,
      lines: [
        `p50 ${ms(p50)}`,
        `p95 ${ms(bands.p95[bar] ?? p50)}`,
        `p99 ${ms(bands.p99[bar] ?? p50)}`,
      ],
    } satisfies Readout;
  });
};

type Meter = ReturnType<typeof vitalsMeters>[number];

const MEANING = {
  cpu: () => "Time not idle across all cores",
  disk: (value: string) => `${value} used`,
  load: (_: string, vitals: Vitals) =>
    `One-minute load average, ${vitals.load.toFixed(2)} per core`,
  memory: (value: string) => `${value} used`,
} satisfies Record<Meter["key"], (value: string, vitals: Vitals) => string>;

/**
 * What one reading means beyond its percent: memory and disk in gigabytes, load for each core, CPU
 * across all cores, and the levels at which the page marks it.
 */
export const vitalReadout = (
  { key, label, level, percent, value }: Meter,
  vitals: Vitals
) => {
  const word = LEVEL_WORD[level];

  return {
    head: [label, percent, ...(word === null ? [] : [word])].join(", "),
    lines: [MEANING[key](value, vitals), levelRule(key)],
  } satisfies Readout;
};

/** What a machine's network rate is made of: each way apart. It has no level. */
export const networkReadout = ({
  label,
  received,
  sent,
  value,
}: NonNullable<ReturnType<typeof networkOf>>) =>
  ({
    head: `${label}, ${value}`,
    lines: [`Received ${received}`, `Sent ${sent}`],
  }) satisfies Readout;

/** For each bar of a usage chart, the time it covers, named in `heads`, and the mean and peak in it. */
export const usageReadouts = (
  heads: readonly string[],
  buckets: readonly (UsageBucket | null)[],
  key: VitalKey
) =>
  heads.map((head, bar) => {
    const bucket = buckets[bar] ?? null;

    return {
      head,
      lines:
        bucket === null
          ? NO_SAMPLE
          : [
              `Average ${usageText(key, bucket.average)}`,
              `Peak ${usageText(key, bucket.peak)}`,
            ],
    } satisfies Readout;
  });

/**
 * The label beside a usage chart's guide: the span's peak and when it fell, told by `when`, while
 * nothing is hovered, else the hovered bucket's mean and peak.
 */
export const usageMark = (
  key: VitalKey,
  summary: NonNullable<ReturnType<typeof usageSummary>>,
  buckets: readonly (UsageBucket | null)[],
  shown: number | null,
  when: (ms: number) => string = clockTime
) => {
  if (shown === null) {
    return `Peak ${usageText(key, summary.peak)}, ${when(summary.peakAt)}`;
  }

  const bucket = buckets[shown] ?? null;

  return bucket === null
    ? NO_SAMPLE[0]
    : `Average ${usageText(key, bucket.average)}, peak ${usageText(key, bucket.peak)}`;
};
