import { PLACES } from "@/world/engine/few";
import type { Folk, Room } from "@/world/engine/types";

/** How far apart people stand at a bench, on the mat and in front, and how deep each row is. */
export const SEAT = 1.36;
export const REST = 1.1;
export const BENCH_ROW = 2;
const FRONT_ROW = 1.6;

/** How far all keeps from the sides of a lot, which leaves an aisle on each. */
export const EDGE = 0.5;

const MAT_EDGE = 0.2;
const SILL = 0.3;

/** A lot that nobody works on: shut up for the night, or bare. */
export const SMALL_LOT = { d: 2.35, w: 2.85 };

/**
 * A lot that somebody can work on: the bench at the back, and before it the mat on the left and who needs
 * you on the right. It has a place for all that are ever drawn on one machine, so it is the same for
 * each, and stays as it is whoever comes and goes.
 */
export const OPEN_LOT = {
  /** How deep it is before what stands behind the bench. */
  d: BENCH_ROW + FRONT_ROW + SILL,
  w: PLACES.front * SEAT + PLACES.rest * REST + MAT_EDGE + EDGE * 2,
};

/** A lot that is open and that nobody is on: one place at the bench, and little floor before it. */
export const IDLE_LOT = { d: 2.1, w: 4.2 };

/** What stands on the lot of a machine. An agent on it is proof enough that it is open. */
export const standingOf = ({ kind }: Room, folks: readonly Folk[]) =>
  folks.length > 0 ? "open" : kind;

/** Where those in front stand, from behind the bench on. */
export const FRONT_AT = BENCH_ROW + 0.76;
