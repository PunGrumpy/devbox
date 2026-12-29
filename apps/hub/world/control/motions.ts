import { clamp } from "@/world/engine/motion";
import type { Motion } from "@/world/town/kit";

/** A reel of tape, which goes on for a while and then stops to think. `at` tells reels from one another. */
export const reels = (at: number, yaw: number) =>
  (({ idle }) => {
    const time = idle + at * 7.3;
    const run = time * 1.6 + Math.sin(time * 0.7 + at) * 1.4;

    return { turn: [0, yaw, -run] };
  }) satisfies Motion;

/** The lens over the light table, which goes down on what somebody brought. */
export const reads: Motion = ({ idle, kick }) => ({
  off: [Math.sin(idle * 0.42) * 0.42, 0, Math.sin(idle * 0.66) * 0.06],
  turn: [0.2 * clamp(Math.abs(kick) * 1.4, 0, 1), Math.sin(idle * 0.42) * 0.1, 0],
});

/** The hand of the radar. */
export const sweeps =
  (yaw: number): Motion =>
  ({ idle }) => ({ turn: [0, yaw, -idle * 1.1] });

/** Somebody asleep, whose side goes up and down. */
export const breathes =
  (yaw: number): Motion =>
  ({ idle }) => ({
    size: [1, 1 + Math.sin(idle * 1.5) * 0.045, 1],
    turn: [0, yaw, 0],
  });

/** A light that goes on and off, `every` so many seconds. */
export const blinks =
  (every: number, at: number, yaw = 0): Motion =>
  ({ idle }) => {
    const isOn = ((idle / every + at) % 1) < 0.5;
    const size = isOn ? 1 : 0.55;

    return { size: [size, size, size], turn: [0, yaw, 0] };
  };

/** A dish that follows something only it can see. */
export const follows: Motion = ({ idle }) => ({
  turn: [0, Math.sin(idle * 0.16) * 0.7, 0],
});
