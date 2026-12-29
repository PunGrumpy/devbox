import { clamp } from "@/world/engine/motion";
import type { Folk, Room, Scene } from "@/world/engine/types";
import { bestStall, SMALL_LOT, stallOf } from "@/world/town/lots";
import type { Need, Stall } from "@/world/town/lots";
import type { Site } from "@/world/town/plan";

export const STRIP = 2.45;
export const ROAD_WIDE = 2.35;
export const GAP = 0.62;
export const MARGIN = 0.45;
export const TOP = 0.55;
const MANY = 5;
const FEW_SMALL = 3;
export const SLOT = 0.62;
const RATIOS = [0.62, 0.8, 1, 1.25, 1.6, 2.1];
const MOST_ROWS = 7;
const KEEPS = 1.07;
const NARROW = 0.9;
export const LONE = 5.4;
const WIDER = 1.45;
export const APART = 0.35;

/** Whether there are so many machines that each is drawn small. */
export const isCrowded = (count: number) => count > MANY;

/** What a draft has to know of the world it is for. */
type Terms = Pick<Site, "few" | "lens" | "many" | "tall">;

/** How deep the back of a lot and a lane are, for so many machines. */
export const sizesFor = ({ few, many }: Terms, count: number) =>
  isCrowded(count) ? many : few;

export const add = (numbers: readonly number[]) => {
  let sum = 0;

  for (const number of numbers) {
    sum += number;
  }

  return sum;
};

export interface Machine {
  readonly at: number;
  readonly folks: readonly Folk[];
  readonly need: Need;
  readonly room: Room;
  readonly standing: Room["kind"];
}

/** A lot with its size, before it has a place. */
export interface Sized {
  readonly d: number;
  readonly machine: Machine;
  readonly stall: Stall | null;
  readonly w: number;
}

const sized = (machine: Machine, ratio: number, counter: number) => {
  if (machine.standing !== "open") {
    return { machine, stall: null, ...SMALL_LOT } satisfies Sized;
  }

  const stall = bestStall(machine.need, ratio, counter);

  return { machine, stall, d: stall.d, w: stall.w } satisfies Sized;
};

const wideOf = (row: readonly Sized[]) =>
  add(row.map(({ w }) => w)) + GAP * Math.max(0, row.length - 1);

const filled = (lots: readonly Sized[], most: number) => {
  const rows: Sized[][] = [];

  for (const lot of lots) {
    const last = rows.at(-1);

    if (last === undefined || wideOf([...last, lot]) > most) {
      rows.push([lot]);
    } else {
      last.push(lot);
    }
  }

  return rows;
};

const balanced = (lots: readonly Sized[], count: number) => {
  let least = Math.max(0, ...lots.map(({ w }) => w));
  let most = wideOf(lots);

  for (let step = 0; step < 12; step += 1) {
    const middle = (least + most) / 2;

    if (filled(lots, middle + 0.01).length <= count) {
      most = middle;
    } else {
      least = middle;
    }
  }

  return filled(lots, most + 0.01);
};

const widened = (row: readonly Sized[], inner: number, counter: number) => {
  const room = inner - GAP * Math.max(0, row.length - 1);
  const by = clamp(room / add(row.map(({ w }) => w)), 1, WIDER);

  return row.map((lot) => {
    if (lot.stall === null) {
      return lot;
    }

    const stall = stallOf(lot.machine.need, lot.w * by, counter);

    return { ...lot, stall, d: stall.d, w: stall.w } satisfies Sized;
  });
};

/** Shelves for `count` pieces, `tiers` of them deep. */
export const rackFor = (count: number, tiers: number) => {
  const columns = clamp(Math.ceil(count / tiers), 4, 8);
  const high = Math.max(1, Math.ceil(count / (columns * tiers)));

  return { columns, high, w: columns * SLOT + 0.42 };
};

/** What stands by the road, before it has a place. */
export interface Strip {
  readonly board: ReturnType<typeof rackFor> | null;
  readonly least: number;
  readonly shelves: ReturnType<typeof rackFor>;
}

