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
import { waysOver } from "@/world/launch/way";
import {
  beachFor,
  BENCH,
  benchIn,
  DEEP,
  FRONT,
  HALL,
  LANE,
  LIFT,
  LOT,
  PAD,
  petIn,
  POINT,
  RACK,
  restsFor,
  ROAD,
  ROOM,
  ROWS,
  SEA,
  TOWER,
  WORK,
} from "@/world/launch/yard";
import type { Bay, Site, Yard } from "@/world/launch/yard";
import { LENS } from "@/world/town/lens";
import { plate } from "@/world/town/places";
import { isRoomFor, machinesOf } from "@/world/town/plan";
import type { Lot } from "@/world/town/plan";

const { PI } = Math;
const NARROW = 0.9;
const TIERS = 4;
const CASE = 0.36;
const GAP = 0.2;
const DOOR = 1.9;
const BARE = 0.45;
const BEACH_FROM = 4.2;
const SHORE = 1.1;

/** The sign on the front of the hall, and the clock under it, by the middle of each. */
export const SIGN = { high: 2.2, wide: 3.9, y: 5.75 } as const;
export const CLOCK = { high: 0.95, wide: 3.3, y: 3.95 } as const;

/** Where the middle of the sign is. */
export const signIn = () =>
  [HALL.x + HALL.w / 2, SIGN.y, HALL.z + HALL.d + 0.1] satisfies Vec3;

const totalOf = (widths: readonly number[]) =>
  widths.reduce((total, wide) => total + wide, 0);

const rowsOf = (widths: readonly number[], most: number, room: number) => {
  const rows: number[][] = [];

  for (const wide of widths) {
    const last = rows.at(-1);

    if (last === undefined || totalOf(last) + wide > most) {
      rows.push([wide]);
    } else {
      last.push(wide);
    }
  }

  if (totalOf(rows.at(-1) ?? []) + GAP + room > most) {
    rows.push([]);
  }

  return rows;
};

const spread = (widths: readonly number[], [from, until]: Vec2, z: number) => {
  const spare = (until - from - totalOf(widths)) / Math.max(1, widths.length);
  let x = from;

  return widths.map((wide) => {
    const middle = x + (wide + spare) / 2;

    x += wide + spare;

    return { x: middle, z };
  });
};

const backsOf = (rows: readonly (readonly number[])[]) => {
  let z: number = ROWS.back;

  return rows.map((row, at) => {
    const alone = at === 0 ? ROWS.room.first : ROWS.room.next;

    z += row.length > 0 ? ROWS.pitch : alone;

    return z;
  });
};

const siteFor = (
  widths: readonly number[],
  { back, columns, isOne }: { back: number; columns: number; isOne: boolean }
) => {
  const roomWide = ROOM.w + Math.max(0, columns - BENCH.columns) * BENCH.step;
  const start = HALL.x + HALL.w + ROWS.side;
  const first = widths.slice(0, back);
  const own = start + totalOf(first);

  const w = isOne
    ? own + GAP + roomWide + LANE
    : Math.max(own + ROWS.side, ROWS.side + LOT.w + GAP + roomWide + LANE);

  const right = w - LANE;

  const rows = isOne
    ? []
    : rowsOf(widths.slice(back), right - ROWS.side, roomWide);

  const backs = backsOf(rows);
  const last = backs.at(-1) ?? ROWS.back;
  const hasBays = (rows.at(-1) ?? first).length > 0;

  const besideRoad = isOne
    ? ROAD.z + ROAD.wide / 2 + 0.3
    : last + (hasBays ? LOT.d : ROOM.off + ROOM.d + 0.4);

  const d = besideRoad + ROWS.front;
  const room = { w: roomWide, x: right - roomWide, z: last + ROOM.off };
  const pad = { x: w - PAD.side, z: d + PAD.front };
  const from = Math.min(BEACH_FROM, w * 0.3);
  const open = widths.filter((wide) => wide === LOT.w).length;

  const site = {
    pad,
    room,
    beach: {
      ...beachFor(open, pad.x - PAD.half - SHORE - from),
      x: from,
    },
    main: { d, w },
  } satisfies Site;

  const spots = [
    ...spread(first, [start, isOne ? own : w - ROWS.side], ROWS.back),
    ...rows.flatMap((row, at) =>
      spread(
        row,
        [ROWS.side, at === rows.length - 1 ? room.x - GAP : right],
        backs[at] ?? last
      )
    ),
  ];

  const taken = totalOf(widths) + roomWide + (rows.length + 1) * LANE + HALL.w;

  return {
    site,
    spots,
    bare: Math.max(0, 1 - taken / (w * (rows.length + 1))),
  };
};

