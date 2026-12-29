import { smooth } from "@/world/engine/motion";
import { holds } from "@/world/engine/seating";
import type {
  Anchor,
  Box,
  Layout,
  Place,
  Pose,
  Room,
  Scene,
  Seat,
  Seats,
  Stand,
  Vec3,
} from "@/world/engine/types";
import {
  add,
  APART,
  bestDraft,
  LONE,
  MARGIN,
  ROAD_WIDE,
  SCALE,
  sizesFor,
  SLIPS,
  SLOT,
  STRIP,
  TOP,
} from "@/world/market/drafts";
import type { Draft, Machine, Sized, Strip } from "@/world/market/drafts";
import {
  BENCH_ROW,
  EDGE,
  frontRow,
  needOf,
  REST,
  SEAT,
  standingOf,
} from "@/world/market/lots";
import type { Stall } from "@/world/market/lots";
import { wayIn } from "@/world/market/way";
import type { Street, Yard } from "@/world/market/way";

/** How high the floor of a stall is, how far the road lies under the paving, and how deep the block goes. */
export const FLOOR = 0.2;
export const ROAD = -0.34;
export const DEEP = -1.05;

const SPARE = 3;

export interface Bench {
  readonly host: string | null;
  readonly w: number;
  readonly x: number;
  readonly z: number;
}

/** A piece of the ground by its middle. */
export interface Patch {
  readonly d: number;
  readonly w: number;
  readonly x: number;
  readonly z: number;
}

/** The lot of one machine. `x` and `z` are its back left corner. */
export interface Lot {
  readonly at: number;
  readonly benches: readonly Bench[];
  readonly counter: number;
  readonly d: number;
  readonly mat: Patch | null;
  readonly room: Room;
  readonly standing: Room["kind"];
  readonly w: number;
  readonly x: number;
  readonly z: number;
}

/** Shelves by the road, with how many places each has side by side, and how many lie on one another. */
export interface Rack extends Patch {
  readonly columns: number;
  readonly high: number;
}

export interface Market extends Layout {
  /** The shelves of the Board, or null where no machine has one. */
  readonly board: Rack | null;
  /** Where the tuk-tuk waits. */
  readonly bay: Patch;
  readonly d: number;
  readonly lanes: readonly number[];
  readonly lots: readonly Lot[];
  readonly road: Patch;
  /** How many rows of stalls there are. */
  readonly rows: number;
  /** The scale, and the shelves beside it. */
  readonly scale: Patch;
  readonly shelves: Rack;
  /** Where the slips of what is merged hang. */
  readonly slips: Patch;
  readonly w: number;
}

const seat = (x: number, z: number, y: number, host: string | null = null) =>
  ({ host, x, y, z, yaw: 0 }) satisfies Seat;

const NO_SEATS: Seats = { bench: [], front: [], rest: [] };

const between = (count: number, step: number) =>
  Array.from({ length: count }, (_, index) => (index - (count - 1) / 2) * step);

const seatsIn = (stall: Stall, x: number, z: number) => {
  const front = z + stall.rows * BENCH_ROW;

  const bench = stall.benches.flatMap(({ host, row, seats, x: middle }) =>
    between(seats, SEAT).map((off) =>
      seat(x + middle + off, z + row * BENCH_ROW + 0.5, FLOOR, host)
    )
  );

  const zone = Array.from(
    { length: stall.zone },
    (_, row) => front + frontRow(row)
  );

  return {
    bench,
    front: zone.flatMap((at, row) =>
      Array.from({ length: stall.fronts }, (_, index) =>
        seat(
          x + stall.w - EDGE - (index + 0.5) * SEAT - (row % 2) * 0.2,
          at,
          FLOOR
        )
      )
    ),
    rest: zone.flatMap((at, row) =>
      Array.from({ length: stall.rests }, (_, index) =>
        seat(
          x + EDGE + 0.1 + (index + 0.5) * REST + (row % 2) * 0.1,
          at - 0.12,
          FLOOR + 0.03
        )
      )
    ),
  } satisfies Seats;
};