export const SCALE = { d: 1, w: 1.2 };
export const SLIPS = { d: 0.4, w: 1.5 };

const stripFor = ({ hasBoard, parcels }: Scene) => {
  const at = (stop: string) =>
    parcels.filter((parcel) => parcel.at === stop).length;

  const board = hasBoard ? rackFor(at("board"), 2) : null;
  const shelves = rackFor(at("pull-request"), 3);

  return {
    board,
    shelves,
    least:
      (board === null ? 0 : board.w + APART + 0.4) +
      shelves.w +
      SCALE.w +
      SLIPS.w +
      APART * 2 +
      MARGIN * 2,
  } satisfies Strip;
};

/** A town in rows, and how large it would be drawn. */
export interface Draft {
  readonly across: number;
  readonly rows: readonly (readonly Sized[])[];
  readonly score: number;
  readonly small: readonly Sized[];
}

const isNarrow = (ratio: number) => ratio < NARROW;

const scaleOf = (
  { lens, tall }: Terms,
  [w, d]: readonly [number, number],
  ratio: number
) => {
  const yaw = Math.abs(isNarrow(ratio) ? lens.narrow : lens.yaw);
  const across = w * Math.cos(yaw) + d * Math.sin(yaw);

  const high =
    (w * Math.sin(yaw) + d * Math.cos(yaw)) * Math.sin(lens.pitch) +
    tall * Math.cos(lens.pitch);

  return Math.min(ratio / across, 1 / high);
};

const drafted = (
  site: Terms,
  all: readonly Sized[],
  strip: Strip,
  { count, stays, view }: { count: number; stays: boolean; view: number }
) => {
  const { counter, lane } = sizesFor(site, all.length);
  const small = stays ? all.filter(({ stall }) => stall === null) : [];
  const large = stays ? all.filter(({ stall }) => stall !== null) : all;
  const rows = balanced(large, count);
  const besides = add(small.map(({ w }) => w + APART));

  const across = Math.max(
    strip.least + besides + (rows.length === 0 ? 2 : 0),
    ...rows.map((row) => wideOf(row) + MARGIN * 2)
  );

  const wide = rows.map((row) => widened(row, across - MARGIN * 2, counter));

  const deep =
    rows.length === 0
      ? LONE
      : TOP + add(wide.map((row) => Math.max(...row.map(({ d }) => d)) + lane));

  return {
    across,
    small,
    rows: wide,
    score: scaleOf(site, [across, deep + STRIP + ROAD_WIDE], view),
  } satisfies Draft;
};

/**
 * The town that is drawn the largest in a view of `view`, wide over high, and what stands by its
 * road. One with as many `rows` as before is as good as one a little larger.
 */
export const bestDraft = (
  site: Terms,
  scene: Scene,
  machines: readonly Machine[],
  { rows, view }: { readonly rows: number | null; readonly view: number }
) => {
  const strip = stripFor(scene);
  const { counter } = sizesFor(site, machines.length);
  const small = machines.filter(({ standing }) => standing !== "open").length;
  const mayStay = small <= FEW_SMALL;
  const isEither = mayStay && isNarrow(view) && small > 0;
  const most = clamp(machines.length, 1, MOST_ROWS);
  const start = machines.map((machine) => sized(machine, 1, counter));
  let draft = drafted(site, start, strip, { count: 1, stays: mayStay, view });
  let score = 0;

  for (const ratio of RATIOS) {
    const all = machines.map((machine) => sized(machine, ratio, counter));

    for (const stays of isEither ? [true, false] : [mayStay]) {
      for (let count = 1; count <= most; count += 1) {
        const next = drafted(site, all, strip, { count, stays, view });
        const own = next.score * (next.rows.length === rows ? KEEPS : 1);

        if (own > score) {
          draft = next;
          score = own;
        }
      }
    }
  }

  return { draft, strip };
};