const hullOf = ({ beach, main, pad }: Site) =>
  [
    [0, 0, 0],
    [HALL.x, HALL.high + 0.5, HALL.z],
    [HALL.x + HALL.w, HALL.high + 0.5, HALL.z],
    [0, DEEP, main.d],
    [beach.x, DEEP, main.d + beach.d],
    [main.w + POINT.w, 0, POINT.d],
    [main.w + POINT.w - 1.2, 3.7, 1.4],
    [pad.x + TOWER.x, TOWER.high + 0.8, pad.z + TOWER.z],
    [pad.x + PAD.half + 0.3, SEA, pad.z + 1.4],
    [pad.x + 1.2, DEEP, pad.z + PAD.half + 0.3],
    [pad.x - PAD.half, DEEP, pad.z + PAD.half + 0.2],
  ] satisfies readonly Vec3[];

const sizeIn = (site: Site, ratio: number) => {
  const yaw = ratio < NARROW ? LENS.narrow : LENS.yaw;

  const seen = hullOf(site).map(
    ([x, y, z]) =>
      [
        x * Math.cos(yaw) + z * Math.sin(yaw),
        y * Math.cos(LENS.pitch) +
          (x * Math.sin(yaw) - z * Math.cos(yaw)) * Math.sin(LENS.pitch),
      ] satisfies Vec2
  );

  const [across, up] = [0, 1].map((axis) => {
    const all = seen.map((point) => point[axis] ?? 0);

    return Math.max(...all) - Math.min(...all);
  });

  return Math.min(ratio / (across ?? 1), 1 / (up ?? 1));
};

