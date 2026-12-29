import type {
  Anchor,
  Box,
  Place,
  Scene,
  Seats,
  Sight,
  Stand,
  Vec3,
} from "@/world/engine/types";
import { bestDraft } from "@/world/hq/draft";
import type { Floor, Sized } from "@/world/hq/draft";
import {
  BACK,
  BESIDE,
  COUNTER,
  COVER,
  DEEP,
  FLANK,
  PAVEMENT,
  roofOf,
  SLAB,
  STOREYS,
  STREET,
} from "@/world/hq/house";
import type { House, Storey, Wing } from "@/world/hq/house";
import { groundIn, wayIn } from "@/world/hq/way";
import { rackFor } from "@/world/town/drafts";
import { BENCH_ROW, EDGE, REST, SEAT } from "@/world/town/lots";
import { plate } from "@/world/town/places";
import {
  lotAt,
  NO_SEATS,
  seatsIn,
  standOf,
  stillHolds,
} from "@/world/town/plan";
import type { Patch, Rack, Tiers } from "@/world/town/plan";

const { PI } = Math;
const GAP = 0.35;
const DOOR = 1.9;
const GLASS = { d: 0.9, w: 1.05 };
const EMPTY = 4.1;
const LANE = 0.02;
const TO_RAILING = 0.42;

/** The heights where work lies: in the post room, and on the long table. */
export const TIERS = {
  board: [
    [0.96, -0.24],
    [0.5, 0.24],
  ],
  table: [
    [0.76, -0.25],
    [0.76, 0.24],
  ],
} as const satisfies Record<string, Tiers>;

/** The sign on the roof. */
export const signOf = ({ inner, tall }: Pick<House, "inner" | "tall">) => {
  const wide = Math.min(8.6, inner.w * 0.72);
  const high = wide / 6;

  return {
    high,
    wide,
    x: inner.x + inner.w * 0.44,
    y: tall + 0.3 + high / 2,
    z: BACK + COVER - 0.35,
  };
};

/** Between which heights the lift goes. */
export const liftFrom = ({ storeys }: Pick<House, "storeys">) => {
  const top = storeys[0]?.y ?? 0;

  return { low: storeys.length > 1 ? top - STOREYS.rise : 0, top };
};

const freeIn = ({ stall, w }: Sized, x: number) => {
  const { benches, fronts, rests } = stall;

  const sides = benches.map(({ seats, x: middle }) => {
    const half = (seats * SEAT) / 2 + 0.1;

    return [middle - half, middle + half] as const;
  });

  return {
    left: [x + 0.95, x + Math.min(...sides.map(([from]) => from))],
    right: [x + Math.max(...sides.map(([, until]) => until)), x + w - 0.8],
    terrace: [x + EDGE + rests * REST + 0.4, x + w - EDGE - fronts * SEAT],
  } satisfies Wing["free"];
};

const wingAt = (
  sized: Sized,
  { d, rows, zone }: Floor,
  { x, y, z }: { x: number; y: number; z: number }
) => {
  const { machine, part, stall, w } = sized;
  const isOpen = machine.standing === "open";
  const even = { ...stall, rows, zone };
  const seats = isOpen ? seatsIn(even, y, [x, z + COUNTER]) : NO_SEATS;

  return {
    seats: {
      ...seats,
      front: seats.front.map((seat) => ({ ...seat, z: seat.z + TO_RAILING })),
      rest: seats.rest.map((seat) => ({ ...seat, z: seat.z + TO_RAILING })),
    } satisfies Seats,
    wing: {
      ...lotAt({ d, machine, w, stall: isOpen ? even : null }, x, z, COUNTER),
      part,
      y,
      free: freeIn(sized, x),
      terrace: COUNTER + rows * BENCH_ROW,
    } satisfies Wing,
  };
};

const joined = (one: Seats, other: Seats) =>
  ({
    bench: [...one.bench, ...other.bench],
    front: [...one.front, ...other.front],
    rest: [...one.rest, ...other.rest],
  }) satisfies Seats;

const NOBODY: Floor = { d: EMPTY, rows: 1, tenants: [], zone: 1 };

const stacked = (drafted: readonly Floor[]) => {
  const floors = drafted.length === 0 ? [NOBODY] : drafted;
  const seats = new Map<string, Seats>();
  let z = BACK;

  const storeys = floors.map((floor, index) => {
    const y = STOREYS.first + (floors.length - 1 - index) * STOREYS.rise;
    let x: number = FLANK.left;

    const wings = floor.tenants.map((sized) => {
      const { seats: own, wing } = wingAt(sized, floor, { x, y, z });
      const { name } = wing.room;

      seats.set(name, joined(seats.get(name) ?? NO_SEATS, own));
      x += wing.w;

      return wing;
    });

    const storey = {
      wings,
      y,
      z,
      d: floor.d,
      lane: z + COUNTER + floor.rows * BENCH_ROW + LANE,
    } satisfies Storey;

    z += floor.d - COVER;

    return storey;
  });

  return { front: z + COVER, seats, storeys };
};

