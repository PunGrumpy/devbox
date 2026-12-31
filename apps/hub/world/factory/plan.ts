import type {
  Box,
  Place,
  Pose,
  Scene,
  Seats,
  Sight,
  Vec3,
} from "@/world/engine/types";
import {
  BELT,
  BENCH,
  beltAt,
  CELL,
  CHUTE,
  columnOf,
  DEEP,
  endOf,
  FRONT,
  petIn,
  REST,
  restsFor,
  rowAt,
  ROWS,
  SIDE,
  TABLE,
  TOOTH,
  TRACK,
  wagonIn,
  WALL,
} from "@/world/factory/floor";
import type { Cell, Hall, Site } from "@/world/factory/floor";
import { lanesIn } from "@/world/factory/lanes";
import { LENS } from "@/world/town/lens";
import { lettersOn } from "@/world/town/pen";
import { plate } from "@/world/town/places";
import { isRoomFor, machinesOf } from "@/world/town/plan";
import type { Lot } from "@/world/town/plan";

const { PI } = Math;
const NARROW = 0.9;
const SLIM = 1.5;
const TIERS = 4;
const TIER = 0.37;
const BITS = 6;
const TRAIN = { ahead: 6.7, behind: 1.35 };

/** The name of the hall on the wall at the back, by how large it can be. */
export const SIGN = { high: 1.15, wide: 8.4 } as const;

/** Where the middle of that name is. */
export const signIn = ({ first, main: { w } }: Site) =>
  [(first + w) / 2, 2.84, WALL.d + 0.02] satisfies Vec3;

/** The middle of the arch over the belt, on the floor. */
export const archIn = (site: Site) =>
  [site.gate.x, 0, endOf(site) + 0.92] satisfies Vec3;

const siteFor = (count: number, across: number, columns: number) => {
  const rows = Math.max(1, Math.ceil(count / across));
  const runs = rows + (rows % 2);
  const first = SIDE.gate + (columns - TABLE.columns) * TABLE.step;
  const until = first + across * CELL.w;
  const w = until + SIDE.stile + SIDE.bend;
  const from = first + 0.95;
  const pairs = Math.max(1, Math.floor((w - 0.1 - from) / REST.w));
  const rests = Math.max(1, Math.ceil(count / pairs));
  const end = endOf({ rows, runs });
  const front = runs === rows ? ROWS.wait : ROWS.front;
  const d = end + CELL.d - BELT.z + front + rests * ROWS.rest;

  return {
    across,
    first,
    rows,
    runs,
    until,
    gate: { columns, w: first, x: first / 2, z: end + 2.13 },
    main: { d, w },
    rests: { from, across: pairs, rows: rests },
  } satisfies Site;
};

const hullOf = (site: Site) => {
  const { main } = site;
  const [x, , z] = wagonIn(site);
  const low = z + 0.6;

  return [
    [CHUTE.x - CHUTE.r, CHUTE.high, 2.3],
    [CHUTE.x + CHUTE.r, CHUTE.high, 1.4],
    [0, WALL.high + TOOTH.high, 0],
    [main.w, WALL.high + TOOTH.high, 0],
    [0, DEEP, main.d],
    [main.w, 0, main.d],
    [main.w, DEEP, main.d],
    [Math.max(0, x - TRAIN.behind), DEEP, low],
    [x + TRAIN.ahead, DEEP, low],
  ] satisfies readonly Vec3[];
};

const sizeIn = (site: Site, ratio: number) => {
  const { main } = site;
  const yaw = ratio < NARROW ? LENS.narrow : LENS.yaw;
  const deep = main.d + TRACK.off + 0.6;
  const across = main.w * Math.cos(yaw) + deep * Math.sin(yaw);

  const up =
    (main.w * Math.sin(yaw) + deep * Math.cos(yaw)) * Math.sin(LENS.pitch) +
    (WALL.high + TOOTH.high - DEEP) * Math.cos(LENS.pitch);

  return Math.min(ratio / across, 1 / up);
};

