import type { Pose, Vec2, Vec3 } from "@/world/engine/types";
import type { DishId } from "@/world/kitchen/dishes";
import type { Town } from "@/world/town/plan";
import { RUG } from "@/world/town/rug";

/** How far the street lies under the floor of the restaurant. */
export const DEEP = -0.52;

/** The walls that are left of the house: how thick they are, how high, and how far the one on the left goes. */
export const WALL = { d: 0.35, high: 4.5, low: 1.05, side: 2.7 } as const;

/** The eaves over the wall at the back, by how high they rise over it and how far they stand out. */
export const EAVES = { high: 0.62, out: 0.9 } as const;

/** The room one machine has. One without anybody at it is only a cart, and so is one that is off. */
export const LOTS = {
  free: { d: 4.9, w: 6.2 },
  off: { d: 2, w: 3.1 },
  open: { d: 4.9, w: 6.2 },
  quiet: { d: 2, w: 3.1 },
} as const;

/** Whether anybody is at a machine, or it is on and `quiet`, or `off`, or there is none yet. */
export type StoveKind = keyof typeof LOTS;

/** The counter of a machine: how high it is, how deep and wide, and how far its middle is from the back. */
export const COUNTER = { d: 1.1, high: 0.76, w: 5, z: 2.4 } as const;

/** How high the boards are that people stand on behind it. */
export const STEP = 0.14;

/**
 * Where rows of machines begin, how far one is from the next, how far carts stand before who waits, and how far
 * the pavement goes from there, or from who waits where there is no cart.
 */
export const ROWS = {
  back: 0.5,
  bare: 2.1,
  edge: 1.15,
  low: 2.4,
  pitch: 7.1,
  rest: 2.05,
} as const;

/** What stands to the left and to the right of the machines, and the room of the pet at the front. */
export const SIDE = { pet: 1.75, table: 2.65, till: 3.35 } as const;

/** The counter with the till, by its middle, and the room that each piece of work has on it. */
export const TILL = {
  columns: 3,
  d: 0.95,
  high: 0.86,
  step: 0.56,
  w: 2.7,
  x: 1.78,
  z: 1.75,
} as const;

/** The long table where dishes are tasted: how high and wide it is, and the room of each piece on it. */
export const TABLE = {
  columns: 2,
  high: 0.76,
  least: 4.3,
  off: 1.3,
  step: 0.75,
  w: 1.36,
} as const;

/**
 * The street before the house. The motorbike stands on it `lane` from the curb and rides `ride` from the last
 * table, and each row of tables on it has `row`, from `first` on.
 */
export const STREET = {
  end: 1.35,
  first: 0.86,
  lane: 1.05,
  ride: 1.5,
  row: 1.75,
} as const;

/** The pole of the wires, behind the corner on the left, where nothing is behind it. */
export const POLE = { high: 6.3, x: -0.9, z: 1 } as const;

/** Where two people rest: the marble table between two stools, down on the street. */
export const REST = { high: 0.4, side: 0.88, w: 2.8 } as const;

interface Spot {
  readonly x: number;
  readonly z: number;
}

/** How large the house is, and where its landmarks stand in it. */
export interface Site {
  /** The marble tables, by their middle: one for each machine that people work at. */
  readonly rests: readonly Spot[];
  /** How far the street goes from the curb, and how far from it the motorbike comes back. */
  readonly street: { readonly d: number; readonly ride: number };
  readonly main: { readonly d: number; readonly w: number };
  /** The middle of each place in the last row that no machine has: what the kitchen has in stock is there. */
  readonly spare: readonly Spot[];
  /** Where the tiles end and the pavement begins. */
  readonly path: number;
  /** The long table, by its middle. */
  readonly table: { readonly d: number } & Spot;
}

/** The stove of one machine, by the middle of its back. */
export interface Stove extends Spot {
  readonly dish: DishId;
  readonly kind: StoveKind;
  readonly name: string;
}

/** The restaurant, as a town of stoves. */
export interface House extends Town {
  readonly site: Site;
  readonly stoves: readonly Stove[];
}

/** Where those stand who cook: two at the fire in the middle, and one at each end of the counter. */
export const WORK = [
  { x: 0.64, yaw: -0.08 },
  { x: -0.64, yaw: 0.08 },
  { x: 1.88, yaw: -0.16 },
  { x: -1.88, yaw: 0.16 },
].map((spot) => ({ ...spot, y: STEP, z: 1.42 }) satisfies Pose);

/** Where those stand who wait, and in the last place whoever failed. */
export const FRONT = [
  { x: 2.1, y: RUG, yaw: 0, z: 3.95 },
  { x: 0.66, y: RUG, yaw: 0, z: 3.9 },
  { x: -1.5, y: RUG, yaw: 0, z: 3.85 },
] as const satisfies readonly Pose[];

/** Where the pet is, at the front on the left, with nobody behind it. */
export const petIn = ({ main }: Site) => [1.05, main.d - 0.68] satisfies Vec2;

/** Where the motorbike waits: at the end of the long table, down on the street. */
export const bikeIn = ({ main, table }: Site) =>
  [table.x + 0.1, DEEP, main.d + STREET.lane] satisfies Vec3;

/** Where the two of one machine rest, on both sides of their table. */
export const restsAt = ({ x, z }: Spot) =>
  [-1, 1].map(
    (side) =>
      ({
        x: x + side * REST.side,
        y: DEEP + REST.high,
        yaw: side * -0.34,
        z: z - 0.08,
      }) satisfies Pose
  );
