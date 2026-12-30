import { smooth } from "@/world/engine/motion";
import type { Pose, Vec2 } from "@/world/engine/types";
import {
  GARDEN,
  HAMMOCK,
  LIFT,
  MAT,
  PAD,
  POOL,
  ROOM,
  STEPS,
  WALL,
} from "@/world/hq/floor";
import type { Floor, Site, Table } from "@/world/hq/floor";
import type { Patch } from "@/world/town/plan";

const CELL = 0.25;
const THROUGH = 9;
const STEP = 0.12;
const DIAGONAL = Math.SQRT2;

const NEXT = [
  [1, 0, 1],
  [-1, 0, 1],
  [0, 1, 1],
  [0, -1, 1],
  [1, 1, DIAGONAL],
  [1, -1, DIAGONAL],
  [-1, 1, DIAGONAL],
  [-1, -1, DIAGONAL],
] as const;

const isIn = (x: number, z: number, own: Patch) =>
  Math.abs(x - own.x) < own.w / 2 && Math.abs(z - own.z) < own.d / 2;

const floorsOf = ({ garden, main, pad }: Site) => {
  const half = STEPS.wide / 2 - 0.2;

  return [
    {
      d: main.d - 0.55,
      w: main.w - 0.4,
      x: main.w / 2,
      z: 0.2 + (main.d - 0.55) / 2,
    },
    {
      d: garden.d - 0.4,
      w: garden.w - 0.4,
      x: garden.w / 2,
      z: garden.z + garden.d / 2,
    },
    { d: 1.4, w: half * 2, x: STEPS.garden, z: main.d + 0.2 },
    { d: 2, w: half * 2, x: main.w - STEPS.pad, z: main.d + 0.4 },
    { d: PAD.r * 1.3, w: PAD.r * 1.3, x: pad.x, z: pad.z },
  ] satisfies readonly Patch[];
};

const groundsOf = ({ form, w, x, z }: Table) => {
  switch (form) {
    case "bench": {
      return { x, d: 1.6, w: 2.5, z: z - 0.2 };
    }

    case "high": {
      return { d: 1, w: 2, x, z };
    }

    case "long": {
      return { d: 1.5, w: w - 0.6, x, z };
    }

    case "ring": {
      return { d: 3.6, w: 3.6, x, z };
    }

    case "dust":
    case "free": {
      return { d: 1.8, w: 2.2, x, z };
    }

    default: {
      return form satisfies never;
    }
  }
};

const thingsOf = ({
  circles,
  site,
  tables,
}: Pick<Floor, "circles" | "site" | "tables">) => {
  const { garden, lift, pad, room, wall } = site;

  return [
    { d: WALL.d * 2, w: wall * 2, x: 0, z: 0 },
    { d: LIFT.d * 2, w: LIFT.w, x: lift, z: 0 },
    { d: LIFT.long, w: 1, x: lift, z: LIFT.d + LIFT.long / 2 },
    {
      d: ROOM.d + 0.3,
      w: room.w + 0.3,
      x: room.x + room.w / 2,
      z: ROOM.z + ROOM.d / 2,
    },
    ...tables.map(groundsOf),
    { d: 2.6, w: 2.6, x: POOL.x, z: garden.z + POOL.z },
    { d: 0.8, w: 3.4, x: HAMMOCK.x, z: garden.z + HAMMOCK.z },
    { d: 1.4, w: 1.8, x: MAT.x, z: garden.z + MAT.z },
    { d: 2.4, w: 2, x: pad.x, z: pad.z + 0.3 },
    ...circles.map(([x, z]) => ({ x, d: 1.4, w: 2.2, z: garden.z + z })),
  ] satisfies readonly Patch[];
};

