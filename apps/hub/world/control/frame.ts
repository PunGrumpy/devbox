import type { Vec2 } from "@/world/engine/types";

/**
 * The room is round and turned to whoever looks at it. All of it is laid out as it is seen: `u` goes to
 * the right, `v` comes to the viewer, and both start in the middle of the floor.
 */
export const TURN = 0.44;

const COS = Math.cos(TURN);
const SIN = Math.sin(TURN);

/** The middle of the floor, on the ground of the engine. */
export const MIDDLE = { x: 10.1, z: 7.9 };

/** The point of the ground at `u` and `v`. */
export const groundAt = (u: number, v: number) =>
  [MIDDLE.x + COS * u - SIN * v, MIDDLE.z + SIN * u + COS * v] satisfies Vec2;

/** Where a point of the ground is in the room. */
export const inRoom = (x: number, z: number) => {
  const [dx, dz] = [x - MIDDLE.x, z - MIDDLE.z];

  return [COS * dx + SIN * dz, COS * dz - SIN * dx] satisfies Vec2;
};

/** The yaw of somebody who looks `turn` past the viewer. */
export const yawOf = (turn: number) => turn - TURN;

/** So far from a point, at an angle that starts up on the page and goes round with the clock. */
export const roundAt = ([u, v]: Vec2, far: number, angle: number) =>
  [u + Math.sin(angle) * far, v - Math.cos(angle) * far] satisfies Vec2;

export const deg = (degrees: number) => (degrees * Math.PI) / 180;
