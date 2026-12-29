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

/** What hangs from two ropes in a light wind. */
export const swings = (by: number) =>
  (({ idle }) => ({
    turn: [Math.sin(idle * 0.9) * by, 0, Math.sin(idle * 0.63 + 1) * by * 0.6],
  })) satisfies Motion;

/** One `car` of a train that goes by over `long`, and is no more at either end. */
export const passes = (car: number, long: number) =>
  (({ idle }) => {
    const at = ((idle * 0.9) % (long * 2.6)) - car * 0.66;

    const here = smooth(0, 0.5, at) * (1 - smooth(long - 0.5, long, at));

    return {
      off: [clamp(at, 0, long), 0, 0],
      size: [Math.max(1e-3, here), Math.max(1e-3, here), 1],
      turn: [0, 0, 0],
    };
  }) satisfies Motion;

/** What stands in the wind. */
export const waves: Motion = ({ idle }) => ({
  turn: [Math.sin(idle * 1.1) * 0.01, 0, Math.sin(idle * 0.8) * 0.012],
});

/** The hand over the door of the lift, which says how far up that is. */
export const points: Motion = ({ idle }) => ({
  turn: [0, 0, 1.15 - liftAt(idle) * 2.3],
});

/** A wheel that the ropes of the lift go over. */
export const winds: Motion = ({ idle }) => ({
  turn: [0, 0, liftAt(idle) * 13],
});

/** What floats, and turns a little as it does. */
export const floats = (turn: number, seed: number) =>
  (({ idle }) => ({
    off: [
      Math.sin(idle * 0.5 + seed) * 0.05,
      Math.sin(idle * 1.3 + seed) * 0.015,
      Math.cos(idle * 0.4 + seed) * 0.05,
    ],
    turn: [
      Math.sin(idle * 1.1 + seed) * 0.05,
      turn + Math.sin(idle * 0.23 + seed) * 0.5,
      Math.cos(idle * 0.9 + seed) * 0.05,
    ],
  })) satisfies Motion;

/** A sock of cloth that shows the wind. */
export const blows: Motion = ({ idle }) => ({
  turn: [
    0,
    -0.5 + Math.sin(idle * 0.37) * 0.35,
    Math.sin(idle * 2.1) * 0.05 - 0.12,
  ],
});
