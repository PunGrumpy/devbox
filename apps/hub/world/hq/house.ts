import type { Lens, Vec2 } from "@/world/engine/types";
import type { Lot, Patch, Storeys, Town } from "@/world/town/plan";

/** How high the first floor with a machine is over the street, and how far apart the floors are. */
export const STOREYS = { first: 3, rise: 2.52 } as const satisfies Storeys;

/** How thick a floor is, and how far each lies over the back of the one under it. */
export const SLAB = 0.44;
export const COVER = 1.42;

/** How deep the back of a storey is, before its first desk. */
export const COUNTER = 0.52;

/** The rooms at the street: how deep they are, and how high under the beam that has their names. */
export const STREET = { beam: 0.44, deep: 2.25, high: 2 };

/** What the house stands on: how deep it goes, and how wide the pavement before it is. */
export const DEEP = -0.42;
export const PAVEMENT = 2.55;

/** The room beside the house: the stairs on the left, the lift and the tube on the right. */
export const FLANK = { left: 1.75, right: 2.5 };

/** How far to the right of the house the lift stands, and nearer to it the tube. */
export const BESIDE = { lift: 1.7, tube: 0.72 };

/** Where the back wall of the top storey is. */
export const BACK = 0.75;

/** The middle of the stairs, how wide they are, and how long half a landing is. */
export const STAIRS = { half: 0.32, wide: 1.06, x: 0.92 };

export const LENS = {
  fov: 17,
  narrow: -0.24,
  pitch: 0.5,
  yaw: -0.36,
} as const satisfies Lens;

/** The part of a storey that one machine has. */
export interface Wing extends Lot {
  /** From where to where nobody has a seat: on both sides of the desks, and on the terrace. */
  readonly free: Readonly<Record<"left" | "right" | "terrace", Vec2>>;
  /** Which of the storeys of its machine it is, from the top. */
  readonly part: number;
  /** How far in front of the back wall the desks end and the terrace begins. */
  readonly terrace: number;
  readonly y: number;
}

/** One floor of the house. `lane` is where people walk along it. */
export interface Storey {
  readonly d: number;
  readonly lane: number;
  readonly wings: readonly Wing[];
  readonly y: number;
  readonly z: number;
}

/** The house, as a town of storeys. */
export interface House extends Town {
  /** Where the front door is. */
  readonly entrance: Patch;
  /** From the left side of the house to its right one. */
  readonly inner: { readonly w: number; readonly x: number };
  /** Where the lift stands. */
  readonly lift: Patch;
  /** From the top down. */
  readonly storeys: readonly Storey[];
  readonly tall: number;
}

/** How high one stands on the roof, over so many storeys. */
export const roofOf = (count: number) => STOREYS.first + STOREYS.rise * count;
