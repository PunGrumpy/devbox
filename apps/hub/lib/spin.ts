/** How long one turn of Tailwind's `animate-spin` takes. */
export const SPIN_MS = 1000;

/**
 * How much longer a spinner that has spun for `elapsed` ms keeps going, so it stops at the end of
 * a whole turn: never part-way round, and never before one turn, however soon the answer came.
 */
export const spinLeft = (elapsed: number) =>
  SPIN_MS * Math.max(1, Math.ceil(elapsed / SPIN_MS)) - elapsed;
