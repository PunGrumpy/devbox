import { coloursFor } from "@/world/colours";
import type {
  Box,
  Place,
  Pose,
  Scene,
  Seats,
  Sight,
  Vec2,
  Vec3,
} from "@/world/engine/types";
import { DISH_IDS } from "@/world/kitchen/dishes";
import {
  bikeIn,
  DEEP,
  EAVES,
  FRONT,
  LOTS,
  petIn,
  POLE,
  REST,
  restsAt,
  ROWS,
  SIDE,
  STREET,
  TABLE,
  TILL,
  WALL,
  WORK,
} from "@/world/kitchen/floor";
import type { House, Site, Stove, StoveKind } from "@/world/kitchen/floor";
import { waysIn } from "@/world/kitchen/way";
import { LENS } from "@/world/town/lens";
import { lettersOn } from "@/world/town/pen";
import { plate } from "@/world/town/places";
import { isRoomFor, machinesOf } from "@/world/town/plan";
import type { Lot } from "@/world/town/plan";

const { PI } = Math;
const NARROW = 0.9;
const SLIM = 1.5;
const FAR = 13.5;
const TIERS = 4;
const TIER = 0.44;
const BITS = 6;
const LEAST = 6.5;
const EMPTIER = 0.55;
const MOST_APART = 4.6;
const AWAY = 2.5;
const STOCK = 2.4;

const FIRST = [
  [-1, 0],
  [1, 0.5],
  [1, 3.5],
] as const;

/** The board with the name of the house, on the wall at the back. */
export const SIGN = { high: 1.2, wide: 5.6, y: 3.62 } as const;

/** The large bowl of noodles on the wall: how wide it is, how far from its right end, and how high it goes. */
export const BOWL = { high: 2.5, r: 1.6, x: 2.2 } as const;

/** Where the middle of that board is. */
export const signIn = ({ main: { w } }: Site) =>
  [(SIDE.till + w - SIDE.table) / 2, SIGN.y, WALL.d] satisfies Vec3;

const isLarge = (kind: StoveKind) => kind === "open" || kind === "free";

const columnOf = (at: number, across: number) => {
  const column = at % across;

  return Math.floor(at / across) % 2 === 0 ? column : across - 1 - column;
};

const filled = (sizes: readonly number[], first: number, most: number) => {
  const rows: number[][] = [];
  let room = first;

  for (const wide of sizes) {
    const last = rows.at(-1);
    const taken = (last ?? []).reduce((sum, each) => sum + each, 0);

    if (last === undefined || taken + wide > room) {
      room = rows.length === 0 ? first : most;
      rows.push([wide]);
    } else {
      last.push(wide);
    }
  }

  return rows;
};

const inRow = (count: number, [from, until]: Vec2) => {
  const step = Math.min(MOST_APART, (until - from) / count);
  const lead = (until - from - step * count) / 2;

  return Array.from(
    { length: count },
    (_, at) => from + lead + (at + 0.5) * step
  );
};

const restsFor = (count: number, clear: number, until: number) => {
  const from = SIDE.pet + 0.2;
  const roomFrom = (x: number) => Math.floor((until - x) / REST.w);
  const first = Math.min(count, Math.max(0, roomFrom(Math.max(from, clear))));
  const across = Math.max(1, roomFrom(from));
  const rows = Math.ceil((count - first) / across);
  const last = STREET.first + rows * STREET.row;

  return {
    rests: [
      ...inRow(first, [Math.max(from, clear), until]).map((x) => ({
        x,
        z: STREET.first,
      })),
      ...Array.from({ length: rows }, (_, row) =>
        inRow(Math.min(across, count - first - row * across), [
          from,
          until,
        ]).map((x) => ({ x, z: STREET.first + (row + 1) * STREET.row }))
      ).flat(),
    ],
    street: { d: last + STREET.ride + STREET.end, ride: last + STREET.ride },
  };
};

