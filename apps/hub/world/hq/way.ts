import { smooth } from "@/world/engine/motion";
import type { Pose, Vec2 } from "@/world/engine/types";
import {
  GARDEN,
  HAMMOCK,
  LIFT,
  MAIN,
  MAT,
  PAD,
  POOL,
  ROOM,
  STEPS,
  WALL,
} from "@/world/hq/floor";
import type { Corner } from "@/world/hq/floor";
import type { Patch } from "@/world/town/plan";

const CELL = 0.25;
const THROUGH = 9;
const NEXT = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
  [1, 1],
  [1, -1],
  [-1, 1],
  [-1, -1],
] as const;

const isWithin = (x: number, z: number, own: Patch) =>
  Math.abs(x - own.x) < own.w / 2 && Math.abs(z - own.z) < own.d / 2;

const isOnPad = (x: number, z: number) =>
  Math.hypot(x - PAD.x, z - PAD.z) < PAD.r - 0.25;

const isOnSteps = (x: number, z: number) =>
  z > MAIN.d - 0.3 &&
  ((x > STEPS.garden.from + 0.2 &&
    x < STEPS.garden.to - 0.2 &&
    z < GARDEN.z + 0.5) ||
    (x > STEPS.pad.from + 0.2 && x < STEPS.pad.to - 0.2 && z < PAD.z - 1));

const isFloor = (x: number, z: number) =>
  (x > 0.2 && x < MAIN.w - 0.2 && z > 0.2 && z < MAIN.d - 0.35) ||
  (x > GARDEN.x + 0.2 &&
    x < GARDEN.x + GARDEN.w - 0.2 &&
    z > GARDEN.z + 0.2 &&
    z < GARDEN.z + GARDEN.d - 0.2) ||
  isOnPad(x, z) ||
  isOnSteps(x, z);

const thingsNow = () =>
  [
    { d: WALL.d * 2, w: WALL.w * 2, x: WALL.x, z: 0 },
    { d: LIFT.d * 2, w: LIFT.w, x: LIFT.x, z: 0 },
    { d: LIFT.long, w: 1, x: LIFT.x, z: LIFT.d + LIFT.long / 2 },
    {
      d: ROOM.d + 0.3,
      w: ROOM.w + 0.3,
      x: ROOM.x + ROOM.w / 2,
      z: ROOM.z + ROOM.d / 2,
    },
    ...tablesNow.map(({ d, form, w, x, z }) => ({
      d: form === "ring" ? 4 : d * 0.55,
      w: form === "ring" ? 4 : w - 0.5,
      x,
      z,
    })),
    { d: 1, w: 3.6, x: HAMMOCK.x, z: HAMMOCK.z },
    { d: 1.6, w: 2, x: MAT.x, z: MAT.z },
  ] satisfies readonly Patch[];

const roundsNow = () => [
  { r: POOL.r + 0.15, x: POOL.x, z: POOL.z },
  { r: 1.55, x: PAD.x, z: PAD.z + 0.2 },
];

let tablesNow: readonly Corner[] = [];
let ACROSS = 0;
let ALONG = 0;
let THINGS = thingsNow();
let ROUNDS = roundsNow();
let COSTS: (number | null)[] = [];

const costAt = (x: number, z: number) => {
  if (!isFloor(x, z)) {
    return null;
  }

  const isIn =
    THINGS.some((own) => isWithin(x, z, own)) ||
    ROUNDS.some((own) => Math.hypot(x - own.x, z - own.z) < own.r);

  return isIn ? THROUGH : 1;
};

/** Learns where the tables stand, for the ways round them. */
export const lay = (tables: readonly Corner[]) => {
  tablesNow = tables;
  ACROSS = Math.ceil((MAIN.w + 1) / CELL);
  ALONG = Math.ceil((PAD.z + PAD.r + 1) / CELL);
  THINGS = thingsNow();
  ROUNDS = roundsNow();
  COSTS = Array.from({ length: ACROSS * ALONG }, (_, index) =>
    costAt(
      ((index % ACROSS) + 0.5) * CELL,
      (Math.floor(index / ACROSS) + 0.5) * CELL
    )
  );
};