const overWing = ({ d, w, x, y, z }: Wing) =>
  [
    { at: [x + 0.5, y + 1.15, z + d - 0.5] },
    { at: [x + w - 0.3, y + 1.15, z + d - 0.5] },
    { at: [x + w * 0.6, y - SLAB, z + d], isFoot: true },
    { at: [x + w / 2, y + 1.9, z + 0.4] },
  ] satisfies readonly Anchor[];

const boxOf = ({ d, w, x, y, z }: Wing) =>
  ({
    max: [x + w, y + 1.5, z + d + 0.1],
    min: [x, y - SLAB, z],
  }) satisfies Box;

const around = (boxes: readonly Box[]) => {
  const reach = (side: "max" | "min", axis: 0 | 1 | 2) =>
    Math[side](...boxes.map((box) => box[side][axis]));

  return {
    max: [reach("max", 0), reach("max", 1), reach("max", 2)],
    min: [reach("min", 0), reach("min", 1), reach("min", 2)],
  } satisfies Box;
};

const machinePlaces = (wings: readonly Wing[]) =>
  [...Map.groupBy(wings, ({ room }) => room.name)].map(
    ([name, own]) =>
      ({
        anchors: own.flatMap(overWing),
        box: around(own.map(boxOf)),
        id: `machine:${name}`,
      }) satisfies Place
  );

const stationBox = ({ d, w, x, z }: Patch, high: number) =>
  ({
    max: [x + w / 2 + 0.2, high, z + d / 2 + 0.3],
    min: [x - w / 2 - 0.2, 0, z - d / 2],
  }) satisfies Box;

const placesOf = ({ bay, board, d, scale, shelves, storeys }: House) => {
  const from = scale.x - scale.w / 2;
  const until = shelves.x + shelves.w / 2;

  return [
    ...machinePlaces(storeys.flatMap(({ wings }) => wings)),
    ...(board === null
      ? []
      : [
          {
            anchors: [
              { at: [board.x, 0, d + 0.3], isFoot: true },
              { at: [board.x - 0.6, 0, d + 0.3], isFoot: true },
              { at: [board.x, STREET.high, d] },
            ],
            box: stationBox(board, STREET.high),
            id: "board",
          } satisfies Place,
        ]),
    {
      anchors: [
        { at: [bay.x, 0, bay.z + 0.5], isFoot: true },
        { at: [bay.x + 0.3, 2.2, bay.z] },
      ],
      box: stationBox(bay, 1.9),
      id: "merged",
    },
    {
      anchors: [
        { at: [shelves.x, 0, d + 0.3], isFoot: true },
        { at: [from + 0.5, 0, d + 0.3], isFoot: true },
        { at: [until - 0.4, 0, d + 0.3], isFoot: true },
        { at: [shelves.x, STREET.high, d] },
      ],
      box: stationBox(
        { ...shelves, w: until - from, x: (from + until) / 2 },
        STREET.high
      ),
      id: "pull-request",
    },
  ] satisfies readonly Place[];
};

const nameOf = ({ d, w, x, y, z }: Wing) =>
  plate([x + w / 2, y - SLAB / 2, z + d], {
    high: 0.6,
    wide: Math.min(w - 0.3, 4.4),
  });

const signsOf = (house: House) => {
  const { d, shelves, storeys } = house;
  const sign = signOf(house);

  return [
    plate([sign.x, sign.y, sign.z], sign),
    ...storeys.flatMap(({ wings }) => wings.map(nameOf)),
    plate([shelves.x, STREET.high + STREET.beam / 2, d], {
      high: STREET.beam,
      wide: 2.4,
    }),
  ] satisfies readonly Box[];
};

const sightsOf = (house: House) => {
  const { lift } = house;
  const sign = signOf(house);
  const { low, top } = liftFrom(house);

  return [
    {
      box: plate([sign.x, sign.y - 0.6, sign.z], {
        high: sign.high + 2.4,
        wide: sign.wide + 0.8,
      }),
      id: "sign",
    },
    {
      box: {
        max: [lift.x + 1.5, top + 2.1, lift.z + 0.72],
        min: [lift.x - 1.5, low + 0.06, lift.z - 0.52],
      },
      id: "pet",
    },
  ] satisfies readonly Sight[];
};

const hullOf = (house: House) => {
  const { d, inner, lift, tall, w } = house;
  const deep = d + PAVEMENT;
  const { high, wide, x, y, z } = signOf(house);
  const right = inner.x + inner.w;

  return [
    [0.1, DEEP, deep],
    [w - 0.1, DEEP, deep],
    [0.2, tall - STOREYS.rise, BACK + 2],
    [inner.x, tall, BACK],
    [right, tall, BACK],
    [x - wide / 2, y + high / 2, z],
    [x + wide / 2, y + high / 2, z],
    [lift.x + lift.w / 2, tall + 0.9, lift.z],
  ] satisfies readonly Vec3[];
};