const siteFor = (
  kinds: readonly StoveKind[],
  across: number,
  pieces: number
) => {
  const large = kinds.filter(isLarge).length;
  const small = kinds.length - large;
  const rows = Math.ceil(large / across);
  const isBare = large === 0;

  const until =
    SIDE.till +
    (isBare ? Math.max(2, across) * LOTS.off.w : across * LOTS.open.w);

  const w = until + SIDE.table;
  const front = ROWS.back + (rows - 1) * ROWS.pitch + FRONT[0].z;
  const from = isBare ? SIDE.till : SIDE.pet;

  const low = filled(
    Array.from({ length: small }, () => LOTS.off.w),
    until - from,
    until - SIDE.pet
  );

  const lowAt = (row: number) =>
    (isBare ? ROWS.back + LOTS.off.d / 2 : front + ROWS.rest) + row * ROWS.low;

  const spots = low.flatMap((sizes, row) =>
    sizes.map((wide, at) => ({
      x: (row === 0 ? from : SIDE.pet) + (at + 0.5) * wide,
      z: lowAt(row) - LOTS.off.d / 2,
    }))
  );

  const last = low.length === 0 ? front : lowAt(low.length - 1);
  const edge = low.length === 0 ? ROWS.bare : ROWS.edge;
  const d = Math.max(LEAST, last + edge);
  const end = d - TABLE.off - 0.2;
  const needs = Math.ceil(pieces / (TABLE.columns * TIERS)) * TABLE.step;
  const long = Math.min(end - 0.7, Math.max(TABLE.least, needs + 1.3));

  const cellAt = (at: number) => ({
    x: SIDE.till + (columnOf(at, across) + 0.5) * LOTS.open.w,
    z: ROWS.back + Math.floor(at / across) * ROWS.pitch,
  });

  const { rests, street } = restsFor(
    Math.max(1, large),
    isBare ? 0 : SIDE.pet + (low.at(-1)?.length ?? 0) * LOTS.off.w,
    until + TABLE.off - AWAY
  );

  return {
    site: {
      street,
      main: { d, w },
      path: d - 1.45,
      rests: rests.map(({ x, z }) => ({ x, z: d + z })),
      spare: Array.from(
        { length: isBare ? 0 : rows * across - large },
        (_, at) => cellAt(large + at)
      ).map(({ x, z }) => ({ x, z: z + STOCK })),
      table: { d: long, x: until + TABLE.off, z: end - long / 2 },
    } satisfies Site,
    stoves: [...Array.from({ length: large }, (_, at) => cellAt(at)), ...spots],
  };
};

const hullOf = (site: Site) => {
  const { d, w } = site.main;
  const top = WALL.high + EAVES.high;

  return [
    [-WALL.d, top, 0],
    [w, top, 0],
    [w - BOWL.x - BOWL.r, WALL.high + BOWL.high, 0.2],
    [w - BOWL.x + BOWL.r, WALL.high + BOWL.high, 0.2],
    [POLE.x - 0.8, POLE.high, POLE.z],
    [-WALL.d, WALL.low, d - 2],
    [-WALL.d, DEEP, d],
    [0, DEEP, d + site.street.d],
    [w, 0, 0],
    [w, DEEP, d + site.street.d],
  ] satisfies readonly Vec3[];
};

const sizeIn = (site: Site, ratio: number) => {
  const yaw = ratio < NARROW ? LENS.narrow : LENS.yaw;

  const seen = hullOf(site).map(
    ([x, y, z]) =>
      [
        x * Math.cos(yaw) - z * Math.sin(yaw),
        y * Math.cos(LENS.pitch) -
          (x * Math.sin(yaw) + z * Math.cos(yaw)) * Math.sin(LENS.pitch),
      ] satisfies Vec2
  );

  const [across, up] = [0, 1].map((axis) => {
    const all = seen.map((point) => point[axis] ?? 0);

    return Math.max(...all) - Math.min(...all);
  });

  return Math.min(ratio / (across ?? 1), 1 / (up ?? 1));
};

interface Asked {
  readonly before: House | null;
  readonly names: readonly string[];
  readonly pieces: number;
  readonly ratio: number;
}

const furthest = (
  stoves: readonly { readonly x: number; readonly z: number }[],
  { before, names }: Asked
) =>
  Math.max(
    0,
    ...stoves.map(({ x, z }, at) => {
      const was = before?.stoves.find(({ name }) => name === names[at]);

      return was === undefined ? 0 : Math.hypot(x - was.x, z - was.z);
    })
  );

