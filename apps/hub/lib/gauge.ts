import { levelOf } from "@/lib/machines";
import type { Level } from "@/lib/machines";

/** How many segments a gauge has, as ServerOS's CPU bar draws it. */
export const SEGMENTS = 20;

/** How many of the last lit segments are drawn at full strength; the ones before them are dimmer. */
export const TRAIL = 3;

const PERCENT = 100;
const TENTH = 10;

/** A share as a gauge draws it: how many of its segments are lit, and the level that colours them. */
export interface Gauge {
  readonly level: Level;
  readonly lit: number;
  /** What a screen reader hears, such as `9% of one core`. */
  readonly said: string;
  /** The figure beside the segments, such as `9%`. */
  readonly text: string;
}

/** How many of `segments` a percent lights, rounded, none at 0 and all from 100. */
export const litOf = (percent: number, segments = SEGMENTS) =>
  Math.min(
    segments,
    Math.max(0, Math.round((Math.max(0, percent) / PERCENT) * segments))
  );

/** A percent of one core as the page writes it: `0.4%` under ten, whole from there, `240%` past one core. */
export const cpuText = (cpu: number) =>
  `${cpu < TENTH ? (Math.round(Math.max(0, cpu) * TENTH) / TENTH).toFixed(1) : Math.round(cpu)}%`;

/**
 * A process or service's CPU, the percent of one core it used, as a gauge: the segments fill at
 * one whole core, and past it they stay full while the figure says how many cores' worth, such
 * as `240%`. Its level is the page's rule for CPU applied to its share of the whole machine where
 * `cores` says how many it has, so 240% of one core on eight is 30% and does not warn, and to the
 * percent of one core where the page does not know.
 */
export const cpuGauge = (cpu: number, cores: number | null) => {
  const known = cores !== null && cores > 0;
  const machine = known ? cpu / cores : cpu;

  return {
    level: levelOf("cpu", machine),
    lit: litOf(cpu),
    said: known
      ? `${cpuText(cpu)} of one core, ${cpuText(machine)} of all ${cores}`
      : `${cpuText(cpu)} of one core`,
    text: cpuText(cpu),
  } satisfies Gauge;
};

/** The two sizes of ring ServerOS draws: 18 px beside a row's words, 124 px with its figure inside. */
export const RING_SIZES = {
  large: { size: 124, stroke: 10 },
  small: { size: 18, stroke: 3 },
} as const;

export type RingSize = keyof typeof RING_SIZES;

/** A share as a ring draws it, in the units of a square box as wide as its size. */
export interface Ring {
  /** The length of the value's arc along the circle, 0 for none. */
  readonly arc: number;
  readonly center: number;
  /** The whole circle's length, the period of the arc's dash. */
  readonly circumference: number;
  readonly radius: number;
  readonly stroke: number;
}

/**
 * The circle a ring draws a share on and how much of it the share covers: the stroke sits inside
 * the box, and the share is clamped to 0 to 100. The ring takes its colour from the reading's
 * level, `levelOf`, so it warns where that reading warns everywhere else on the page.
 */
export const ringOf = (percent: number, size: RingSize) => {
  const { size: box, stroke } = RING_SIZES[size];
  const radius = (box - stroke) / 2;
  const circumference = 2 * Math.PI * radius;
  const share = Math.min(PERCENT, Math.max(0, percent)) / PERCENT;

  return {
    arc: circumference * share,
    center: box / 2,
    circumference,
    radius,
    stroke,
  } satisfies Ring;
};
