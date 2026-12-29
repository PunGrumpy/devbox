import { usedText } from "@/lib/disk-size";
import { meter, shareOf, sizeOf } from "@/lib/machines";
import type { Vitals } from "@/lib/machines";

const PERCENT = 100;

/** The readings a machine reports as a percent. A spoke too old to report CPU leaves it out. */
export const vitalsMeters = (vitals: Vitals) => [
  meter("load", vitals.load),
  ...(vitals.cpu === null ? [] : [meter("cpu", vitals.cpu / PERCENT)]),
  meter("memory", shareOf(vitals.memory), sizeOf(vitals.memory)),
  meter("disk", shareOf(vitals.disk), usedText(vitals.disk)),
];