const matIn = ({ rests, rows, zone }: Stall, x: number, z: number) => {
  const first = z + rows * BENCH_ROW + frontRow(0);
  const last = z + rows * BENCH_ROW + frontRow(zone - 1);

  return {
    d: last - first + 1.02,
    w: rests * REST + 0.2,
    x: x + EDGE + 0.1 + (rests * REST) / 2,
    z: (first + last) / 2 - 0.1,
  } satisfies Patch;
};

const lotAt = (
  { d, machine, stall, w }: Sized,
  x: number,
  z: number,
  counter: number
) => {
  const { at, room, standing } = machine;
  const from = z + counter;

  return {
    at,
    counter,
    d,
    room,
    standing,
    w,
    x,
    z,
    benches: (stall?.benches ?? []).map(({ host, row, seats, x: middle }) => ({
      host,
      w: seats * SEAT - 0.1,
      x: x + middle,
      z: from + row * BENCH_ROW + 1.08,
    })),
    mat: stall === null ? null : matIn(stall, x, from),
  } satisfies Lot;
};

interface Laid {
  readonly lots: Lot[];
  readonly seats: Map<string, Seats>;
  readonly streets: Street[];
  readonly yards: Yard[];
}

const put = (laid: Laid, lot: Sized, counter: number, x: number, z: number) => {
  const { machine, stall } = lot;

  laid.lots.push(lotAt(lot, x, z, counter));
  laid.seats.set(
    machine.room.name,
    stall === null ? NO_SEATS : seatsIn(stall, x, z + counter)
  );

  if (stall !== null) {
    laid.yards.push({
      x,
      z,
      d: lot.d,
      w: lot.w,
      zone: z + counter + stall.rows * BENCH_ROW,
    });
  }
};

const layRows = (
  laid: Laid,
  { across, rows }: Draft,
  { counter, lane }: { counter: number; lane: number }
) => {
  let z = TOP;

  for (const row of rows) {
    const deep = Math.max(...row.map(({ d }) => d));
    const spare = across - MARGIN * 2 - add(row.map(({ w }) => w));
    const gap = row.length > 1 ? spare / (row.length - 1) : 0;
    const passes = [MARGIN / 2, across - MARGIN / 2];
    let x = row.length > 1 ? MARGIN : MARGIN + spare / 2;

    for (const lot of row) {
      put(laid, lot, counter, x, z + deep - lot.d);
      x += lot.w + gap;
      passes.push(x - gap / 2);
    }

    z += deep + lane;
    laid.streets.push({ passes, z: z - lane / 2 });
  }

  if (rows.length === 0) {
    z = LONE;
    laid.streets.push({ passes: null, z: LONE - 0.6 });
  }

  return z;
};

const rackSlots = (
  { columns, high, x, z }: Rack,
  tiers: readonly (readonly [number, number])[]
) =>
  Array.from({ length: high }, (_, layer) =>
    tiers.flatMap(([y, off]) =>
      between(columns, SLOT).map(
        (across) =>
          ({
            x: x + across,
            y: y + layer * 0.27,
            yaw: 0,
            z: z + off,
          }) satisfies Pose
      )
    )
  ).flat();

/** The shelves of the Board and of the pull requests, each by how high it is and how far to the front. */
export const TIERS = {
  board: [
    [1.12, -0.12],
    [0.62, 0.34],
  ],
  shelves: [
    [1.62, -0.42],
    [1.12, -0.02],
    [0.62, 0.42],
  ],
} as const;