const laidOut = (kinds: readonly StoveKind[], asked: Asked) => {
  const large = kinds.filter(isLarge).length;

  const all = Array.from(
    { length: Math.max(1, large === 0 ? kinds.length : large) },
    (_, index) => {
      const laid = siteFor(kinds, index + 1, asked.pieces);
      const { d, w } = laid.site.main;

      return {
        ...laid,
        far: Math.max(FAR, furthest(laid.stoves, asked)),
        isDeep: d > w * SLIM,
        size: sizeIn(laid.site, asked.ratio),
      };
    }
  );

  const [best] = all.toSorted(
    (one, other) =>
      one.far - other.far ||
      Number(one.isDeep) - Number(other.isDeep) ||
      other.size - one.size
  );

  return best ?? siteFor(kinds, 1, asked.pieces);
};

const boxAt = (
  { d, w, x, z }: { d: number; w: number; x: number; z: number },
  high: number,
  low = 0
) =>
  ({
    max: [x + w / 2, high, z + d / 2],
    min: [x - w / 2, low, z - d / 2],
  }) satisfies Box;

const slices = ({ max, min }: Box) =>
  Array.from({ length: BITS }, (_, index) => {
    const wide = (max[0] - min[0]) / BITS;

    return {
      max: [min[0] + (index + 1) * wide, max[1], max[2]],
      min: [min[0] + index * wide, min[1], min[2]],
    } satisfies Box;
  });

/** Where the name of a machine is, by the middle of the back of its stove. */
export const NAME = {
  free: [0, 2.36, 0.72],
  off: [0, 0.52, 1.52],
  open: [0, 2.36, 0.72],
  quiet: [0, 0.52, 1.52],
} as const satisfies Record<StoveKind, Vec3>;

const LETTERS = { high: 0.44, wide: 2.3 };

const nameAt = ({ kind, x, z }: Stove) => {
  const [dx, y, dz] = NAME[kind];

  return [x + dx, y, z + dz] satisfies Vec3;
};

const placeOf = (stove: Stove) => {
  const [x, y, z] = nameAt(stove);
  const { d, w } = LOTS[stove.kind];

  return {
    anchors: isLarge(stove.kind)
      ? [0, -1, 1].map((off) => ({ at: [x + off, y + 0.38, z] as const }))
      : [0.3, -0.7, 1].map((off) => ({
          at: [x + off, 0.12, z + 0.3] as const,
          isFoot: true,
        })),
    box: boxAt({ d, w: w - 0.3, x: stove.x, z: stove.z + d / 2 }, 2.2),
    id: `machine:${stove.name}`,
    sign: {
      at: [x, y, z],
      high: lettersOn(stove.name, LETTERS),
      wide: 2.7,
    },
  } satisfies Place;
};

const bikeBox = (site: Site) => {
  const [x, y, z] = bikeIn(site);

  return boxAt({ d: 1, w: 3, x, z }, y + 1.7, DEEP);
};

const stationsOf = (site: Site, hasBoard: boolean) => {
  const { table } = site;
  const [bikeX, , bikeZ] = bikeIn(site);

  return [
    ...(hasBoard
      ? [
          {
            anchors: [
              { at: [TILL.x - 0.4, 0.3, TILL.z + 0.6], isFoot: true },
              { at: [TILL.x + 0.6, 0.3, TILL.z + 0.6], isFoot: true },
              { at: [TILL.x, 2.2, TILL.z] },
            ],
            box: boxAt(
              { d: 2, w: SIDE.till, x: SIDE.till / 2, z: TILL.z },
              2.4
            ),
            id: "board",
          } satisfies Place,
        ]
      : []),
    {
      anchors: [
        {
          at: [table.x + TABLE.w / 2, TABLE.high, table.z - 0.6],
          isFoot: true,
        },
        { at: [table.x, 2.6, table.z] },
        { at: [table.x - 0.2, 0.3, table.z + table.d / 2], isFoot: true },
      ],
      box: boxAt({ ...table, d: table.d + 0.8, w: SIDE.table }, 2),
      id: "pull-request",
    },
    {
      anchors: [
        { at: [bikeX + 0.7, DEEP, bikeZ + 0.5], isFoot: true },
        { at: [bikeX - 0.7, DEEP, bikeZ + 0.5], isFoot: true },
      ],
      box: bikeBox(site),
      id: "merged",
    },
  ] satisfies readonly Place[];
};

