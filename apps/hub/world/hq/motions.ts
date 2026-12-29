import { clamp, smooth } from "@/world/engine/motion";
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

/** The arm of the reading glass, which goes down on what somebody brought. */
export const reads: Motion = ({ idle, kick }) => ({
  turn: [
    -0.34 * (1 - clamp(Math.abs(kick) * 1.4, 0, 1)),
    Math.sin(idle * 0.5) * 0.12,
    0,
  ],
});

/** Somebody at rest, whose side goes up and down. */
export const breathes = (turn: number) =>
  (({ idle }) => ({
    size: [1, 1 + Math.sin(idle * 1.5) * 0.035, 1],
    turn: [0, turn, 0],
  })) satisfies Motion;

/** A tail that has its own ideas. */
export const sways = (turn: number) =>
  (({ idle }) => ({
    turn: [0, turn, Math.sin(idle * 1.3) * 0.3],
  })) satisfies Motion;

/** A head that looks one way for a while and then the other. */
export const looks = (turn: number) =>
  (({ idle }) => ({
    turn: [
      0,
      turn + Math.tanh(Math.sin(idle * 0.42) * 5) * 0.5,
      Math.sin(idle * 0.9) * 0.04,
    ],
  })) satisfies Motion;

/** The blades of a fan. */
export const spins: Motion = ({ idle }) => ({ turn: [0, 0, idle * 9] });
