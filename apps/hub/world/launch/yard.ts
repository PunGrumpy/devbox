import type { Pose, Vec2, Vec3 } from "@/world/engine/types";
import type { Town } from "@/world/town/plan";
import { RUG } from "@/world/town/rug";

/** How deep the ground goes that all of it stands on. */
export const DEEP = -1.7;

/** The tall hall in the back left corner, which work comes out of. */
export const HALL = { d: 3, high: 7.1, w: 4.4, x: 0.3, z: 0.25 } as const;

/** The rack before the door of the hall, by its middle, with how many cases are side by side on it. */
export const RACK = {
  columns: 4,
  d: 0.8,
  step: 0.78,
  tier: 0.72,
  tiers: 2,
  w: 3.3,
  x: 2.15,
  z: 4.15,
} as const;

/** The room one machine has: `w` where it is on, and `shut` where it is off. */
export const LOT = { d: 6, shut: 3.5, w: 5.4 } as const;

/** Where the first row of bays begins, how far a row of bays or of the clean room alone is from the one behind it, and the ground at both sides. */
export const ROWS = {
  back: 0.25,
  front: 0.1,
  pitch: 8.8,
  room: { first: 7.1, next: 6.4 },
  side: 0.15,
} as const;

/** The road from the hall to the pad: the middle of it, and how wide it is. */
export const ROAD = { wide: 1.5, z: 7.2 } as const;

/** How much room the road takes at the right, on its way down to the pad. */
export const LANE = 1.95;

/** The clean room, by how deep and high it is and how far its back is from that of its row. */
export const ROOM = { d: 3.9, high: 2.5, off: 1.1, w: 4.5 } as const;

/** The bench in the clean room: how high it is, and the room that a case takes on it. */
export const BENCH = { columns: 5, high: 0.86, step: 0.78 } as const;

/** The sand, by how high it lies and the room that two who rest there take. */
export const SAND = { d: 1.6, first: 0.55, pair: 1.95, y: -0.32 } as const;

export const SEA = -0.72;

/** The launch pad: how far its middle is from the right and from the front of the ground, and its size. */
export const PAD = { front: 1.15, half: 2.35, side: 0.9, y: 0.12 } as const;

/** Where the tower and the rocket stand, from the middle of the pad. */
export const TOWER = { half: 0.55, high: 11.6, x: -1.2, z: -0.75 } as const;
export const ROCKET = [0.85, 0.65] as const satisfies Vec2;

/** Where the lift of the tower waits for a case, from the middle of the pad. */
export const LIFT = [-0.25, -0.85] as const satisfies Vec2;

/** Where the ground ends at the back on the right, with the great dish on it. */
export const POINT = { d: 4.6, w: 2.7 } as const;

/** How large the ground is, and where its landmarks stand on it. */
export interface Site {
  /** The sand, by its left end, how wide it is and how far to the front it goes. */
  readonly beach: {
    readonly d: number;
    readonly w: number;
    readonly x: number;
  };
  readonly main: { readonly d: number; readonly w: number };
  readonly pad: { readonly x: number; readonly z: number };
  /** The clean room, by its back left corner. */
  readonly room: { readonly w: number; readonly x: number; readonly z: number };
}

/** The bay of one machine, by the middle of its back. */
export interface Bay {
  /** Whether the machine is off, or nobody has come yet. */
  readonly kind: "free" | "off" | "open";
  readonly name: string;
  readonly x: number;
  readonly z: number;
}

/** The launch site, as a town of bays. */
export interface Yard extends Town {
  readonly bays: readonly Bay[];
  readonly site: Site;
}

/** How high the scaffold is that people work from. */
export const SCAFFOLD = 0.24;

/** Where what a bay builds stands, by the middle of the back of the bay. */
export const CRADLE = 2.55;

/** Where those are who work: two on the scaffold behind what they build, and one at each end of it. */
export const WORK = [
  { x: -0.82, y: SCAFFOLD, yaw: 0.12, z: 1.36 },
  { x: 0.82, y: SCAFFOLD, yaw: -0.12, z: 1.36 },
  { x: -1.98, y: RUG, yaw: 0.62, z: 2.5 },
  { x: 1.98, y: RUG, yaw: -0.9, z: 2.55 },
] as const satisfies readonly Pose[];

/** Where those stand who wait, and in the last place whoever failed. */
export const FRONT = [
  { x: 0.3, y: RUG, yaw: 0, z: 5.2 },
  { x: 1.95, y: RUG, yaw: 0, z: 5 },
  { x: -1.45, y: RUG, yaw: 0, z: 4.95 },
] as const satisfies readonly Pose[];

/** The middle of the bench in the clean room. */
export const benchIn = ({ room: { w, x, z } }: Site) =>
  [x + w / 2, BENCH.high, z + ROOM.d / 2] satisfies Vec3;

/** Where the pet is, on the sand by the sea. */
export const petIn = ({ beach, main }: Site) =>
  [beach.x + beach.w - 0.8, main.d + 1.1] satisfies Vec2;

const PET_ROOM = 1.3;

/** Where the two of a machine rest, by which pair they are. */
export const restsFor = ({ beach, main }: Site, pair: number) => {
  const wide = beach.w - PET_ROOM;
  const across = Math.max(1, Math.floor(wide / SAND.pair));
  const row = Math.floor(pair / across);
  const step = wide / across;
  const x = beach.x + ((pair % across) + 0.5) * step;

  const on = (side: number) =>
    ({
      x: x + side * 0.54,
      y: SAND.y,
      yaw: side * -0.14,
      z: main.d + SAND.first + 0.35 + row * SAND.d,
    }) satisfies Pose;

  return [on(-1), on(1)] as const;
};

/** How wide the sand is for so many pairs who rest there, and how far to the front it goes. */
export const beachFor = (pairs: number, most: number) => {
  const across = Math.max(1, Math.floor((most - PET_ROOM) / SAND.pair));
  const rows = Math.max(1, Math.ceil(pairs / across));

  return { d: SAND.first + rows * SAND.d, w: most };
};
