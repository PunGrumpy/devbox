import { smooth } from "@/world/engine/motion";
import type { Pose } from "@/world/engine/types";
import { CELL, endOf, rowAt, runAt, stileIn } from "@/world/factory/floor";
import type { Site } from "@/world/factory/floor";
import { wayIn } from "@/world/town/way";
import type { Street } from "@/world/town/way";

const BEHIND = 1.26;
const BEFORE = 4.92;
const LAST = 2.3;

/** The stile over the belt: how high its deck is, how far that goes, and where the steps end. */
export const STILE = { deck: 0.56, foot: 1.3, high: 1.02, w: 0.92 } as const;

const lanesOf = (site: Site) => {
  const stile = stileIn(site);

  const gaps = Array.from(
    { length: site.across + 1 },
    (_, at) => site.first + at * CELL.w
  );

  const rows = Array.from({ length: site.rows }, (_, row) => row).flatMap(
    (row) => [
      { passes: row === 0 ? null : gaps, z: rowAt(row) + BEHIND },
      { passes: [stile], z: rowAt(row) + BEFORE },
    ]
  ) satisfies readonly Street[];

  return site.runs === site.rows
    ? rows
    : [...rows, { passes: [stile], z: endOf(site) + LAST }];
};

/**
 * The ways through the hall, and how high they lie. The belt parts the floor, so there is a lane behind
 * those who work at it and one before those who wait, and one gets from one to the other over a stile.
 */
export const lanesIn = (site: Site) => {
  const streets = lanesOf(site);
  const stile = stileIn(site);

  return {
    ground: (x: number, z: number) => {
      if (Math.abs(x - stile) > STILE.w / 2 + 0.1) {
        return 0;
      }

      const off = Math.min(
        ...Array.from({ length: site.runs }, (_, run) =>
          Math.abs(z - runAt(site, run))
        )
      );

      return STILE.high * (1 - smooth(STILE.deck, STILE.foot, off));
    },
    way: (from: Pose, to: Pose) => wayIn({ streets, yards: [] }, from, to),
  };
};
