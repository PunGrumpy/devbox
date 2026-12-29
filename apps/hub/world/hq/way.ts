import type { Pose, Vec2 } from "@/world/engine/types";
import { FLANK, STAIRS, STOREYS, STREET } from "@/world/hq/house";
import type { House, Storey } from "@/world/hq/house";

const ASIDE = 0.24;
const BEHIND = 0.5;
const EDGE = 0.12;
const SAME = 0.05;
const NEAR = 1.6;
const FOOT = { from: 0.15, to: 0.62 };

/** Where the street has its lane, from the front of the house on. */
export const LANE = 1.2;

/** One flight of the stairs, from its upper end to its lower one. */
export interface Flight {
  readonly from: { readonly y: number; readonly z: number };
  readonly to: { readonly y: number; readonly z: number };
}

/** The stairs beside the house: a landing at each storey, and a flight from each to the next. */
export const flightsOf = (
  storeys: readonly Pick<Storey, "lane" | "y">[],
  front: number
) =>
  storeys.map(({ lane, y }, index) => {
    const next = storeys[index + 1];

    return {
      from: { y, z: lane + STAIRS.half },
      to:
        next === undefined
          ? { y: 0, z: front + FOOT.to }
          : { y: next.y, z: next.lane - STAIRS.half },
    } satisfies Flight;
  });

const onStairs = (flights: readonly Flight[], z: number) => {
  let y = flights[0]?.from.y ?? 0;

  for (const { from, to } of flights) {
    if (z >= to.z) {
      ({ y } = to);
    } else if (z > from.z) {
      return from.y + ((z - from.z) / (to.z - from.z)) * (to.y - from.y);
    } else {
      return y;
    }
  }

  return y;
};

/** How high the floor is at a point of the house, by the storey that somebody at `y` is on. */
export const groundIn = (storeys: readonly Storey[], front: number) => {
  const flights = flightsOf(storeys, front);

  return (x: number, z: number, y: number) => {
    if (x < FLANK.left - EDGE) {
      return onStairs(flights, z);
    }

    const floors = [
      ...(z > front - STREET.deep ? [0] : []),
      ...storeys.flatMap((storey) =>
        z > storey.z - EDGE && z < storey.z + storey.d + EDGE ? [storey.y] : []
      ),
    ];

    const [nearest = 0] = floors.toSorted(
      (one, other) => Math.abs(one - y) - Math.abs(other - y)
    );

    return nearest;
  };
};

const storeyAt = (storeys: readonly Storey[], { x, y }: Pose) =>
  x < FLANK.left - EDGE
    ? undefined
    : storeys.find((storey) => Math.abs(storey.y - y) < STOREYS.rise / 2);

const wingAt = ({ wings }: Storey, x: number) =>
  wings.find((wing) => x >= wing.x && x <= wing.x + wing.w);

const outOf = (storey: Storey, { x, z }: Pose, toX: number) => {
  const wing = wingAt(storey, x);

  if (wing === undefined || z > storey.lane) {
    return [
      [x, z],
      [x, storey.lane],
    ] satisfies readonly Vec2[];
  }

  const isLeft = Math.abs(toX - wing.x) < Math.abs(toX - wing.x - wing.w);
  const aisle = isLeft ? wing.x + ASIDE : wing.x + wing.w - ASIDE;

  return [
    [x, z],
    [x, z - BEHIND],
    [aisle, z - BEHIND],
    [aisle, storey.lane],
  ] satisfies readonly Vec2[];
};

/** The way from one pose to another: out to the lane of a storey, along the stairs, and in again. */
export const wayIn = (
  { d, storeys }: Pick<House, "d" | "storeys">,
  from: Pose,
  to: Pose
) => {
  const up = storeyAt(storeys, from);
  const down = storeyAt(storeys, to);
  const isSame = up === down;
  const street = d + LANE;

  const reach = (storey: Storey | undefined, at: Pose, toX: number) =>
    storey === undefined
      ? ([
          [at.x, at.z],
          [at.x, street],
        ] satisfies readonly Vec2[])
      : outOf(storey, at, toX);

  const out = reach(up, from, isSame ? to.x : STAIRS.x);
  const back = reach(down, to, isSame ? from.x : STAIRS.x);

  const stairs = [
    [STAIRS.x, up?.lane ?? street],
    [STAIRS.x, down?.lane ?? street],
  ] satisfies readonly Vec2[];

  const isNear = isSame && Math.hypot(from.x - to.x, from.z - to.z) < NEAR;

  const points: readonly Vec2[] = isNear
    ? [
        [from.x, from.z],
        [to.x, to.z],
      ]
    : [...out, ...(isSame ? [] : stairs), ...back.toReversed()];

  return points.filter(([x, z], index) => {
    const [beforeX, beforeZ] = points[index - 1] ?? [x, z];

    return index === 0 || Math.hypot(x - beforeX, z - beforeZ) >= SAME;
  });
};
