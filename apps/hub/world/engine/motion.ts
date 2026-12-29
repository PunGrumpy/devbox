import type { Vec2 } from "@/world/engine/types";

const TURN = Math.PI * 2;

export const clamp = (value: number, least: number, most: number) =>
  Math.min(most, Math.max(least, value));

/** Goes from 0 to 1 while `value` goes from `from` to `to`, and takes a moment to start and to stop. */
export const smooth = (from: number, to: number, value: number) => {
  const part = clamp((value - from) / (to - from), 0, 1);

  return part * part * (3 - 2 * part);
};

export const mixed = (from: number, to: number, part: number) =>
  from + (to - from) * part;

/** The yaw at `part` of the shorter way round from one yaw to another. */
export const turned = (from: number, to: number, part: number) => {
  const off = ((((to - from) % TURN) + TURN * 1.5) % TURN) - TURN / 2;

  return from + off * part;
};

/** A number from 0 to 1 that is always the same for `text`. */
export const seedOf = (text: string) => {
  let seed = 7;

  for (const letter of text) {
    seed = (seed * 131 + (letter.codePointAt(0) ?? 0)) % 1_000_003;
  }

  return ((seed * 7919) % 1_000_003) / 1_000_003;
};

/** A way over the ground, with how far along it each point is. */
export interface Track {
  readonly far: readonly number[];
  readonly long: number;
  readonly points: readonly Vec2[];
}

export const trackOf = (points: readonly Vec2[]) => {
  const far: number[] = [];
  let long = 0;

  for (const [index, [x, z]] of points.entries()) {
    const [fromX, fromZ] = points[index - 1] ?? [x, z];

    long += Math.hypot(x - fromX, z - fromZ);
    far.push(long);
  }

  return { far, long, points } satisfies Track;
};

const pointAt = ({ far, long, points }: Track, at: number) => {
  const gone = clamp(at, 0, long);

  const next = Math.max(
    1,
    far.findIndex((each) => each >= gone)
  );

  const from = points[next - 1] ?? [0, 0];
  const to = points[next] ?? from;
  const start = far[next - 1] ?? 0;
  const span = (far[next] ?? start) - start;
  const part = span === 0 ? 1 : (gone - start) / span;

  return [
    mixed(from[0], to[0], part),
    mixed(from[1], to[1], part),
  ] satisfies Vec2;
};

const REACH = 0.28;

/** Where somebody is who has gone `at` along `track`, and which way it looks. It cuts each corner a little. */
export const stepOn = (track: Track, at: number) => {
  const reach = clamp(Math.min(at, track.long - at), 0, REACH);
  const [backX, backZ] = pointAt(track, at - reach);
  const [aheadX, aheadZ] = pointAt(track, at + reach);
  const isTurned = Math.hypot(aheadX - backX, aheadZ - backZ) > 0.02;

  return {
    x: (backX + aheadX) / 2,
    yaw: isTurned ? Math.atan2(aheadX - backX, aheadZ - backZ) : null,
    z: (backZ + aheadZ) / 2,
  };
};

const START = 0.35;

/** How far along a way of `long` somebody is after `spent` of the `lasts` seconds it takes. */
export const goneAfter = (long: number, spent: number, lasts: number) => {
  const part = clamp(spent / lasts, 0, 1);
  const soft = Math.min(0.25, START / lasts);
  const rise = (time: number) => (time * time) / (2 * soft);
  let gone = part - soft / 2;

  if (part < soft) {
    gone = rise(part);
  } else if (part > 1 - soft) {
    gone = 1 - soft - rise(1 - part);
  }

  return Math.min(long, (gone / (1 - soft)) * long);
};
