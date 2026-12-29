import type { Lens, Pose, Vec2 } from "@/world/engine/types";
import type { Patch, Town } from "@/world/town/plan";

const { PI } = Math;

/** How deep the head of the tower goes under its floor. */
export const DEEP = -1.95;

/** The band of windows round the head of the tower, by its lower and its upper edge. */
export const BAND = { from: -1.58, to: -0.94 } as const;

/** The top floor, from its back left corner. */
export const MAIN = { d: 9.6, w: 16.2 };

/** The glass wall at the back, and how high it is under its sign. */
export const WALL = { d: 1.15, high: 3.25, w: 10.2, x: 0 };

/** The roof garden, which lies lower than the floor. */
export const GARDEN = { d: 5, w: 9.1, x: 0, y: -0.6, z: 10.05 };

/** The landing pad, by its middle. */
export const PAD = { r: 2.72, x: 13.05, y: 0.36, z: 12.7 };

/** The goods lift, by the middle of its door, and the rollers that lead from it. */
export const LIFT = { d: 1.7, long: 2.5, w: 2.4, x: 11.75 };

/** The glass room, by its back left corner. */
export const ROOM = { d: 3.3, high: 2.15, w: 4.4, x: 11.6, z: 4.75 };

/** The steps from the floor to the garden, and to the landing pad. */
export const STEPS = {
  garden: { from: 4.5, to: 6.1 },
  pad: { from: 12.25, to: 13.85 },
};

/** How deep the whole is, with what stands before the floor. */
export let ALL_DEEP = PAD.z + PAD.r + 0.1;

export const LENS = {
  fov: 17,
  narrow: 0.36,
  pitch: 0.68,
  yaw: 0.44,
} as const satisfies Lens;

/** What a table can be like. Each team has another. */
export type FormId = "bench" | "high" | "long" | "ring";

/** A place at a table, by how far it is from the middle of its corner. */
export interface Place extends Pose {
  readonly desk: number;
}

/** How high one sits at a table, and how high the table is over that. */
const SITS = { desk: 0.5, y: 0.14 };
const PERCH = { desk: 0.62, y: 0.36 };

const RING = { r: 1.92 };

const ring = [-122, -86, -52, -19, 15, 49, 84, 120].map((angle) => {
  const turn = (angle * PI) / 180;

  return {
    ...SITS,
    x: Math.sin(turn) * RING.r,
    yaw: -turn,
    z: -Math.cos(turn) * RING.r,
  } satisfies Place;
});

const longFixed = [
  [-1.25, -1.02, 0.06],
  [-0.1, -1.02, -0.05],
  [1.1, -1.02, 0.1],
  [2.25, 0.05, -PI / 2],
  [0.55, 1.05, PI - 0.1],
  [-1.0, 1.05, PI + 0.12],
].map(([x = 0, z = 0, yaw = 0]) => ({ ...SITS, x, yaw, z }) satisfies Place);

const high = [
  [-0.55, -0.72, 0.1],
  [0.6, -0.72, -0.15],
  [1.15, 0.1, -PI / 2],
].map(([x = 0, z = 0, yaw = 0]) => ({ ...PERCH, x, yaw, z }) satisfies Place);

/** How many metres longer a long table is that has room for `seats`. */
export const longerFor = (seats: number) =>
  Math.max(0, Math.ceil((seats - 6) / 2)) * 1.12;

const longFor = (seats: number) => {
  if (seats <= 6) {
    return longFixed;
  }

  const more = longerFor(seats);
  const across = 3 + Math.round(more / 1.12);

  return [
    ...Array.from({ length: across }, (_, index) => ({
      ...SITS,
      x: -1.25 - more / 2 + index * 1.15,
      yaw: 0.05 * (index % 3) - 0.05,
      z: -1.02,
    })),
    ...Array.from({ length: across - 1 }, (_, index) => ({
      ...SITS,
      x: -1.0 - more / 2 + index * 1.2,
      yaw: PI + 0.06 * (index % 3) - 0.06,
      z: 1.05,
    })),
    { ...SITS, x: 2.25 + more / 2, yaw: -PI / 2, z: 0.05 },
  ] satisfies Place[];
};

/** The places at each kind of table, from the best. */
export const formOf = (form: FormId, seats: number): readonly Place[] =>
  form === "ring"
    ? ring
    : form === "high"
      ? high
      : form === "long"
        ? longFor(seats)
        : [];

export const HIGHS: { x: number; z: number }[] = [];

/** Where each kind of table stands, by the middle of its rug, and how much room it has. */
export const CORNERS = {
  bench: { d: 2.2, w: 2.5, x: 14.75, z: 2.1 },
  high: { d: 2, w: 2.5, x: 1.75, z: 2.35 },
  long: { d: 3.3, w: 4.6, x: 7.9, z: 3.55 },
  ring: { d: 5, w: 5, x: 3.15, z: 5.95 },
} as const satisfies Record<FormId, Patch>;

/** How somebody rests. */
export type RestId =
  | "bag"
  | "hammock"
  | "lounger"
  | "mat"
  | "nap"
  | "ring"
  | "step";

export interface Rest extends Pose {
  readonly kind: RestId;
}

