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