const strips = (
  laid: Laid,
  { across, small }: Draft,
  strip: Strip,
  { counter, z }: { counter: number; z: number }
) => {
  const middle = z + 1.15;
  const right = across - MARGIN;

  const slips = {
    ...SLIPS,
    x: right - SLIPS.w / 2,
    z: middle + 0.1,
  } satisfies Patch;

  const scale = {
    ...SCALE,
    x: slips.x - SLIPS.w / 2 - APART - SCALE.w / 2,
    z: middle + 0.12,
  } satisfies Patch;

  const shelves = {
    ...strip.shelves,
    d: 1.7,
    x: scale.x - SCALE.w / 2 - 0.12 - strip.shelves.w / 2,
    z: middle,
  } satisfies Rack;

  const board =
    strip.board === null
      ? null
      : ({
          ...strip.board,
          d: 1.5,
          x: MARGIN + strip.board.w / 2,
          z: middle,
        } satisfies Rack);

  const from = board === null ? MARGIN : board.x + board.w / 2 + 0.45;
  const until = shelves.x - shelves.w / 2 - 0.2;

  const gap = Math.max(
    0.15,
    (until - from - add(small.map(({ w }) => w))) / (small.length + 1)
  );

  const passes = [MARGIN / 2, from - 0.1, until, across - MARGIN / 2];
  let x = from + gap;

  for (const lot of small) {
    put(laid, lot, counter, x, z - 0.05);
    x += lot.w + gap;
    passes.push(x - gap / 2);
  }

  laid.streets.push({ passes, z: z + STRIP - 0.12 });

  return { board, scale, shelves, slips };
};

const standOf = (
  rack: Rack,
  tiers: readonly (readonly [number, number])[],
  bring: Pose
) =>
  ({
    bring,
    fetch: { x: rack.x + 0.3, y: 0, yaw: Math.PI, z: rack.z + 1.22 },
    slots: rackSlots(rack, tiers),
  }) satisfies Stand;

const round = ({ d, w, x, z }: Patch, high: number, y = 0) =>
  ({
    max: [x + w / 2 + 0.4, high, z + d / 2 + 0.6],
    min: [x - w / 2 - 0.4, y, z - d / 2 - 0.4],
  }) satisfies Box;

const anchorsOf = ({ d, standing, w, x, z }: Lot) => {
  const middle = x + w / 2;

  return standing === "open"
    ? ([
        { at: [middle, 3.76, z + 1.95] },
        { at: [x + 0.25, 2.5, z + 1.3] },
        { at: [x + w - 0.25, 2.5, z + 1.3] },
      ] satisfies readonly Anchor[])
    : ([
        { at: [middle, 2.12, z + 0.5] },
        { at: [middle, 0, z + d - 0.1], isFoot: true },
      ] satisfies readonly Anchor[]);
};

const placesOf = (
  lots: readonly Lot[],
  {
    bay,
    board,
    scale,
    shelves,
    slips,
  }: Pick<Market, "bay" | "board" | "scale" | "shelves" | "slips">
) => {
  const machines = lots.map(
    (lot) =>
      ({
        anchors: anchorsOf(lot),
        box: {
          max: [
            lot.x + lot.w,
            lot.standing === "open" ? 3.5 : 2,
            lot.z + lot.d + 0.5,
          ],
          min: [lot.x, 0, lot.z - 0.2],
        },
        id: `machine:${lot.room.name}`,
      }) satisfies Place
  );

  const wide = {
    ...shelves,
    w: scale.x + scale.w / 2 - shelves.x + shelves.w / 2,
    x: (scale.x + scale.w / 2 + shelves.x - shelves.w / 2) / 2,
  };

  return [
    ...machines,
    ...(board === null
      ? []
      : [
          {
            anchors: [
              { at: [board.x - 0.5, 2.24, board.z - 0.3] },
              { at: [board.x - 0.6, 0.1, board.z + 0.75], isFoot: true },
            ],
            box: round(board, 2),
            id: "board",
          } satisfies Place,
        ]),
    {
      anchors: [
        { at: [slips.x, 2.02, slips.z] },
        { at: [bay.x + 0.4, ROAD, bay.z + 0.8], isFoot: true },
      ],
      box: {
        max: [
          Math.max(bay.x + bay.w / 2, slips.x + slips.w / 2) + 0.3,
          2,
          bay.z + bay.d / 2,
        ],
        min: [
          Math.min(bay.x - bay.w / 2, slips.x - slips.w / 2),
          ROAD,
          slips.z - 0.4,
        ],
      },
      id: "merged",
    } satisfies Place,
    {
      anchors: [
        { at: [scale.x, 1.85, scale.z] },
        { at: [shelves.x, 2.66, shelves.z - 0.6] },
        {
          at: [shelves.x - shelves.w / 2, 0, shelves.z + shelves.d / 2],
          isFoot: true,
        },
        { at: [shelves.x, 0, shelves.z + shelves.d / 2], isFoot: true },
      ],
      box: round(wide, 2.4),
      id: "pull-request",
    } satisfies Place,
  ];
};