const cellOf = (x: number, z: number) => {
  let best = 0;
  let least = Number.POSITIVE_INFINITY;

  for (const [index, cost] of COSTS.entries()) {
    const off = Math.hypot(
      ((index % ACROSS) + 0.5) * CELL - x,
      (Math.floor(index / ACROSS) + 0.5) * CELL - z
    );

    if (cost !== null && off < least) {
      best = index;
      least = off;
    }
  }

  return best;
};

const middleOf = (index: number) =>
  [
    ((index % ACROSS) + 0.5) * CELL,
    (Math.floor(index / ACROSS) + 0.5) * CELL,
  ] satisfies Vec2;

const routeOf = (from: number, to: number) => {
  const far = new Map([[from, 0]]);
  const before = new Map<number, number>();
  const open = new Set([from]);
  const [toX, toZ] = middleOf(to);

  const left = (index: number) => {
    const [x, z] = middleOf(index);

    return Math.hypot(x - toX, z - toZ) / CELL;
  };

  while (open.size > 0) {
    let at = -1;
    let least = Number.POSITIVE_INFINITY;

    for (const index of open) {
      const cost = (far.get(index) ?? 0) + left(index);

      if (cost < least) {
        at = index;
        least = cost;
      }
    }

    if (at === to) {
      break;
    }

    open.delete(at);

    for (const [dx, dz] of NEXT) {
      const x = (at % ACROSS) + dx;
      const next = at + dx + dz * ACROSS;
      const cost = COSTS[next];

      if (x >= 0 && x < ACROSS && cost !== undefined && cost !== null) {
        const all = (far.get(at) ?? 0) + Math.hypot(dx, dz) * cost;

        if (all < (far.get(next) ?? Number.POSITIVE_INFINITY)) {
          far.set(next, all);
          before.set(next, at);
          open.add(next);
        }
      }
    }
  }

  const route = [to];

  for (
    let at = before.get(to);
    at !== undefined && at !== from;
    at = before.get(at)
  ) {
    route.push(at);
  }

  return route.toReversed().map(middleOf);
};

const isClear = ([x, z]: Vec2, [toX, toZ]: Vec2) => {
  const steps = Math.ceil(Math.hypot(toX - x, toZ - z) / 0.12);

  return Array.from({ length: steps + 1 }, (_, step) => {
    const part = step / Math.max(1, steps);

    return costAt(x + (toX - x) * part, z + (toZ - z) * part) === 1;
  }).every(Boolean);
};

/** The way from one pose to another over the floor and its decks, round all that stands there. */
export const wayOver = (from: Pose, to: Pose) => {
  const start = [from.x, from.z] satisfies Vec2;
  const end = [to.x, to.z] satisfies Vec2;

  const points = [
    start,
    ...routeOf(cellOf(...start), cellOf(...end)),
    end,
  ] satisfies readonly Vec2[];

  const kept: Vec2[] = [start];

  for (let at = 0; at < points.length - 1;) {
    let next = at + 1;

    for (let far = points.length - 1; far > next; far -= 1) {
      const [one, other] = [points[at], points[far]];

      if (one !== undefined && other !== undefined && isClear(one, other)) {
        next = far;
      }
    }

    const point = points[next];

    if (point !== undefined) {
      kept.push(point);
    }

    at = next;
  }

  return kept;
};

/** How high the floor is at a point. */
export const heightAt = (x: number, z: number) => {
  if (z < MAIN.d - 0.05) {
    return 0;
  }

  if (x < GARDEN.x + GARDEN.w + 0.3) {
    return GARDEN.y * smooth(MAIN.d - 0.05, GARDEN.z + 0.45, z);
  }

  return PAD.y * smooth(MAIN.d - 0.05, PAD.z - PAD.r + 0.4, z);
};