const inGarden = (kind: RestId, x: number, z: number, yaw: number, up = 0) =>
  ({ kind, x, y: GARDEN.y + up, yaw, z }) satisfies Rest;

/** The paddling pool, the hammock and the mat of the garden, by their middles. */
export const POOL = { r: 1.42, x: 2.05, z: 13.15 };
export const HAMMOCK = { half: 1.45, x: 7.35, z: 14.1 };
export const MAT = { x: 4.95, z: 13.75 };

/** Every place to rest, so that those who do lie in twos and threes. */
export const RESTS = [
  inGarden("ring", POOL.x - 0.62, POOL.z + 0.36, 0.5, 0.12),
  inGarden("lounger", 6.72, 11.5, 0.14, 0.3),
  inGarden("ring", POOL.x + 0.52, POOL.z - 0.42, -0.7, 0.12),
  inGarden("lounger", 7.72, 11.42, -0.06, 0.3),
  inGarden("mat", MAT.x - 0.75, MAT.z - 0.15, 0.9),
  inGarden("hammock", HAMMOCK.x - 0.05, HAMMOCK.z, PI / 2, 0.42),
  { kind: "bag", x: 4.75, y: 0, yaw: 0.3, z: 2.15 },
  inGarden("mat", MAT.x + 0.7, MAT.z - 0.32, -0.75),
  inGarden("ring", POOL.x + 0.62, POOL.z + 0.62, 2.4, 0.12),
  { kind: "bag", x: 5.62, y: 0, yaw: -0.35, z: 1.95 },
  inGarden("nap", MAT.x + 0.1, MAT.z - 0.72, 1.45),
  inGarden("lounger", 3.45, 11.35, 0.3, 0.3),
  inGarden("step", 1.15, 10.62, 0.35, 0.1),
  inGarden("step", 1.95, 10.62, -0.2, 0.1),
  { kind: "bag", x: 10.35, y: 0, yaw: -0.5, z: 7.6 },
  { kind: "bag", x: 9.55, y: 0, yaw: 0.2, z: 7.9 },
] as Rest[];

/** Where one stands up to be seen: at the edge of the floor, over the garden. */
export const EDGE = [
  [6.95, 9.02, 0],
  [3.55, 9.1, 0],
  [7.95, 8.86, 0],
  [2.6, 8.98, 0],
  [9.35, 9.06, 0],
  [0.95, 9.04, 0],
  [10.4, 8.9, 0],
  [1.75, 8.7, 0],
  [8.75, 8.4, 0],
  [3.1, 8.3, 0],
] as (readonly [number, number, number])[];

const nearest = <Kept extends Pick<Pose, "x" | "z">>(
  all: readonly Kept[],
  [x, z]: Vec2
) =>
  all.toSorted(
    (one, other) =>
      Math.hypot(one.x - x, one.z - z) - Math.hypot(other.x - x, other.z - z)
  )[0];

/** How somebody rests who is at a point. */
export const restAt = (at: Vec2) => nearest<Rest>(RESTS, at)?.kind ?? "bag";

/** How high the table is before somebody who works at a point. */
export const deskAt = ([x, z]: Vec2) => {
  return HIGHS.some(
    (own) => Math.abs(x - own.x) < 1.35 && Math.abs(z - own.z) < 1.05
  )
    ? PERCH.desk
    : SITS.desk;
};

/** The corner of one machine on the floor. */
export interface Corner extends Patch {
  readonly form: FormId;
  readonly isFirst: boolean;
  readonly name: string;
  readonly seats: number;
}

/** The top floor, as a town of corners. */
export interface Floor extends Town {
  readonly corners: readonly Corner[];
}

const BASE = {
  edge: [...EDGE],
  rests: [...RESTS],
};

export const GROWN = { deck: 0, x: 0, z: 0 };

/** Makes the floor `x` wider and `z` deeper, with `deck` more of the garden. For this proof only: a real one hands the measures on. */
export const grow = (x: number, z: number, deck: number) => {
  Object.assign(GROWN, { deck, x, z });
  Object.assign(MAIN, { d: 9.6 + z, w: 16.2 + x });
  Object.assign(WALL, { w: 10.2 + x });
  Object.assign(GARDEN, { w: 9.1 + deck, z: 10.05 + z });
  Object.assign(PAD, { x: 13.05 + x, z: 12.7 + z });
  Object.assign(LIFT, { x: 11.75 + x });
  Object.assign(ROOM, { x: 11.6 + x });
  Object.assign(STEPS, {
    garden: { from: 4.5, to: 6.1 },
    pad: { from: 12.25 + x, to: 13.85 + x },
  });
  Object.assign(POOL, { z: 13.15 + z });
  Object.assign(HAMMOCK, { z: 14.1 + z });
  Object.assign(MAT, { z: 13.75 + z });
  ALL_DEEP = PAD.z + PAD.r + 0.1;
  RESTS.splice(
    0,
    RESTS.length,
    ...BASE.rests.map((rest) => ({
      ...rest,
      z: rest.z + (rest.y === 0 ? 0 : z),
    }))
  );
  EDGE.splice(
    0,
    EDGE.length,
    ...BASE.edge.map(([ex, ez, yaw]) => [ex, ez + z, yaw] as const)
  );
};
