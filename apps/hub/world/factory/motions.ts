import type { Vec3 } from "@/world/engine/types";
import type { Motion } from "@/world/town/kit";

const PACE = 0.55;
const STILL: Vec3 = [0, 0, 0];

/** Goes on by one `step` over and over, so what is on a belt seems to go all the way. */
export const goesOn = (step: Vec3) =>
  (({ idle }) => {
    const part = (idle * PACE) % 1;

    return {
      off: [step[0] * part, step[1] * part, step[2] * part],
      turn: STILL,
    };
  }) satisfies Motion;

/** Turns round and round, so many times a second, round the axis that `way` has. */
export const spins = (way: Vec3, pace: number) =>
  (({ idle }) => {
    const turn = idle * pace * Math.PI * 2;

    return { turn: [way[0] * turn, way[1] * turn, way[2] * turn] };
  }) satisfies Motion;

/** Goes down by `deep` and up again, and rests a while above. */
export const strikes = (deep: number, every: number) =>
  (({ idle }) => {
    const part = (idle % every) / every;
    const down = part < 0.3 ? Math.sin((part / 0.3) * Math.PI) : 0;

    return { off: [0, -down * deep, 0], turn: STILL };
  }) satisfies Motion;

/** The stamp in the arch, which comes down on whatever was brought. */
export const stamps = (deep: number) =>
  (({ kick }) => ({
    off: [0, -Math.min(1, Math.max(0, kick)) * deep, 0],
    turn: STILL,
  })) satisfies Motion;

/** Goes in and out as slowly as whoever sleeps. */
export const breathes = (({ idle }) => ({
  size: [1, 1 + 0.025 * Math.sin(idle * 1.7), 1],
  turn: STILL,
})) satisfies Motion;
