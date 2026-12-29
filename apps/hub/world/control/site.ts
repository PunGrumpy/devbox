import type { Lens, Vec2 } from "@/world/engine/types";
import { deg, inRoom, roundAt, TURN } from "@/world/control/frame";
import type { Lot, Town } from "@/world/town/plan";

/** The one round floor that all the others hang on: how far it reaches, and its wall. */
export const FLOOR = 7.4;
export const WALL = {
  from: deg(-88),
  high: 4.5,
  inner: 7,
  outer: 7.42,
  to: deg(92),
};

/** How deep all of it goes. */
export const DEEP = -1.5;

/** The sunken round of sofas. `gap` is where one steps in, from the right. */
export const PIT = {
  floor: -0.92,
  gap: { from: deg(22), to: deg(76) },
  inner: 2.42,
  outer: 2.9,
  /** How high it is all round, and how low where one looks into it. */
  low: { from: deg(112), rim: -0.62, to: deg(248) },
  rim: 0,
  seat: -0.5,
  u: -4.75,
  v: 6.15,
};

/** The balcony where one waits for a person. Angles go from the viewer to the right. */
export const RAIL = {
  floor: -0.3,
  from: deg(-13),
  outer: 9,
  to: deg(37),
};

/** Where the rocket stands. */
export const PAD = { floor: -0.75, r: 2.35, u: 7.1, v: 4.75 };

/** Where the board of what comes in stands, and the light table, with how each is turned. */
export const BOARD = { turn: 0.62, u: -5.75, v: 1.9 };
export const TABLE = { turn: -0.5, u: 5.25, v: 1.75 };

export const LENS = {
  fov: 17,
  narrow: TURN,
  pitch: 0.68,
  yaw: TURN,
} as const satisfies Lens;

/** The console of one machine: where its middle is, how far from that people stand, and how it is turned. */
export interface Desk extends Lot {
  /** How far round it people stand, to each side. */
  readonly half: number;
  readonly isLarge: boolean;
  readonly r: number;
  readonly turn: number;
  readonly u: number;
  readonly v: number;
}

export interface Room extends Town {
  readonly desks: readonly Desk[];
}

const isAt = ([u, v]: Vec2, of: { u: number; v: number }, r: number) =>
  Math.hypot(u - of.u, v - of.v) < r;

/** The steps that go down into the pit. */
export const STEP = { deep: 0.36, high: 0.23 };

/** How high the floor is at a point of the room. */
export const highAt = (x: number, z: number) => {
  const at = inRoom(x, z);
  const [u, v] = at;
  const far = Math.hypot(u, v);

  if (isAt(at, PIT, PIT.outer)) {
    const out = Math.hypot(u - PIT.u, v - PIT.v);
    const down = Math.floor((PIT.outer - out) / STEP.deep) + 1;

    return Math.max(PIT.floor, down * -STEP.high);
  }

  if (far < FLOOR) {
    return 0;
  }

  if (isAt(at, PAD, PAD.r)) {
    return PAD.floor;
  }

  return far < RAIL.outer ? RAIL.floor : DEEP;
};

const angleOf = (u: number, v: number) => Math.atan2(u, -v);

const isDesk = ({ half, isLarge, r, turn, u, v }: Desk, at: Vec2) => {
  if (!isLarge) {
    return isAt(at, { u, v }, 1.25);
  }

  const [du, dv] = [at[0] - u, at[1] - v];
  const far = Math.hypot(du, dv);
  const angle = Math.abs(angleOf(du, dv) - turn);

  return far > r - 1.05 && far < r + 0.1 && angle < half + 0.12;
};

/** What it costs to walk over a point of the room. */
export const costAt = (desks: readonly Desk[]) => (x: number, z: number) => {
  const at = inRoom(x, z);
  const [u, v] = at;
  const far = Math.hypot(u, v);

  if (isAt(at, PIT, PIT.outer + 0.1)) {
    const angle = angleOf(u - PIT.u, v - PIT.v);
    const out = Math.hypot(u - PIT.u, v - PIT.v);
    const isIn = out < 1.5 && out > 0.6;
    const isStep = angle > PIT.gap.from && angle < PIT.gap.to;

    return isIn || (isStep && out > 0.6) ? 1.05 : 22;
  }

  if (far < WALL.inner - 0.55 || (far < FLOOR + 0.1 && v > 2.4)) {
    const isTaken =
      desks.some((desk) => isDesk(desk, at)) ||
      isAt(at, BOARD, 1.35) ||
      isAt(at, TABLE, 1.3);

    return isTaken ? 26 : 1;
  }

  if (isAt(at, PAD, PAD.r + 0.1)) {
    return isAt(at, PAD, 0.95) ? 26 : 1.05;
  }

  const round = Math.atan2(u, v);

  return far < RAIL.outer - 0.3 && round > RAIL.from && round < RAIL.to
    ? 1.05
    : 40;
};

/** Where the rocket stands, and those who bring it work. */
export const LOAD: Vec2 = roundAt([PAD.u, PAD.v], 1.3, deg(-62));
