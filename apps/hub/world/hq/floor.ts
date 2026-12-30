import type { Lens, Pose, Vec2, Vec3 } from "@/world/engine/types";
import type { Patch, Town } from "@/world/town/plan";

const { PI } = Math;

/** How deep the head of the tower goes under its floor. */
export const DEEP = -1.95;

/** The band of windows round the head of the tower, by its lower and its upper edge. */
export const BAND = { from: -1.58, to: -0.94 } as const;

/** The floor for a few machines. More of them make it larger, and nothing on it smaller. */
export const LEAST = { d: 9.6, w: 16.2 } as const;

/** The glass wall at the back, and how far it is from its end to the right side of the floor. */
export const WALL = { d: 1.15, high: 3.25, short: 6 } as const;

/** The roof garden, which lies lower than the floor and a little off it. */
export const GARDEN = { d: 5, off: 0.45, w: 9.1, y: -0.6 } as const;

/** The landing pad, and how far its middle is from the right side and from the front of the floor. */
export const PAD = { front: 3.1, r: 2.72, side: 3.15, y: 0.36 } as const;

/** The goods lift, how far its middle is from the right side, and how long the rollers are before it. */
export const LIFT = { d: 1.7, long: 2.5, side: 4.45, w: 2.4 } as const;

/** The glass room, which grows to the left with what lies on its table. */
export const ROOM = { d: 3.3, high: 2.15, side: 0.2, w: 4.4, z: 4.75 } as const;

/** The table in the glass room: how high it is, and the room that a piece of work takes. */
export const TABLE = { columns: 6, high: 0.86, step: 0.46 } as const;

/** How wide the steps to the garden and to the pad are, and where their middles are. */
export const STEPS = { garden: 5.3, pad: 3.15, wide: 1.6 } as const;

export const LENS = {
  fov: 17,
  narrow: 0.36,
  pitch: 0.68,
  yaw: 0.44,
} as const satisfies Lens;

/** How large the floor is, and where its landmarks stand on it. */
export interface Site {
  /** How far to the front all of it goes. */
  readonly deep: number;
  readonly garden: {
    readonly d: number;
    readonly w: number;
    readonly z: number;
  };
  readonly lift: number;
  readonly main: { readonly d: number; readonly w: number };
  readonly pad: { readonly x: number; readonly z: number };
  readonly room: { readonly w: number; readonly x: number };
  readonly wall: number;
}

export const siteOf = (
  main: Site["main"],
  garden: Omit<Site["garden"], "z">,
  columns: number
) => {
  const z = main.d + GARDEN.off;
  const pad = { x: main.w - PAD.side, z: main.d + PAD.front };
  const wide = ROOM.w + (columns - TABLE.columns) * TABLE.step;

  return {
    main,
    pad,
    deep: Math.max(z + garden.d, pad.z + PAD.r) + 0.1,
    garden: { ...garden, z },
    lift: main.w - LIFT.side,
    room: { w: wide, x: main.w - ROOM.side - wide },
    wall: main.w - WALL.short,
  } satisfies Site;
};

/** The middle of the table in the glass room. */
export const tableIn = ({ room: { w, x } }: Site) =>
  [x + w / 2 + 0.15, TABLE.high, ROOM.z + ROOM.d / 2] satisfies Vec3;

/** What a table can be like. `dust` is for a machine that is off, and `free` for the one that nobody has yet. */
export type FormId = "bench" | "dust" | "free" | "high" | "long" | "ring";

const SITS = { desk: 0.5, y: 0.14 };
const PERCH = { desk: 0.62, y: 0.36 };

const RING = 1.92;
const ALONG = 1.13;
const SHORT = 6;

const ring = [-122, -86, -52, -19, 15, 49, 84, 120].map((angle) => {
  const turn = (angle * PI) / 180;

  return {
    x: Math.sin(turn) * RING,
    y: SITS.y,
    yaw: -turn,
    z: -Math.cos(turn) * RING,
  } satisfies Pose;
});

const three = [
  [-0.62, 0.1],
  [0, -0.06],
  [0.62, -0.12],
];

const high = three.map(
  ([x = 0, yaw = 0]) =>
    ({ yaw, x: x * 1.02, y: PERCH.y, z: -0.72 }) satisfies Pose
);

const bench = three.map(
  ([x = 0, yaw = 0]) =>
    ({ yaw, x: x * 1.32, y: SITS.y, z: -0.6 }) satisfies Pose
);

/** How much longer a long table is that has `seats`. */
export const longerBy = (seats: number) =>
  Math.max(0, Math.ceil((seats - SHORT) / 2)) * ALONG;

const long = (seats: number) => {
  const more = longerBy(seats) / 2;
  const across = 3 + Math.round((more * 2) / ALONG);

  return [
    ...Array.from({ length: across }, (_, index) => ({
      x: -1.22 - more + index * 1.16,
      y: SITS.y,
      yaw: 0.07 * ((index % 3) - 1),
      z: -1.02,
    })),
    ...Array.from({ length: across - 1 }, (_, index) => ({
      x: -0.98 - more + index * 1.24,
      y: SITS.y,
      yaw: PI + 0.09 * ((index % 2) * 2 - 1),
      z: 1.05,
    })),
    { x: 2.25 + more, y: SITS.y, yaw: -PI / 2, z: 0.05 },
  ] satisfies Pose[];
};