const laidOut = (widths: readonly number[], columns: number, ratio: number) => {
  let best = siteFor(widths, { columns, back: widths.length, isOne: true });
  let most = 0;

  for (let at = widths.length; at > 0; at -= 1) {
    for (const isOne of at === widths.length ? [true, false] : [false]) {
      const laid = siteFor(widths, { columns, isOne, back: at });
      const size = sizeIn(laid.site, ratio) * (1 - laid.bare * BARE);

      if (size > most) {
        best = laid;
        most = size;
      }
    }
  }

  return best;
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

/** Where the name of a machine is, by the middle of the back of its bay. */
export const NAME = {
  free: [0, 2.16, 1.02],
  off: [0, 1.92, 1.02],
  open: [0, 2.16, 1.02],
} as const satisfies Record<Bay["kind"], Vec3>;

const nameAt = ({ kind, x, z }: Bay) => {
  const [dx, y, dz] = NAME[kind];

  return [x + dx, y, z + dz] satisfies Vec3;
};

const placeOf = (bay: Bay) => {
  const [x, y, z] = nameAt(bay);
  const front = bay.z + (bay.kind === "off" ? DOOR : LOT.d);

  return {
    anchors: [
      { at: [x, y + 0.36, z] },
      { at: [x - 1, y + 0.36, z] },
      { at: [x + 1, y + 0.36, z] },
      { at: [x + 0.2, 0, front], isFoot: true },
      { at: [x + 1.7, 0, front - 0.1], isFoot: true },
      { at: [x - 1.4, 0, front - 0.1], isFoot: true },
    ],
    box: boxAt(
      {
        d: LOT.d,
        w: bay.kind === "off" ? LOT.shut : LOT.w,
        x: bay.x,
        z: bay.z + LOT.d / 2,
      },
      2.6
    ),
    id: `machine:${bay.name}`,
  } satisfies Place;
};

const stationsOf = (site: Site, hasBoard: boolean) => {
  const { pad, room } = site;
  const [x, y, z] = benchIn(site);

  return [
    ...(hasBoard
      ? [
          {
            anchors: [
              { at: [RACK.x - 0.6, 0, RACK.z + 0.5], isFoot: true },
              { at: [RACK.x + 0.8, 0, RACK.z + 0.5], isFoot: true },
              { at: [HALL.x, 3, HALL.z + HALL.d] },
            ],
            box: boxAt({ d: 1.8, w: RACK.w + 0.6, x: RACK.x, z: RACK.z }, 2.4),
            id: "board",
          } satisfies Place,
        ]
      : []),
    {
      anchors: [
        { at: [x, 0, room.z + ROOM.d], isFoot: true },
        { at: [x + room.w * 0.3, 0, room.z + ROOM.d], isFoot: true },
        { at: [x, ROOM.high, z] },
        { at: [x - room.w * 0.3, y, z + 0.5], isFoot: true },
      ],
      box: boxAt(
        {
          d: ROOM.d,
          w: room.w,
          x: room.x + room.w / 2,
          z: room.z + ROOM.d / 2,
        },
        ROOM.high
      ),
      id: "pull-request",
    },
    {
      anchors: [
        { at: [pad.x - 0.4, 0, pad.z + PAD.half], isFoot: true },
        { at: [pad.x + PAD.half, 0, pad.z + 0.4], isFoot: true },
        { at: [pad.x + TOWER.x, 6, pad.z + TOWER.z] },
      ],
      box: boxAt(
        { d: PAD.half * 2, w: PAD.half * 2, x: pad.x, z: pad.z },
        TOWER.high
      ),
      id: "merged",
    },
  ] satisfies readonly Place[];
};

const sightsOf = (site: Site) => {
  const [petX, petZ] = petIn(site);

  return [
    {
      box: plate(signIn(), { high: SIGN.high + 3, wide: SIGN.wide + 1 }),
      id: "sign",
    },
    { box: boxAt({ d: 1.6, w: 2.6, x: petX, z: petZ }, 1, -0.3), id: "pet" },
  ] satisfies readonly Sight[];
};

const onRack = (count: number) => {
  const { columns, d, step, tier, tiers, x, z } = RACK;
  const held = columns * tiers;

  return Array.from({ length: Math.max(held, count + 2) }, (_, index) => {
    const column = (index % columns) - (columns - 1) / 2;
    const over = Math.floor((index - held) / columns);
    const yaw = (index % 3) * 0.08 - 0.08;

    return (
      index < held
        ? {
            yaw,
            z,
            x: x + column * step,
            y: 0.2 + (tiers - 1 - Math.floor(index / columns)) * tier,
          }
        : {
            yaw,
            x: x + column * step,
            y: 0.1 + Math.floor(over / 2) * CASE,
            z: z + d / 2 + 0.4 + (over % 2) * 0.56,
          }
    ) satisfies Pose;
  });
};

const onBench = ([x, y, z]: Vec3, columns: number, count: number) => {
  const cells = Array.from({ length: columns * 2 }, (_, index) => ({
    column: index % columns,
    row: Math.floor(index / columns),
  })).toSorted(
    (one, other) =>
      ((one.column + one.row) % 2) - ((other.column + other.row) % 2)
  );

  return Array.from(
    { length: Math.max(cells.length, count + 2) },
    (_, index) => {
      const { column = 0, row = 0 } = cells[index % cells.length] ?? {};

      return {
        x: x + (column - (columns - 1) / 2) * BENCH.step,
        y: y + Math.floor(index / cells.length) * CASE,
        yaw: (index % 3) * 0.08 - 0.08,
        z: z + (row === 0 ? 0.32 : -0.32),
      } satisfies Pose;
    }
  );
};

const lotOf = (
  { at, room, standing }: ReturnType<typeof machinesOf>[number],
  { kind, x, z }: Bay
) => {
  const w = kind === "off" ? LOT.shut : LOT.w;

  return {
    at,
    room,
    standing,
    w,
    z,
    benches: [],
    counter: 0,
    d: LOT.d,
    mat: null,
    x: x - w / 2,
  } satisfies Lot;
};

const seatsAt = (site: Site, { x, z }: Bay, pair: number) => {
  const here = (pose: Pose) =>
    ({ ...pose, x: x + pose.x, z: z + pose.z }) satisfies Pose;

  return {
    bench: WORK.map(here),
    front: FRONT.map(here),
    rest: restsFor(site, pair),
  } satisfies Seats;
};

const baysFor = (
  machines: ReturnType<typeof machinesOf>,
  spots: readonly { readonly x: number; readonly z: number }[]
) =>
  machines.length === 0
    ? spots.map((spot) => ({ ...spot, kind: "free", name: "" }) satisfies Bay)
    : spots.flatMap((spot, at) => {
        const own = machines[at];

        return own === undefined
          ? []
          : [
              {
                ...spot,
                kind: own.standing === "off" ? "off" : "open",
                name: own.room.name,
              } satisfies Bay,
            ];
      });

const freshFor = (scene: Scene, ratio: number) => {
  const machines = machinesOf(scene);

  const lying = (stop: string) =>
    scene.parcels.filter(({ at }) => at === stop).length;

  const columns = Math.max(
    BENCH.columns,
    Math.ceil(lying("pull-request") / (TIERS * 2))
  );

  const widths = machines.map(({ standing }) =>
    standing === "off" ? LOT.shut : LOT.w
  );

  const { site, spots } = laidOut(
    widths.length === 0 ? [LOT.w] : widths,
    columns,
    ratio
  );

  const bays = baysFor(machines, spots);
  const named = bays.filter(({ name }) => name !== "");
  const open = named.filter(({ kind }) => kind === "open");
  const { beach, main, pad, room } = site;
  const bench = benchIn(site);

  const bring = {
    x: room.x + room.w - 0.35,
    y: 0,
    yaw: -PI / 2,
    z: bench[2] + 0.1,
  };

  const load = {
    x: pad.x + LIFT[0] + 0.75,
    y: PAD.y,
    yaw: -1.05,
    z: pad.z + LIFT[1] - 0.4,
  };

  return {
    bays,
    site,
    ...waysOver({ bays, site }),
    bay: { d: PAD.half * 2, w: PAD.half * 2, x: pad.x, z: pad.z },
    board: scene.hasBoard
      ? {
          columns: RACK.columns,
          d: RACK.d,
          high: RACK.tiers,
          w: RACK.w,
          x: RACK.x,
          z: RACK.z,
        }
      : null,
    d: main.d + beach.d,
    door: { x: HALL.x + HALL.w - 0.5, y: 0, yaw: 0, z: HALL.z + HALL.d + 0.4 },
    floors: [
      { d: main.d, w: main.w, x: main.w / 2, y: 0, z: main.d / 2 },
      {
        d: beach.d,
        w: beach.w,
        x: beach.x + beach.w / 2,
        y: -0.32,
        z: main.d + beach.d / 2,
      },
    ],
    hull: hullOf(site),
    lanes: [],
    lots: bays.flatMap((bay, at) => {
      const own = machines[at];

      return own === undefined ? [] : [lotOf(own, bay)];
    }),
    places: [...named.map(placeOf), ...stationsOf(site, scene.hasBoard)],
    road: { d: 0, w: main.w, x: main.w / 2, z: pad.z + PAD.half },
    rows: 1,
    scale: { d: ROOM.d, w: room.w, x: room.x + room.w / 2, z: bench[2] },
    seats: new Map(
      open.map((bay, pair) => [bay.name, seatsAt(site, bay, pair)] as const)
    ),
    shelves: { columns, d: 1, high: 2, w: 3.2, x: bench[0], z: bench[2] },
    sights: sightsOf(site),
    signs: [
      plate(signIn(), { high: SIGN.high, wide: SIGN.wide }),
      plate([signIn()[0], CLOCK.y, signIn()[2]], CLOCK),
      ...named.map((own) => plate(nameAt(own), { high: 0.72, wide: 2.8 })),
      boxAt(
        { d: 1.2, w: room.w - 0.6, x: bench[0], z: bench[2] },
        BENCH.high + 0.3,
        BENCH.high
      ),
      boxAt({ d: 0.2, w: 2.2, x: pad.x - 0.7, z: pad.z + PAD.half }, 0.1, SEA),
    ],
    slips: { d: 1, w: 2.2, x: pad.x - 0.7, z: pad.z + PAD.half },
    stands: {
      board: {
        bring,
        fetch: {
          x: RACK.x + RACK.w / 2 + 0.55,
          y: 0,
          yaw: -PI / 2,
          z: RACK.z + 0.1,
        },
        slots: onRack(lying("board")),
      },
      merged: { bring: load, fetch: load, slots: [] },
      "pull-request": {
        bring,
        fetch: bring,
        slots: onBench(bench, columns, lying("pull-request")),
      },
    },
    w: main.w,
  } satisfies Yard;
};

const EMPTIER = 0.55;

const isTooLarge = (yard: Yard, fresh: Yard) =>
  fresh.site.main.w * fresh.site.main.d <
  yard.site.main.w * yard.site.main.d * EMPTIER;

/** Lays out the launch site. It stays as it was `before` while everybody has a place on it. */
export const planYard = (scene: Scene, ratio: number, before: Yard | null) => {
  const fresh = freshFor(scene, ratio);

  return before === null ||
    !isRoomFor(scene, before) ||
    isTooLarge(before, fresh)
    ? fresh
    : before;
};
