import { bucketSize } from "@/lib/buckets";
import { msText } from "@/lib/count";
import { latencyBands } from "@/lib/latency";
import {
  BAR_COUNT,
  latencyGap,
  LEVEL_WORD,
  levelRule,
  usageText,
} from "@/lib/machines";
import type { Snapshot, VitalKey, Vitals } from "@/lib/machines";
import type { vitalsMeters } from "@/lib/meters";
import type { UsageBucket } from "@/lib/usage";

/** What a popover says about one bar of a chart or one reading: a heading and the lines under it. */
export interface Readout {
  readonly head: string;
  readonly lines: readonly string[];
}

/** A readout as one phrase, as a screen reader says it. */
export const readoutText = ({ head, lines }: Readout) =>
  [head, ...lines].join(", ");

type Sampled = Pick<Snapshot, "generatedAt" | "history">;

const TIME_DIGITS = 2;
const MS = 1000;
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

/** A day on the person's own clock, such as `Dec 3`. */
export const dayOf = (ms: number) => DATE.format(ms);

/** A day and a time of day on the person's own clock, such as `Dec 3 14:00`. */
export const dayTime = (ms: number) => `${dayOf(ms)} ${clockTime(ms)}`;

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
        `p50 ${msText(p50)}`,
        `p95 ${msText(bands.p95[bar] ?? p50)}`,
        `p99 ${msText(bands.p99[bar] ?? p50)}`,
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
 * across all cores, and the levels at which the page marks it. `mount` names the disk, on a machine
 * that has more than one.
 */
export const vitalReadout = (
  { key, label, level, percent, value }: Meter,
  vitals: Vitals,
  mount: string | null = null
) => {
  const word = LEVEL_WORD[level];
  const named = mount === null ? label : `${label} ${mount}`;

  return {
    head: [named, percent, ...(word === null ? [] : [word])].join(", "),
    lines: [MEANING[key](value, vitals), levelRule(key)],
  } satisfies Readout;
};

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