const createQueue = () => {
  const all: (readonly [cost: number, at: number])[] = [];

  const costAt = (index: number) => all[index]?.[0] ?? Number.POSITIVE_INFINITY;

  const swap = (one: number, other: number) => {
    const [here, there] = [all[one], all[other]];

    if (here !== undefined && there !== undefined) {
      all[one] = there;
      all[other] = here;
    }
  };

  return {
    add: (cost: number, at: number) => {
      let index = all.push([cost, at]) - 1;

      while (index > 0) {
        const over = Math.floor((index - 1) / 2);

        if (costAt(over) <= costAt(index)) {
          break;
        }

        swap(index, over);
        index = over;
      }
    },
    take: () => {
      const [first] = all;

      swap(0, all.length - 1);
      all.pop();

      for (let index = 0; ;) {
        const [left, right] = [index * 2 + 1, index * 2 + 2];
        const least = costAt(right) < costAt(left) ? right : left;

        if (costAt(least) >= costAt(index)) {
          break;
        }

        swap(index, least);
        index = least;
      }

      return first?.[1];
    },
  };
};

/** The ways over the floor and its decks, round all that stands there, and how high they lie. */
export const waysOver = (floor: Pick<Floor, "circles" | "site" | "tables">) => {
  const { deep, garden, main, pad } = floor.site;
  const floors = floorsOf(floor.site);
  const things = thingsOf(floor);
  const across = Math.ceil(main.w / CELL);
  const along = Math.ceil(deep / CELL);

  const costAt = (x: number, z: number) => {
    if (!floors.some((own) => isIn(x, z, own))) {
      return null;
    }

    return things.some((own) => isIn(x, z, own)) ? THROUGH : 1;
  };

  const middleOf = (index: number) =>
    [
      ((index % across) + 0.5) * CELL,
      (Math.floor(index / across) + 0.5) * CELL,
    ] satisfies Vec2;

  let costs: readonly (number | null)[] | null = null;

  const costsNow = () => {
    costs ??= Array.from({ length: across * along }, (_, index) =>
      costAt(...middleOf(index))
    );

    return costs;
  };

  const cellOf = ([x, z]: Vec2) => {
    let best = 0;
    let least = Number.POSITIVE_INFINITY;

    for (const [index, cost] of costsNow().entries()) {
      const [atX, atZ] = middleOf(index);
      const off = Math.hypot(atX - x, atZ - z);

      if (cost !== null && off < least) {
        best = index;
        least = off;
      }
    }

    return best;
  };

  const routeOf = (from: number, to: number) => {
    const all = costsNow();
    const far = new Map([[from, 0]]);
    const before = new Map<number, number>();
    const queue = createQueue();
    const [toX, toZ] = middleOf(to);

    queue.add(0, from);

    for (let at = queue.take(); at !== undefined && at !== to;) {
      const own = far.get(at) ?? 0;

      for (const [dx, dz, long] of NEXT) {
        const x = (at % across) + dx;
        const next = at + dx + dz * across;
        const cost = all[next] ?? null;

        if (x >= 0 && x < across && cost !== null) {
          const sum = own + long * cost;

          if (sum < (far.get(next) ?? Number.POSITIVE_INFINITY)) {
            const [nextX, nextZ] = middleOf(next);

            far.set(next, sum);
            before.set(next, at);
            queue.add(sum + Math.hypot(nextX - toX, nextZ - toZ) / CELL, next);
          }
        }
      }

      at = queue.take();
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
    const steps = Math.max(1, Math.ceil(Math.hypot(toX - x, toZ - z) / STEP));

    for (let step = 0; step <= steps; step += 1) {
      const part = step / steps;

      if (costAt(x + (toX - x) * part, z + (toZ - z) * part) !== 1) {
        return false;
      }
    }

    return true;
  };

  const way = (from: Pose, to: Pose) => {
    const start = [from.x, from.z] satisfies Vec2;
    const end = [to.x, to.z] satisfies Vec2;

    const points = [
      start,
      ...routeOf(cellOf(start), cellOf(end)),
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

  const ground = (x: number, z: number) => {
    if (z < main.d - 0.05) {
      return 0;
    }

    return x < garden.w + 0.3
      ? GARDEN.y * smooth(main.d - 0.05, garden.z + 0.45, z)
      : PAD.y * smooth(main.d - 0.05, pad.z - PAD.r + 0.4, z);
  };

  return { ground, way };
};
