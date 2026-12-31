import { smooth } from "@/world/engine/motion";
import type { Motion } from "@/world/town/kit";

const RIDES = 26;

/** How far up the lift is, from 0 below to 1 above. It stands above while nothing moves, and takes its time. */
export const liftAt = (idle: number) => {
  const at = idle % RIDES;

  return 1 - smooth(9, 12.5, at) + smooth(21, 24.5, at);
};

/** The lift, which goes down by `drop` and up again. */
export const rides = (drop: number) =>
  (({ idle }) => ({
    off: [0, (liftAt(idle) - 1) * drop, 0],
    turn: [0, 0, 0],
  })) satisfies Motion;

/** The hand on the front of the tower, which says how far up the lift is. */
export const points: Motion = ({ idle }) => ({
  turn: [0, 0, 1.15 - liftAt(idle) * 2.3],
});