const RAMP = 1.7;

const roadHeight = (w: number, x: number) => {
  const off = Math.max(0, -x, x - w);

  return Math.max(DEEP, ROAD - (off / RAMP) * (ROAD - DEEP));
};

const groundOf =
  (d: number, w: number, yards: readonly Yard[]) => (x: number, z: number) => {
    if (z > d + 0.02) {
      return roadHeight(w, x);
    }

    let high = 0;

    for (const yard of yards) {
      const inside = Math.min(
        x - yard.x,
        yard.x + yard.w - x,
        yard.z + yard.d - z
      );

      if (inside > -0.2 && z > yard.z - 0.2) {
        high = Math.max(high, FLOOR * smooth(-0.2, 0.1, inside));
      }
    }

    return high;
  };

const machinesOf = ({ folks, rooms }: Scene) => {
  const by = Map.groupBy(folks, ({ machine }) => machine);

  return rooms.map((room, at) => {
    const own = by.get(room.name) ?? [];

    return {
      at,
      room,
      folks: own,
      need: needOf(own),
      standing: standingOf(room, own),
    } satisfies Machine;
  });
};

const fresh = (scene: Scene, view: number, before: Market | null) => {
  const machines = machinesOf(scene);
  const sizes = sizesFor(machines.length);

  const { draft, strip } = bestDraft(
    scene,
    machines,
    view,
    before?.rows ?? null
  );

  const laid: Laid = { lots: [], seats: new Map(), streets: [], yards: [] };
  const z = layRows(laid, draft, sizes);
  const w = draft.across;
  const parts = strips(laid, draft, strip, { counter: sizes.counter, z });
  const d = z + STRIP;

  const road = {
    w,
    d: ROAD_WIDE,
    x: w / 2,
    z: d + ROAD_WIDE / 2,
  } satisfies Patch;

  const bay = { d: 2, w: 3.4, x: w - 3.2, z: road.z } satisfies Patch;
  const deep = d + ROAD_WIDE;
  const { board, scale, shelves, slips } = parts;
  const { lots, seats, yards } = laid;
  const lanes = laid.streets.map((street) => street.z);

  const streets = [
    ...laid.streets,
    { passes: null, z: road.z },
  ] satisfies readonly Street[];

  const bring = { x: scale.x, y: 0, yaw: Math.PI, z: scale.z + 1.05 };
  const load = { x: bay.x - 2.1, y: ROAD, yaw: Math.PI / 2, z: bay.z - 0.1 };

  const hull = [
    [0, 0, 0],
    [w, 0.6, 0],
    [0, DEEP, deep],
    [w + 0.5, DEEP, deep],
    [0, DEEP, 0],
    [w * 0.16, 4.5, 0.3],
    [w * 0.66, 4.4, 0.3],
    [w - 0.4, 4.9, 0.4],
    [-1.4, DEEP, deep - 0.4],
  ] satisfies readonly Vec3[];

  return {
    bay,
    board,
    d,
    hull,
    lanes,
    lots,
    road,
    scale,
    seats,
    shelves,
    slips,
    w,
    door: { x: -0.4, y: roadHeight(w, -0.4), yaw: Math.PI / 2, z: road.z },
    ground: groundOf(d, w, yards),
    places: placesOf(lots, { bay, board, scale, shelves, slips }),
    rows: draft.rows.length,
    signs: signsOf(lots, { bay, board, shelves, slips, w }),
    stands: {
      board: board === null ? null : standOf(board, TIERS.board, bring),
      merged: { bring: load, fetch: load, slots: [] },
      "pull-request": standOf(shelves, TIERS.shelves, bring),
    },
    way: (from, to) => wayIn({ streets, yards }, from, to),
  } satisfies Market;
};

