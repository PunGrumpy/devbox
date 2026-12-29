import type { Pose, Vec2 } from "@/world/engine/types";

const ASIDE = 0.24;
const BEHIND = 0.55;
const SAME = 0.05;

/**
 * A lane along the whole market. `passes` are where a person gets to it from the lane before, between
 * what stands there, or null where nothing is in the way.
 */
export interface Street {
  readonly passes: readonly number[] | null;
  readonly z: number;
}

/** A lot as somebody who walks sees it. From `zone` on it is open to the lane. */
export interface Yard {
  readonly d: number;
  readonly w: number;
  readonly x: number;
  readonly z: number;
  readonly zone: number;
}

/** All that a way through the market goes round. */
export interface Streets {
  readonly streets: readonly Street[];
  readonly yards: readonly Yard[];
}

const isIn = ({ d, w, x, z }: Yard, at: Pose) =>
  at.x > x && at.x < x + w && at.z > z && at.z < z + d;

const nearest = (streets: readonly Street[], z: number) => {
  let best = 0;

  for (const [index, street] of streets.entries()) {
    if (Math.abs(street.z - z) < Math.abs((streets[best]?.z ?? 0) - z)) {
      best = index;
    }
  }

  return best;
};

const outOf = (yard: Yard, at: Pose, toX: number) => {
  if (at.z > yard.zone) {
    return [[at.x, at.z]] satisfies readonly Vec2[];
  }

  const isLeft = Math.abs(toX - yard.x) < Math.abs(toX - yard.x - yard.w);
  const aisle = isLeft ? yard.x + ASIDE : yard.x + yard.w - ASIDE;
  const behind = at.z - BEHIND;

  return [
    [at.x, at.z],
    [at.x, behind],
    [aisle, behind],
  ] satisfies readonly Vec2[];
};

const reach = ({ streets, yards }: Streets, at: Pose, toX: number) => {
  const yard = yards.find((each) => isIn(each, at));

  if (yard === undefined) {
    return {
      points: [[at.x, at.z]] satisfies readonly Vec2[],
      street: nearest(streets, at.z),
    };
  }

  const street = streets.findIndex(({ z }) => z > yard.z + yard.d - SAME);

  return {
    points: outOf(yard, at, toX),
    street: Math.max(0, street),
  };
};

const passBetween = (
  passes: readonly number[] | null,
  from: number,
  to: number
) => {
  let best = from;
  let least = Number.POSITIVE_INFINITY;

  for (const pass of passes ?? []) {
    const cost = Math.abs(pass - from) + Math.abs(pass - to);

    if (cost < least) {
      best = pass;
      least = cost;
    }
  }

  return best;
};

const across = (
  streets: readonly Street[],
  { from, to }: { readonly from: number; readonly to: number },
  fromX: number,
  toX: number
) => {
  const by = Math.sign(to - from);
  const points: Vec2[] = [];
  let x = fromX;

  for (let step = 0; step < Math.abs(to - from); step += 1) {
    const at = from + step * by;
    const next = streets[Math.max(at, at + by)];

    x = passBetween(next?.passes ?? null, x, toX);
    points.push([x, streets[at]?.z ?? 0], [x, streets[at + by]?.z ?? 0]);
  }

  return points;
};

/** The way from one pose to another: out to a lane, along the lanes, and in again, never through a bench. */
export const wayIn = (town: Streets, from: Pose, to: Pose) => {
  const { streets } = town;
  const out = reach(town, from, to.x);
  const back = reach(town, to, from.x);
  const outX = out.points.at(-1)?.[0] ?? from.x;
  const backX = back.points.at(-1)?.[0] ?? to.x;

  const lanes: readonly Vec2[] = [
    [outX, streets[out.street]?.z ?? from.z],
    ...across(streets, { from: out.street, to: back.street }, outX, backX),
    [backX, streets[back.street]?.z ?? to.z],
  ];

  const isNear =
    out.points.length + back.points.length === 2 &&
    Math.hypot(from.x - to.x, from.z - to.z) < 1.6;

  const points = [
    ...out.points,
    ...(isNear ? [] : lanes),
    ...back.points.toReversed(),
  ];

  return points.filter(([x, z], index) => {
    const [beforeX, beforeZ] = points[index - 1] ?? [x, z];

    return index === 0 || Math.hypot(x - beforeX, z - beforeZ) >= SAME;
  });
};
