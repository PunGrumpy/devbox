import { PLACES } from "@/world/engine/few";
import type { Pose, Vec2, Vec3 } from "@/world/engine/types";
import type { Town } from "@/world/town/plan";
import { RUG } from "@/world/town/rug";

/** How deep the head of the tower goes under its floor. */
export const DEEP = -1.75;

/** The wall at the back, with the windows in it, and what stands on it. */
export const WALL = { d: 0.5, high: 3.1 } as const;

/** The corner of a machine with somebody in it: every such machine has the same room. */
export const SUITE = { d: 5.6, w: 5.4 } as const;

/** The corner of a machine that nobody is at. */
export const NOOK = { d: 2.35, w: 3 } as const;

/** Where the corners at the wall begin, what is left before those at the front, and how deep a floor is at the least. */
export const HALL = { back: 0.55, front: 1, least: 2.6 } as const;

/** The goods lift in the back left corner, with the belt that work comes out on. */
export const LIFT = {
  belt: 2.7,
  d: 2.3,
  door: 2.75,
  high: 4.5,
  middle: 1.35,
  w: 3.5,
  x: 0.2,
} as const;

/** The glass room in the back right corner, which grows to the left with what lies on its table. */
export const ROOM = { d: 3.6, high: 2.3, side: 0.2, w: 5, z: 0.6 } as const;

/** The table in the glass room: how high it is, and the room that a piece of work takes. */
export const TABLE = { columns: 5, high: 0.84, step: 0.74 } as const;

/** The broad steps at the front, where people rest. */
export const STEPS = { beside: 2.6, d: 0.95, drop: 0.36, pair: 2.95 } as const;

/** The landing pad, and how far its middle is from the right side and from the front of the floor. */
export const PAD = { front: 1.9, r: 2.5, side: 2.45 } as const;

/** What people have at work anyhow, along the wall, by its middle. */
export interface Thing {
  readonly id: "coffee" | "copies";
  readonly x: number;
  readonly z: number;
}

/** How large the floor is, and where its landmarks stand on it. */
export interface Site {
  /** How far to the front all of it goes. */
  readonly deep: number;
  readonly main: { readonly d: number; readonly w: number };
  readonly pad: { readonly x: number; readonly z: number };
  /** How far to the right the pet is. */
  readonly pet: number;
  readonly room: { readonly w: number; readonly x: number };
  /** The steps, by how wide they are and how many there are. */
  readonly steps: { readonly count: number; readonly w: number };
  readonly things: readonly Thing[];
}

/** The middle of the table in the glass room. */
export const tableIn = ({ room: { w, x } }: Site) =>
  [x + w / 2 + 0.2, TABLE.high, ROOM.z + ROOM.d / 2 - 0.1] satisfies Vec3;

/** The middle of the ring that a desk is a part of, from the middle of the back of its corner. */
export const RING = { desk: [0.98, 1.5], half: 1.22, z: 2.75 } as const;

const SITS = 2.1;

/** Where those sit who work, from the middle of the back of a corner. They look at whoever stands before them. */
export const BENCH = [-0.32, 0.32, -0.96, 0.96].map(
  (turn) =>
    ({
      x: Math.sin(turn) * SITS,
      y: 0.1,
      yaw: -turn,
      z: RING.z - Math.cos(turn) * SITS,
    }) satisfies Pose
);

/** Where those stand who wait, and in the last place whoever failed. */
export const FRONT = [
  { x: -0.45, y: RUG, yaw: 0, z: 5.2 },
  { x: -1.95, y: RUG, yaw: 0, z: 5 },
  { x: 1.95, y: RUG, yaw: 0, z: 3.4 },
] as const satisfies readonly Pose[];

/** How high a desk is before somebody who sits at it. */
export const DESK = 0.76;

const KINDS = ["free", "off", "open", "quiet"] as const;

/** The corner of one machine, by the middle of its back. */
export interface Suite extends Vec2At {
  /** Whether somebody is there, nobody is, the machine is off, or nobody has come yet. */
  readonly kind: (typeof KINDS)[number];
  readonly name: string;
}

/** A place on the floor. */
export interface Vec2At {
  readonly x: number;
  readonly z: number;
}

/** The top floor, as a town of corners. */
export interface Floor extends Town {
  readonly site: Site;
  readonly suites: readonly Suite[];
}

/** Where the pet of the house is, at the front in the middle, where nobody stands. */
export const petIn = ({ main, pet }: Site) =>
  [pet, main.d - 0.75] satisfies Vec2;

/** Where the two of a machine rest, by which pair they are: every second place of a step is filled first. */
export const restsFor = ({ main, steps }: Site, pair: number) => {
  const across = Math.max(1, Math.round(steps.w / STEPS.pair));
  const row = Math.floor(pair / across);
  const wide = steps.w / across;
  const half = Math.ceil(across / 2);
  const place = pair % across;
  const x = ((place < half ? place * 2 : (place - half) * 2 + 1) + 0.5) * wide;

  return Array.from({ length: PLACES.rest }, (_, index) => {
    const side = index * 2 - 1;

    return {
      x: x + side * 0.62,
      y: -STEPS.drop * (row + 1),
      yaw: side * -0.16,
      z: main.d + STEPS.d * (row + 0.42),
    } satisfies Pose;
  });
};