const stationsIn = (
  inner: { readonly w: number; readonly x: number },
  front: number,
  { board, shelves }: ReturnType<typeof racksFor>
) => {
  const right = inner.x + inner.w;

  const table = {
    ...shelves,
    d: 1.05,
    x: right - GAP - shelves.w / 2,
    z: front - 0.86,
  } satisfies Rack;

  const scale = {
    ...GLASS,
    x: table.x - table.w / 2 - 0.08 - GLASS.w / 2,
    z: front - 0.86,
  } satisfies Patch;

  const post =
    board === null
      ? null
      : ({
          ...board,
          d: 1.1,
          x: inner.x + GAP + board.w / 2,
          z: front - 0.86,
        } satisfies Rack);

  const from = post === null ? inner.x : post.x + post.w / 2;
  const until = scale.x - scale.w / 2;

  const bay = {
    d: 1.1,
    w: 1.1,
    x: right + BESIDE.tube,
    z: front + 0.72,
  } satisfies Patch;

  return {
    bay,
    scale,
    board: post,
    entrance: {
      d: 0.4,
      w: DOOR,
      x: (from + until) / 2,
      z: front - 0.5,
    } satisfies Patch,
    shelves: table,
    slips: { d: 0.2, w: 1.1, x: bay.x, z: bay.z - 0.5 } satisfies Patch,
  };
};

const racksFor = ({ hasBoard, parcels }: Scene) => {
  const at = (stop: string) =>
    parcels.filter((parcel) => parcel.at === stop).length;

  const board = hasBoard ? rackFor(at("board"), TIERS.board.length) : null;
  const shelves = rackFor(at("pull-request"), TIERS.table.length);

  return {
    board,
    shelves,
    least:
      (board === null ? 0 : board.w + GAP) +
      DOOR +
      0.5 +
      GLASS.w +
      shelves.w +
      GAP,
  };
};

const floorsKept = ({ rooms }: Scene, before: House | null) => {
  const had = new Set(before?.lots.map(({ room }) => room.name));

  return before !== null && had.size === rooms.length ? before.rows : null;
};

const freshFor = (scene: Scene, view: number, before: House | null) => {
  const racks = racksFor(scene);

  const { across, floors } = bestDraft(scene, {
    view,
    floors: floorsKept(scene, before),
    least: racks.least,
  });

  const { front, seats, storeys } = stacked(floors);

  const inner = {
    w: across - FLANK.left - FLANK.right,
    x: FLANK.left,
  };

  const stations = stationsIn(inner, front, racks);
  const { bay, board, entrance, scale, shelves } = stations;

  const bring = { x: scale.x, y: 0, yaw: PI, z: front + 0.42 };
  const load = { x: bay.x - 0.86, y: 0, yaw: PI / 2, z: bay.z + 0.1 };

  const house = {
    ...stations,
    inner,
    seats,
    storeys,
    d: front,
    door: { x: entrance.x, y: 0, yaw: 0, z: front + 0.1 },
    ground: groundIn(storeys, front),
    hull: [],
    lanes: storeys.map(({ lane }) => lane),
    lift: {
      d: 1.35,
      w: 1.35,
      x: inner.x + inner.w + BESIDE.lift,
      z: BACK + 0.3,
    },
    lots: storeys.flatMap(({ wings }) => wings),
    places: [],
    road: { w: across, d: PAVEMENT, x: across / 2, z: front + PAVEMENT / 2 },
    rows: floors.length,
    sights: [],
    signs: [],
    stands: {
      board:
        board === null
          ? null
          : ({
              ...standOf(board, TIERS.board, bring),
              fetch: { x: board.x + 0.3, y: 0, yaw: PI, z: front + 0.42 },
            } satisfies Stand),
      merged: { bring: load, fetch: load, slots: [] },
      "pull-request": {
        ...standOf(shelves, TIERS.table, bring),
        fetch: { x: shelves.x + 0.3, y: 0, yaw: PI, z: front + 0.42 },
      },
    },
    tall: roofOf(storeys.length),
    w: across,
    way: (from, to) => wayIn({ d: front, storeys }, from, to),
  } satisfies House;

  return {
    ...house,
    hull: hullOf(house),
    places: placesOf(house),
    sights: sightsOf(house),
    signs: signsOf(house),
  } satisfies House;
};

/**
 * Lays out the house so that it fills a view of `ratio`, wide over high, as well as it can. It stays as it
 * was `before` while everybody has a place in it, and close to that where they do not.
 */
export const planHouse = (scene: Scene, ratio: number, before: House | null) =>
  before !== null && stillHolds(scene, before)
    ? before
    : freshFor(scene, ratio, before);