const petBox = (site: Site, [w, d]: Vec2, high: number) => {
  const [x, z] = petIn(site);

  return boxAt({ d, w, x, z }, high);
};

const sightsOf = (site: Site) =>
  [
    {
      box: plate(signIn(site), {
        high: SIGN.high + 1.2,
        wide: SIGN.wide + 0.8,
      }),
      id: "sign",
    },
    { box: petBox(site, [2.4, 1.6], 1), id: "pet" },
  ] satisfies readonly Sight[];

const onTill = (count: number) => {
  const { columns, high, step, x, z } = TILL;

  const cells = [0.18, -0.24].flatMap((off) =>
    Array.from({ length: columns }, (_, column) => ({
      x: x + 0.42 + (column - (columns - 1) / 2) * step,
      z: z + off,
    }))
  );

  return Array.from({ length: Math.max(cells.length, count + 2) }, (_, at) => {
    const cell = cells[at % cells.length] ?? { x, z };

    return {
      ...cell,
      y: high + Math.floor(at / cells.length) * TIER,
      yaw: (at % 3) * 0.12 - 0.12,
    } satisfies Pose;
  });
};

const onTable = ({ table: { d, x, z } }: Site, count: number) => {
  const { high, step } = TABLE;
  const along = Math.max(4, Math.floor((d - 1.25) / step));
  const back = z - d / 2 + 1.05;

  const cellAt = (side: number, row: number) => ({
    x: x + side * 0.33,
    z: back + row * step,
  });

  const cells = [
    ...FIRST.map(([side, row]) => cellAt(side, row)),
    ...Array.from({ length: along * 2 }, (_, at) => {
      const side = at % 2 === 0 ? -1 : 1;
      const row = at / 2;

      return FIRST.some((first) => first[0] === side && first[1] === row)
        ? []
        : [cellAt(side, row)];
    }).flat(),
  ];

  return Array.from({ length: Math.max(cells.length, count + 2) }, (_, at) => {
    const cell = cells[at % cells.length] ?? { x, z };

    return {
      ...cell,
      y: high + Math.floor(at / cells.length) * TIER,
      yaw: (at % 3) * 0.1 - 0.1,
    } satisfies Pose;
  });
};

const lotOf = (
  { at, room, standing }: ReturnType<typeof machinesOf>[number],
  { kind, x, z }: Stove
) => {
  const { d, w } = LOTS[kind];

  return {
    at,
    d,
    room,
    standing,
    w,
    z,
    benches: [],
    counter: 0,
    mat: null,
    x: x - w / 2,
  } satisfies Lot;
};

const seatsAt = (site: Site, { x, z }: Stove, at: number) => {
  const here = (pose: Pose) =>
    ({ ...pose, x: x + pose.x, z: z + pose.z }) satisfies Pose;

  return {
    bench: WORK.map(here),
    front: FRONT.map(here),
    rest: restsAt(site.rests[at] ?? { x, z: site.main.d + STREET.first }),
  } satisfies Seats;
};

const ORDER = { free: 0, off: 2, open: 0, quiet: 1 } as const;

const kindsOf = (scene: Scene) => {
  const busy = new Set(scene.folks.map(({ machine }) => machine));

  const kindOf = ({
    room: { name },
    standing,
  }: ReturnType<typeof machinesOf>[number]) => {
    if (standing === "off") {
      return "off" as const;
    }

    return busy.has(name) ? ("open" as const) : ("quiet" as const);
  };

  return machinesOf(scene)
    .map((machine) => ({ kind: kindOf(machine), machine }))
    .toSorted((one, other) => ORDER[one.kind] - ORDER[other.kind]);
};