/** A kind of table: how much room it has, where its name hangs, and how many can sit there. */
interface Form {
  readonly d: number;
  readonly most: number;
  readonly sign: Vec3;
  readonly w: number;
}

export const FORMS = {
  bench: { d: 2.2, most: 3, sign: [0, 1.92, -1.02], w: 2.9 },
  dust: { d: 2.2, most: 0, sign: [0, 1.8, -0.85], w: 2.5 },
  free: { d: 2.4, most: 0, sign: [0, 1.9, -1], w: 2.8 },
  high: { d: 2.1, most: 3, sign: [0, 2.1, -1], w: 2.7 },
  long: { d: 3.4, most: 14, sign: [0, 2.05, -1.66], w: 4.7 },
  ring: { d: 5, most: 8, sign: [0, 1.95, -2.52], w: 5 },
} as const satisfies Record<FormId, Form>;

/** The places at a table, from the best, by how far they are from its middle. */
export const placesAt = (form: FormId, seats: number) => {
  switch (form) {
    case "bench": {
      return bench satisfies readonly Pose[];
    }

    case "high": {
      return high satisfies readonly Pose[];
    }

    case "long": {
      return long(seats);
    }

    case "ring": {
      return ring;
    }

    case "dust":
    case "free": {
      return [];
    }

    default: {
      return form satisfies never;
    }
  }
};

/** A table of one machine, by the middle of its rug. */
export interface Table extends Patch {
  readonly form: FormId;
  /** Whether the name of the machine is on it. */
  readonly isFirst: boolean;
  readonly name: string;
  readonly seats: number;
}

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

/** The pool, the hammock and the mat of the garden, by their middles from its back left corner. */
export const POOL = { r: 1.42, x: 2.05, z: 3.1 } as const;
export const HAMMOCK = { half: 1.45, x: 7, z: 1.45 } as const;
export const MAT = { x: 4.85, z: 3.8 } as const;

/** Where those lie who rest while they are few, in twos and threes. */
export const GARDEN_RESTS = (
  [
    ["ring", POOL.x - 0.62, POOL.z + 0.36, 0.5, 0.12],
    ["lounger", 6.75, 3.85, 0.14, 0.3],
    ["ring", POOL.x + 0.52, POOL.z - 0.42, -0.7, 0.12],
    ["lounger", 7.72, 3.75, -0.06, 0.3],
    ["mat", MAT.x - 0.75, MAT.z - 0.15, 0.9, 0],
    ["hammock", HAMMOCK.x - 0.05, HAMMOCK.z, PI / 2, 0.42],
    ["mat", MAT.x + 0.7, MAT.z - 0.32, -0.75, 0],
    ["ring", POOL.x + 0.62, POOL.z + 0.62, 2.4, 0.12],
    ["nap", MAT.x + 0.1, MAT.z - 0.72, 1.45, 0],
    ["step", 1.15, 0.57, 0.35, 0.1],
    ["step", 1.95, 0.57, -0.2, 0.1],
    ["lounger", 3.5, 1.3, 0.3, 0.3],
  ] as const
).map(
  ([kind, x, z, yaw, y]) =>
    ({ kind, x, yaw, z, y: GARDEN.y + y }) satisfies Rest
);

/** A ring of bags in the garden round a low table, by the middle of that. */
export const CIRCLE = { d: 1.95, w: 2.95 } as const;

export const CIRCLE_RESTS = [
  [-0.86, 0.12, 0.7],
  [0.86, 0.06, -0.7],
  [0.05, -0.66, 0.05],
] as const;

/** The top floor, as a town of corners. */
export interface Floor extends Town {
  /** The rings of bags in the garden, by their middles. */
  readonly circles: readonly Vec2[];
  readonly rests: readonly Rest[];
  readonly site: Site;
  /** Where those stand who want to be seen. */
  readonly stage: readonly Pose[];
  readonly tables: readonly Table[];
}

const nearest = <Kept extends Pick<Pose, "x" | "z">>(
  all: readonly Kept[],
  [x, z]: Vec2
) => {
  let best: Kept | null = null;
  let least = Number.POSITIVE_INFINITY;

  for (const each of all) {
    const off = Math.hypot(each.x - x, each.z - z);

    if (off < least) {
      best = each;
      least = off;
    }
  }

  return best;
};

/** How somebody rests who is at a point. */
export const restAt = ({ rests }: Pick<Floor, "rests">, at: Vec2) =>
  nearest(rests, at)?.kind ?? "bag";

/** How high the table is before somebody who sits this high. */
export const deskAt = (y: number) =>
  y > (SITS.y + PERCH.y) / 2 ? PERCH.desk : SITS.desk;
