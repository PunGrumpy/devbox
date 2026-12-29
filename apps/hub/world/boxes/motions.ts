import { clamp } from "@/world/engine/motion";
import type { Motion } from "@/world/town/kit";

const UP = -0.62;

/** Somebody at rest, whose side goes up and down. */
export const breathes = (turn: number) =>
  (({ idle }) => ({
    size: [1, 1 + Math.sin(idle * 1.5) * 0.03, 1],
    turn: [0, turn, 0],
  })) satisfies Motion;

/** The arm of the stamp: up, and down on what somebody brought. */
export const stamps: Motion = ({ kick }) => ({
  turn: [UP * (1 - clamp(Math.abs(kick) * 1.4, 0, 1)), 0, 0],
});

/** A head that looks one way for a while and then the other. */
export const looks = (turn: number) =>
  (({ idle }) => {
    const way = Math.tanh(Math.sin(idle * 0.42) * 5);

    return { turn: [0, turn + way * 0.55, Math.sin(idle * 0.9) * 0.04] };
  }) satisfies Motion;

/** A tail that has its own ideas. */
export const sways = (turn: number) =>
  (({ idle }) => ({
    turn: [0, turn, Math.sin(idle * 1.3) * 0.28],
  })) satisfies Motion;

/** What rocks on a floor as if it were water. */
export const bobs = (turn: number) =>
  (({ idle }) => ({
    turn: [
      Math.sin(idle * 1.1) * 0.05,
      turn + Math.sin(idle * 0.3) * 0.2,
      Math.sin(idle * 1.6) * 0.09,
    ],
  })) satisfies Motion;