const SIGN = { high: 0.78, lift: 0.72, wide: 3.6 };

const plate = (
  [x, y, z]: Vec3,
  { high, wide }: { readonly high: number; readonly wide: number }
) =>
  ({
    max: [x + wide / 2, y + high / 2, z],
    min: [x - wide / 2, y - high / 2, z],
  }) satisfies Box;

const lotSign = ({ counter, d, standing, w, x, z }: Lot) => {
  const middle = x + w / 2;

  return standing === "open"
    ? plate([middle, 2.62 + SIGN.lift, z + counter + 0.2], {
        high: SIGN.high,
        wide: Math.min(w, SIGN.wide),
      })
    : plate([middle, 1.7, z + d / 2 - 0.7], { high: 0.6, wide: 1.8 });
};

/** Where the name of the whole market hangs, over the back of it. */
export const gateOf = (w: number) => {
  const wide = Math.min(8.2, w * 0.56);

  return { wide, high: wide / 5.4, x: w * 0.4, y: 3.75, z: 0.3 };
};

const signsOf = (
  lots: readonly Lot[],
  {
    bay,
    board,
    shelves,
    slips,
    w,
  }: Pick<Market, "bay" | "board" | "shelves" | "slips" | "w">
) => {
  const gate = gateOf(w);

  return [
    ...lots.map(lotSign),
    plate([gate.x, gate.y, gate.z], gate),
    ...(board === null
      ? []
      : [
          plate([board.x, 1.86, board.z - 0.3], {
            high: 0.75,
            wide: Math.min(board.w, 2.3),
          }),
        ]),
    plate([shelves.x, 2.28, shelves.z - 0.6], {
      high: 0.7,
      wide: Math.min(shelves.w, 2.6),
    }),
    plate([slips.x, 1.5, slips.z], { high: 1, wide: slips.w }),
    plate([bay.x, ROAD + 1.1, bay.z + 0.4], { high: 1.8, wide: 3.1 }),
  ];
};

const seatsLeft = (market: Market) => {
  let all = 0;

  for (const { bench, front, rest } of market.seats.values()) {
    all += bench.length + front.length + rest.length;
  }

  return all;
};

const stillHolds = (scene: Scene, market: Market) => {
  const by = Map.groupBy(scene.folks, ({ machine }) => machine);

  const lies = (stop: "board" | "pull-request") =>
    scene.parcels.filter(({ at }) => at === stop).length <=
    (market.stands[stop]?.slots.length ?? 0);

  const isSame =
    scene.rooms.length === market.lots.length &&
    scene.hasBoard === (market.board !== null) &&
    lies("board") &&
    lies("pull-request");

  const byName = new Map(market.lots.map((lot) => [lot.room.name, lot]));

  return (
    isSame &&
    seatsLeft(market) <= scene.folks.length * SPARE + scene.rooms.length * 6 &&
    scene.rooms.every((room) => {
      const own = by.get(room.name) ?? [];

      return (
        byName.get(room.name)?.standing === standingOf(room, own) &&
        holds(market.seats.get(room.name), own)
      );
    })
  );
};

/**
 * Lays the market out so that it fills a view of `ratio`, wide over high, as well as it can. It stays
 * as it was `before` while everybody has a place in it, and close to that where they do not.
 */
export const planOf = (scene: Scene, ratio: number, before: Market | null) =>
  before !== null && stillHolds(scene, before)
    ? before
    : fresh(scene, ratio, before);