/** Where the middle of the back of cell `at` is. */
export const spotIn = ({ across, first }: Site, at: number) => {
  const row = Math.floor(at / across);

  return {
    x: first + (columnOf(at, across) + 0.5) * CELL.w,
    z: rowAt(row),
  };
};

const FAR = 13.5;

const furthest = (site: Site, names: readonly string[], before: Hall) =>
  Math.max(
    0,
    ...names.flatMap((name, at) => {
      const cell = before.cells.find((each) => each.name === name);
      const spot = spotIn(site, at);
      const rests = before.seats.get(name)?.rest ?? [];

      return [
        cell === undefined ? 0 : Math.hypot(spot.x - cell.x, spot.z - cell.z),
        ...restsFor(site, at).map(({ x, z }, index) => {
          const was = rests[index];

          return was === undefined ? 0 : Math.hypot(x - was.x, z - was.z);
        }),
      ];
    })
  );

const laidOut = (
  names: readonly string[],
  columns: number,
  { before, ratio }: { readonly before: Hall | null; readonly ratio: number }
) => {
  const count = names.length;

  const sites = Array.from({ length: Math.max(1, count) }, (_, index) => {
    const site = siteFor(count, index + 1, columns);
    const { d, w } = site.main;

    return {
      site,
      far: before === null ? 0 : furthest(site, names, before),
      isDeep: d > w * SLIM,
      size: sizeIn(site, ratio),
    };
  });

  const [best] = sites.toSorted(
    (one, other) =>
      Math.max(FAR, one.far) - Math.max(FAR, other.far) ||
      Number(one.isDeep) - Number(other.isDeep) ||
      other.size - one.size
  );

  return best?.site ?? siteFor(count, 1, columns);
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

/** Where the name of a machine is, by the middle of the back of its cell. */
export const NAME = {
  free: [0, 2.3, 0.6],
  off: [0, 1.78, 0.75],
  open: [-0.1, 2.25, 0.6],
} as const satisfies Record<Cell["kind"], Vec3>;

const LETTERS = { high: 0.46, wide: 2.34 };
const WITH_LAMP = 3.5;

const nameAt = ({ kind, x, z }: Cell) => {
  const [dx, y, dz] = NAME[kind];

  return [x + dx, y, z + dz] satisfies Vec3;
};

const placeOf = (cell: Cell) => {
  const [x, y, z] = nameAt(cell);

  return {
    anchors: [
      ...(cell.z > ROWS.back
        ? []
        : [0, -1.1, 1.1].map((off) => ({
            at: [x + off, y + 0.33, z] satisfies Vec3,
          }))),
      {
        at:
          cell.kind === "off" ? [x + 1, 0.9, cell.z + 1.2] : [x + 1.3, 1.6, z],
      },
      { at: [x + 1.33, y, z] },
    ],
    box: boxAt(
      { d: CELL.d, w: CELL.own + 0.3, x: cell.x, z: cell.z + CELL.d / 2 },
      1.8
    ),
    id: `machine:${cell.name}`,
    sign: {
      at: [x, y, z],
      high: lettersOn(cell.name, LETTERS),
      wide: cell.kind === "off" ? 2.7 : WITH_LAMP,
    },
  } satisfies Place;
};

/** The middle of the spiral chute, on the floor. */
export const chuteMiddle = [CHUTE.x, beltAt(0) - CHUTE.mid] as const;

/** The point of the spiral that is `turn` before its foot, in radians. */
export const chuteAt = (turn: number) =>
  ({
    x: CHUTE.x + CHUTE.mid * Math.sin(-turn),
    y: BELT.high + (turn / (PI * 2)) * CHUTE.round,
    yaw: -turn,
    z: chuteMiddle[1] + CHUTE.mid * Math.cos(turn),
  }) satisfies Pose;

const trainIn = (site: Site) => {
  const [x, y, z] = wagonIn(site);

  return boxAt(
    {
      z,
      d: 1.4,
      w: TRAIN.ahead + TRAIN.behind,
      x: x + (TRAIN.ahead - TRAIN.behind) / 2,
    },
    y + 1.9,
    DEEP
  );
};

const stationsOf = (site: Site, hasBoard: boolean) => {
  const { gate } = site;
  const [x, , z] = wagonIn(site);

  return [
    ...(hasBoard
      ? [
          {
            anchors: [
              { at: [CHUTE.x, CHUTE.high, chuteMiddle[1]] },
              {
                at: [CHUTE.x + 0.2, 0, beltAt(0) + 0.6],
                isFoot: true,
              },
            ],
            box: boxAt(
              {
                d: CHUTE.r * 2 + 0.4,
                w: SIDE.gate,
                x: SIDE.gate / 2,
                z: chuteMiddle[1],
              },
              CHUTE.high * 0.6
            ),
            id: "board",
          } satisfies Place,
        ]
      : []),
    {
      anchors: [
        { at: [gate.x, 2.7, archIn(site)[2]] },
        { at: [gate.x, BELT.high, gate.z + 1], isFoot: true },
        { at: [gate.x - 1.1, BELT.high, gate.z + 0.7], isFoot: true },
      ],
      box: boxAt({ d: 3.2, w: gate.w - 0.4, x: gate.x, z: gate.z - 0.4 }, 2.6),
      id: "pull-request",
    },
    {
      anchors: [
        { at: [x + 2.4, DEEP, z + 0.6], isFoot: true },
        { at: [x, DEEP, z + 0.6], isFoot: true },
        { at: [x + 5.4, DEEP + 2, z] },
      ],
      box: trainIn(site),
      id: "merged",
    },
  ] satisfies readonly Place[];
};

const sightsOf = (site: Site) => {
  const [petX, petZ] = petIn(site);

  return [
    {
      box: plate(signIn(site), {
        high: SIGN.high + 1.6,
        wide: SIGN.wide + 0.6,
      }),
      id: "sign",
    },
    { box: boxAt({ d: 1.6, w: 2.6, x: petX, z: petZ }, 1), id: "pet" },
  ] satisfies readonly Sight[];
};

const TURNS = [
  0.8, 1.6, 5.5, 6.28, 7.06, 7.84, 11.8, 12.58, 13.36, 14.14,
] as const;

const inChute = (count: number) => {
  const places = [
    ...[2.95, 2.23, 1.51].map((x) => ({
      x,
      y: BELT.high,
      yaw: 0,
      z: beltAt(0),
    })),
    ...TURNS.map(chuteAt),
  ];

  return Array.from({ length: Math.max(places.length, count + 2) }, (_, at) => {
    const place = places[at % places.length] ?? chuteAt(0);

    return {
      ...place,
      y: place.y + Math.floor(at / places.length) * TIER,
      yaw: place.yaw + (at % 3) * 0.08 - 0.08,
    } satisfies Pose;
  });
};

const onTable = ({ gate }: Site, count: number) => {
  const { columns, x, z } = gate;

  const cells = [0.42, -0.42].flatMap((off) =>
    Array.from({ length: columns }, (_, column) => ({
      x: x + (column - (columns - 1) / 2) * TABLE.step,
      z: z + off,
    }))
  );

  return Array.from({ length: Math.max(cells.length, count + 2) }, (_, at) => {
    const cell = cells[at % cells.length] ?? { x, z };

    return {
      ...cell,
      y: BELT.high + Math.floor(at / cells.length) * TIER,
      yaw: (at % 3) * 0.08 - 0.08,
    } satisfies Pose;
  });
};

const lotOf = (
  { at, room, standing }: ReturnType<typeof machinesOf>[number],
  { x, z }: Cell
) =>
  ({
    ...CELL,
    at,
    room,
    standing,
    z,
    benches: [],
    counter: 0,
    mat: null,
    x: x - CELL.w / 2,
  }) satisfies Lot;

const seatsAt = (site: Site, { x, z }: Cell, at: number) => {
  const here = (pose: Pose) =>
    ({ ...pose, x: x + pose.x, z: z + pose.z }) satisfies Pose;

  return {
    bench: BENCH.map(here),
    front: FRONT.map(here),
    rest: restsFor(site, at),
  } satisfies Seats;
};

const freshFor = (scene: Scene, ratio: number, before: Hall | null) => {
  const machines = machinesOf(scene);

  const lying = (stop: string) =>
    scene.parcels.filter(({ at }) => at === stop).length;

  const columns = Math.max(
    TABLE.columns,
    Math.ceil(lying("pull-request") / (TIERS * 2))
  );

  const site = laidOut(
    machines.map(({ room }) => room.name),
    columns,
    { before, ratio }
  );

  const cells =
    machines.length === 0
      ? [{ ...spotIn(site, 0), kind: "free", name: "" } as const]
      : machines.map(
          ({ room, standing }, at) =>
            ({
              ...spotIn(site, at),
              kind: standing === "off" ? "off" : "open",
              name: room.name,
            }) as const
        );

  const named = cells.filter(({ name }) => name !== "");
  const { gate, main } = site;
  const [archX, , archZ] = archIn(site);

  const bring = {
    x: gate.x + gate.w / 2 - 0.05,
    y: 0,
    yaw: -PI / 2,
    z: gate.z + 0.1,
  };

  const load = { x: gate.x + 1.5, y: 0, yaw: 0, z: main.d - 0.42 };

  return {
    cells,
    site,
    ...lanesIn(site),
    bay: { d: 1.4, w: 2.6, x: gate.x, z: main.d + TRACK.off },
    board: scene.hasBoard
      ? {
          columns: 3,
          d: 1,
          high: 2,
          w: CHUTE.tray,
          x: CHUTE.x + CHUTE.tray / 2,
          z: beltAt(0),
        }
      : null,
    d: main.d,
    door: { x: main.w - 0.5, y: 0, yaw: -PI / 2, z: main.d - 1.35 },
    floors: [
      { ...main, x: main.w / 2, y: 0, z: main.d / 2 },
      { d: 0.01, w: 0.01, x: 1, y: DEEP, z: 1 },
    ],
    hull: hullOf(site),
    lanes: [],
    lots: machines.flatMap((machine, at) => {
      const cell = cells[at];

      return cell === undefined ? [] : [lotOf(machine, cell)];
    }),
    places: [...named.map(placeOf), ...stationsOf(site, scene.hasBoard)],
    road: { d: 0, w: main.w, x: main.w / 2, z: main.d },
    rows: 1,
    scale: { d: 0.5, w: gate.w, x: archX, z: archZ },
    seats: new Map(
      named.flatMap((cell, at) =>
        cell.kind === "off"
          ? []
          : [[cell.name, seatsAt(site, cell, at)] as const]
      )
    ),
    shelves: { columns, d: 2, high: 2, w: gate.w, x: gate.x, z: gate.z },
    sights: sightsOf(site),
    signs: [
      ...slices(plate(signIn(site), { high: 1.1, wide: SIGN.wide })),
      ...named.map((own) => plate(nameAt(own), { high: 0.6, wide: 2.6 })),
      ...slices(trainIn(site)),
      ...slices(
        boxAt(
          { d: 1.2, w: gate.w - 0.8, x: gate.x, z: gate.z },
          BELT.high + 0.3,
          BELT.high
        )
      ),
    ],
    slips: { d: 0.2, w: 2.4, x: main.w - 2, z: main.d },
    stands: {
      board: {
        bring,
        fetch: { x: 2.4, y: 0, yaw: PI, z: beltAt(0) + 1.05 },
        slots: inChute(lying("board")),
      },
      merged: { bring: load, fetch: load, slots: [] },
      "pull-request": {
        bring,
        fetch: bring,
        slots: onTable(site, lying("pull-request")),
      },
    },
    w: main.w,
  } satisfies Hall;
};

const EMPTIER = 0.55;

const isTooLarge = ({ site: { main } }: Hall, fresh: Hall) =>
  fresh.site.main.w * fresh.site.main.d < main.w * main.d * EMPTIER;

/** Lays out the hall. It stays as it was `before` while everybody has a place in it. */
export const planHall = (scene: Scene, ratio: number, before: Hall | null) => {
  const fresh = freshFor(scene, ratio, before);

  return before === null ||
    !isRoomFor(scene, before) ||
    isTooLarge(before, fresh)
    ? fresh
    : before;
};
