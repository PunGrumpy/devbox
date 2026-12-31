import type { Pose, Vec2, Vec3 } from "@/world/engine/types";
import type { Town } from "@/world/town/plan";
import { RUG } from "@/world/town/rug";

/** How far the ground, with the track on it, lies under the floor of the hall. */
export const DEEP = -1.1;

/** The wall at the back, and the teeth of the roof that are left over it. */
export const WALL = { d: 0.4, high: 3.5 } as const;
export const TOOTH = { d: 1.5, high: 1.3, w: 3.1 } as const;

/**
 * The cell of one machine: every machine has the same room, whatever is on it. `own` is how much of its
 * width its people and its tool take, so that between two cells there is floor that is nobody's.
 */
export const CELL = { d: 4.7, own: 4.9, w: 6.7 } as const;

/** The belt: how high and wide it is, and how far its middle is from the back of a cell. */
export const BELT = { high: 0.74, w: 0.94, z: 2.62 } as const;

/**
 * Where the first row of cells begins, how far one is from the next, and what is before the last: `front`
 * after a belt that only comes back, and `wait` after one that people stand at. The next row, and those
 * who rest, are so far off that one sees who waits down to the feet.
 */
export const ROWS = {
  back: 0.55,
  front: 0.5,
  home: 3.3,
  pitch: 7,
  rest: 1.35,
  wait: 1.6,
} as const;

/** What stands to the left and to the right of the cells: the chute, the stile, a bend and the arch. */
export const SIDE = { bend: 1.4, gate: 3.5, stile: 1.2 } as const;

/** The spiral chute in the back left corner, and how far down one round of it goes. */
export const CHUTE = {
  high: 6.6,
  mid: 0.92,
  r: 1.38,
  round: 1.75,
  tray: 1.75,
  x: 1.5,
} as const;

/** The table with rollers after the arch, by the room that a piece of work takes. */
export const TABLE = { columns: 3, step: 0.86 } as const;

/** The door in the wall on the right: how wide and high it is, and how far from the front. */
export const DOOR = { d: 3.7, from: 0.9, high: 2.5, leaf: 2.7 } as const;

/** How far the middle of the track is from the edge of the floor, and how high its rails are. */
export const TRACK = { off: 1.02, rail: DEEP + 0.12 } as const;

/** How large the hall is, and where on it the belt goes. */
export interface Site {
  /** How many cells are side by side, and where the first begins and the last ends. */
  readonly across: number;
  readonly first: number;
  readonly until: number;
  /** The middle of the arch and of the table after it, and how many pieces lie there side by side. */
  readonly gate: { readonly columns: number; readonly w: number } & Spot;
  readonly main: { readonly d: number; readonly w: number };
  /** How many pairs rest side by side, and in how many rows. */
  readonly rests: {
    readonly across: number;
    readonly from: number;
    readonly rows: number;
  };
  readonly rows: number;
  /** How many times the belt goes from one side to the other, which is always an even number. */
  readonly runs: number;
}

interface Spot {
  readonly x: number;
  readonly z: number;
}

/** The back of the cells of one row, and the middle of the belt before them. */
export const rowAt = (row: number) => ROWS.back + row * ROWS.pitch;
export const beltAt = (row: number) => rowAt(row) + BELT.z;

/**
 * The middle of the belt on its way `run`. Where there is an odd number of rows it comes back before the
 * last of them, so that it ends on the left whatever there is.
 */
export const runAt = ({ rows }: Pick<Site, "rows">, run: number) =>
  run < rows ? beltAt(run) : beltAt(rows - 1) + ROWS.home;

/** The last way of the belt, which ends at the arch. */
export const endOf = (site: Pick<Site, "rows" | "runs">) =>
  runAt(site, site.runs - 1);

/** Where the stile over the belt is, which is the same in every row. */
export const stileIn = ({ until }: Site) => until + SIDE.stile / 2;

/** Where the belt turns round: on the right after an even way, on the left after an odd one. */
export const bendIn = ({ first, until }: Site, run: number) =>
  run % 2 === 0 ? until + SIDE.stile + 0.62 : first - 0.66;

/** Where those stand who work: behind the belt, with what they make before them. */
export const BENCH = [
  { turn: 0, x: 0.61 },
  { turn: 0, x: -0.61 },
  { turn: -0.12, x: 1.8 },
  { turn: 0.12, x: -1.8 },
].map(({ turn, x }) => ({ x, y: RUG, yaw: turn, z: 1.74 }) satisfies Pose);

/** Where those stand who wait, and in the last place whoever failed. */
export const FRONT = [
  { x: 1.2, y: RUG, yaw: 0, z: 3.68 },
  { x: -0.04, y: RUG, yaw: 0, z: 3.64 },
  { x: -1.66, y: RUG, yaw: 0, z: 3.64 },
] as const satisfies readonly Pose[];

/** The cell of one machine, by the middle of its back. */
export interface Cell extends Spot {
  /** Whether the machine is off, or nobody has come yet. */
  readonly kind: "free" | "off" | "open";
  readonly name: string;
}

/** The hall, as a town of cells along one belt. */
export interface Hall extends Town {
  readonly cells: readonly Cell[];
  readonly site: Site;
}

/** The middle of the wagon that is loaded, on its rails. */
export const wagonIn = ({ gate, main }: Site) =>
  [gate.x, TRACK.rail, main.d + TRACK.off] satisfies Vec3;

/** Where the opening of the door begins. */
export const doorIn = ({ main }: Pick<Site, "main">) =>
  main.d - DOOR.from - DOOR.d;

/** Where the pet of the house is: in the corner that nobody goes through, where it is warm. */
export const petIn = (site: Site) =>
  [site.main.w - 1.3, endOf(site) + 1.73] satisfies Vec2;

/** The column of `at` where every other row of `across` runs back, as the belt does, so that neighbours stay neighbours. */
export const columnOf = (at: number, across: number) => {
  const column = at % across;

  return Math.floor(at / across) % 2 === 0 ? column : across - 1 - column;
};

/** The pallets that two people rest on: how wide with the room round them, and how high one sits there. */
export const REST = { high: 0.32, side: 0.7, w: 2.75 } as const;

/** Where the two of a machine rest, by which pair they are. */
export const restsFor = ({ main, rests }: Site, pair: number) => {
  const { across, from, rows } = rests;
  const row = Math.floor(pair / across) % rows;
  const x = from + (columnOf(pair, across) + 0.5) * REST.w;
  const z = main.d - 0.78 - (rows - 1 - row) * ROWS.rest;

  return [-1, 1].map(
    (side) =>
      ({
        x: x + side * REST.side,
        y: REST.high,
        yaw: side * -0.3,
        z,
      }) satisfies Pose
  );
};