const freshFor = (scene: Scene, ratio: number, before: House | null) => {
  const machines = kindsOf(scene);
  const names = machines.map(({ machine }) => machine.room.name);

  const dishes = coloursFor(
    scene.rooms.map(({ name }) => name),
    DISH_IDS,
    {}
  );

  const lying = (stop: string) =>
    scene.parcels.filter(({ at }) => at === stop).length;

  const { site, stoves: spots } = laidOut(
    machines.length === 0 ? ["free"] : machines.map(({ kind }) => kind),
    { before, names, ratio, pieces: lying("pull-request") }
  );

  const stoves = spots.map((spot, at) => {
    const { kind = "free", machine } = machines[at] ?? {};
    const name = machine?.room.name ?? "";

    return {
      ...spot,
      dish: dishes.get(name) ?? "wok",
      kind,
      name,
    } satisfies Stove;
  });

  const named = stoves.filter(({ name }) => name !== "");
  const open = named.filter(({ kind }) => kind === "open");
  const { main, table } = site;
  const [bikeX, , bikeZ] = bikeIn(site);

  const bring = {
    x: table.x - TABLE.w / 2 - 0.42,
    y: 0,
    yaw: PI / 2,
    z: table.z + 0.5,
  };

  const load = { x: bikeX - 0.95, y: 0, yaw: 0.1, z: main.d - 0.32 };

  return {
    site,
    stoves,
    bay: { d: 1.4, w: 2.6, x: bikeX, z: bikeZ },
    board: scene.hasBoard
      ? {
          columns: TILL.columns,
          d: TILL.d,
          high: 2,
          w: TILL.w,
          x: TILL.x,
          z: TILL.z,
        }
      : null,
    d: main.d,
    door: {
      x: main.w - SIDE.table - 0.4,
      y: 0,
      yaw: PI,
      z: main.d - 0.32,
    },
    floors: [
      { d: site.path, w: main.w, x: main.w / 2, y: 0, z: site.path / 2 },
      {
        d: main.d - site.path,
        w: main.w,
        x: main.w / 2,
        y: 0,
        z: (main.d + site.path) / 2,
      },
    ],
    hull: hullOf(site),
    lanes: [],
    lots: stoves.flatMap((stove, at) => {
      const own = machines[at];

      return own === undefined ? [] : [lotOf(own.machine, stove)];
    }),
    places: [...named.map(placeOf), ...stationsOf(site, scene.hasBoard)],
    road: { d: 0, w: main.w, x: main.w / 2, z: main.d + site.street.d },
    rows: 1,
    scale: { d: table.d, w: TABLE.w, x: table.x, z: table.z },
    seats: new Map(
      open.map((stove, at) => [stove.name, seatsAt(site, stove, at)] as const)
    ),
    shelves: {
      columns: TABLE.columns,
      d: table.d,
      high: 2,
      w: TABLE.w,
      x: table.x,
      z: table.z,
    },
    sights: sightsOf(site),
    signs: [
      ...slices(plate(signIn(site), { high: SIGN.high, wide: SIGN.wide })),
      ...named.map((own) => plate(nameAt(own), { high: 0.66, wide: 2.7 })),
      ...slices(bikeBox(site)),
      ...slices(petBox(site, [1.9, 0.6], 0.6)),
      boxAt(
        { ...table, d: table.d - 0.4, w: TABLE.w },
        TABLE.high + 0.4,
        TABLE.high
      ),
    ],
    slips: { d: 0.2, w: 1.7, x: table.x, z: table.z + table.d / 2 + 0.16 },
    stands: {
      board: {
        bring,
        fetch: { x: TILL.x + 0.5, y: 0, yaw: PI, z: TILL.z + 0.95 },
        slots: onTill(lying("board")),
      },
      merged: { bring: load, fetch: load, slots: [] },
      "pull-request": {
        bring,
        fetch: bring,
        slots: onTable(site, lying("pull-request")),
      },
    },
    w: main.w,
    ...waysIn({ site, stoves }),
  } satisfies House;
};

const isTooLarge = ({ site: { main } }: House, fresh: House) =>
  fresh.site.main.w * fresh.site.main.d < main.w * main.d * EMPTIER;

/** Lays out the restaurant. It stays as it was `before` while everybody has a place in it. */
export const planHouse = (
  scene: Scene,
  ratio: number,
  before: House | null
) => {
  const fresh = freshFor(scene, ratio, before);

  return before === null ||
    !isRoomFor(scene, before) ||
    isTooLarge(before, fresh)
    ? fresh
    : before;
};
