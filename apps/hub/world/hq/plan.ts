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
  BENCH,
  DEEP,
  FRONT,
  LIFT,
  PAD,
  petIn,
  RING,
  restsFor,
  ROOM,
  STEPS,
  TABLE,
  tableIn,
  WALL,
} from "@/world/hq/floor";
import type { Floor, Site, Suite } from "@/world/hq/floor";
import { BESIDE, byRoom, packed, sizeOf } from "@/world/hq/pack";
import { waysOver } from "@/world/hq/way";
import { add } from "@/world/town/drafts";
import { LENS } from "@/world/town/lens";
import { lettersOn } from "@/world/town/pen";
import { plate } from "@/world/town/places";
import { isRoomFor, machinesOf } from "@/world/town/plan";
import type { Lot } from "@/world/town/plan";

const { PI } = Math;
const NARROW = 0.9;
const TIERS = 4;
const BITS = 6;
const ON_BELT = 4;
const PET = { d: 1.7, w: 0.7 };

/** The sign on the wall at the back. */
export const SIGN = { high: 1.5, wide: 8.2 } as const;

/** Where the middle of the sign is. */
export const signIn = ({ main: { w } }: Site) =>
  [
    LIFT.x + LIFT.w + (w - LIFT.x - LIFT.w) * 0.5,
    WALL.high + 0.2 + SIGN.high / 2,
    WALL.d / 2,
  ] satisfies Vec3;

const petFor = (
  from: number,
  until: number,
  isTaken: (x: number) => boolean
) => {
  for (let x = from; x < until; x += PET.w / 2) {
    if (!isTaken(x)) {
      return x;
    }
  }

  return from;
};

const siteFor = (
  kinds: readonly Suite["kind"][],
  columns: number,
  w: number
) => {
  const wide = ROOM.w + (columns - TABLE.columns) * TABLE.step;
  const room = w - ROOM.side - wide;
  const { d, spots, things } = packed(kinds, { room, w });
  const count = kinds.length;
  const most = Math.floor((w - PAD.side - PAD.r - STEPS.beside) / STEPS.pair);
  const pairs = Math.max(1, Math.min(Math.max(2, count), most));
  const busy = kinds.filter((kind) => kind === "open").length;
  const high = Math.max(2, Math.ceil(busy / pairs));
  const pad = { x: w - PAD.side, z: d + PAD.front };

  const isTaken = (x: number) =>
    spots.some((spot, at) => {
      const { d: deep, w: across } = sizeOf(kinds[at] ?? "free");

      return (
        spot.z + deep > d - PET.d && Math.abs(spot.x - x) < across / 2 + PET.w
      );
    });

  return {
    spots,
    site: {
      deep: Math.max(d + high * STEPS.d, d + PAD.front + PAD.r),
      main: { d, w },
      pet: petFor(pairs * STEPS.pair + PET.w, pad.x, isTaken),
      room: { w: wide, x: room },
      steps: { count: high, w: pairs * STEPS.pair },
      pad,
      things,
    } satisfies Site,
  };
};

const hullOf = (site: Site) => {
  const { main, pad, steps } = site;
  const [x, y] = signIn(site);
  const front = main.d + steps.count * STEPS.d;

  return [
    [-0.1, WALL.high + 0.2, 0],
    [LIFT.x - 0.1, 3.2, LIFT.d + 0.1],
    [LIFT.x + 0.6, LIFT.high + 0.4, LIFT.d],
    [LIFT.x + LIFT.w - 0.6, LIFT.high + 0.4, 0.4],
    [x + SIGN.wide / 2, y + SIGN.high / 2, WALL.d],
    [main.w, WALL.high, 0],
    [0, DEEP, front],
    [steps.w, DEEP, front],
    [main.w, DEEP, main.d],
    [pad.x + 2.9, 1.7, pad.z - 1.9],
    [pad.x + PAD.r, -0.6, pad.z + 0.9],
    [pad.x + 1, -0.8, pad.z + PAD.r],
  ] satisfies readonly Vec3[];
};

const yawIn = (ratio: number) => (ratio < NARROW ? LENS.narrow : LENS.yaw);

const sizeIn = ({ deep, main: { w } }: Site, ratio: number) => {
  const yaw = yawIn(ratio);
  const across = w * Math.cos(yaw) + deep * Math.sin(yaw);

  const up =
    (w * Math.sin(yaw) + deep * Math.cos(yaw)) * Math.sin(LENS.pitch) +
    LIFT.high * Math.cos(LENS.pitch);

  return Math.min(ratio / across, 1 / up);
};

const WIDER = 0.6;
const FINE = 0.02;
const PLAIN = 0.88;

const laidOut = (
  kinds: readonly Suite["kind"][],
  columns: number,
  ratio: number
) => {
  const glass =
    LIFT.x + LIFT.w + ROOM.w + (columns - TABLE.columns) * TABLE.step;

  const least = Math.max(glass + 1, PAD.r * 2 + STEPS.beside + STEPS.pair * 2);
  const first = sizeOf(kinds.toSorted(byRoom)[0] ?? "free");
  const whole = Math.max(least, glass + BESIDE + first.w);
  const most = whole + add(kinds.map((kind) => sizeOf(kind).w));

  let best = siteFor(kinds, columns, whole);
  let size = sizeIn(best.site, ratio);
  let w = least;

  while (w < most && ratio / (w * Math.cos(yawIn(ratio))) > size) {
    const laid = siteFor(kinds, columns, w);
    const own = sizeIn(laid.site, ratio) * (w < whole ? PLAIN : 1);

    if (own > size) {
      best = laid;
      size = own;
    }

    w += Math.max(WIDER, w * FINE);
  }

  return best;
};

const kindOf = (isAt: boolean, isOff: boolean) => {
  if (isAt) {
    return "open" as const;
  }

  return isOff ? ("off" as const) : ("quiet" as const);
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

/** Where the name of a machine is, by the middle of the back of its corner. */
export const NAME = {
  free: [0, 0.5, 1.96],
  off: [0, 0.5, 1.96],
  open: [0, 1.96, 0.02],
  quiet: [0, 0.5, 1.96],
} as const satisfies Record<Suite["kind"], Vec3>;

const LETTERS = { high: 0.46, wide: 2.3 };

const nameAt = ({ kind, x, z }: Suite) => {
  const [dx, y, dz] = NAME[kind];

  return [x + dx, y, z + dz] satisfies Vec3;
};

const placeOf = (suite: Suite) => {
  const [x, y, z] = nameAt(suite);
  const { d, w } = sizeOf(suite.kind);
  const front = suite.z + d;

  return {
    anchors: [
      { at: [x, y + 0.33, z] },
      { at: [x - 0.95, y + 0.33, z] },
      { at: [x + 0.95, y + 0.33, z] },
      { at: [x, 0, suite.z + Math.min(d, RING.z) - 0.2], isFoot: true },
      { at: [x + w * 0.3, 0, front - 0.2], isFoot: true },
      { at: [x + 0.2, 0, front], isFoot: true },
    ],
    box: boxAt({ d, w, x: suite.x, z: suite.z + d / 2 }, 1.8),
    id: `machine:${suite.name}`,
    sign: { at: [x, y, z], high: lettersOn(suite.name, LETTERS), wide: 2.6 },
  } satisfies Place;
};

const BELT_X = LIFT.x + LIFT.middle;

const stationsOf = (site: Site, hasBoard: boolean) => {
  const { pad, room } = site;
  const [x, y, z] = tableIn(site);

  return [
    ...(hasBoard
      ? [
          {
            anchors: [
              { at: [LIFT.x + LIFT.w / 2, LIFT.high, LIFT.d / 2] },
              { at: [BELT_X, 0.4, LIFT.d + LIFT.belt], isFoot: true },
            ],
            box: boxAt(
              {
                d: LIFT.d + LIFT.belt,
                w: LIFT.w,
                x: LIFT.x + LIFT.w / 2,
                z: (LIFT.d + LIFT.belt) / 2,
              },
              3.4
            ),
            id: "board",
          } satisfies Place,
        ]
      : []),
    {
      anchors: [
        { at: [x + room.w * 0.25, y, z + 0.5], isFoot: true },
        { at: [x, y, z + 0.5], isFoot: true },
        { at: [x + room.w * 0.3, y, z - 0.3] },
      ],
      box: boxAt(
        {
          d: ROOM.d,
          w: room.w,
          x: room.x + room.w / 2,
          z: ROOM.z + ROOM.d / 2,
        },
        ROOM.high
      ),
      id: "pull-request",
    },
    {
      anchors: [
        { at: [pad.x + 0.2, 0, pad.z + PAD.r - 0.1], isFoot: true },
        { at: [pad.x + PAD.r - 0.1, 0, pad.z], isFoot: true },
        { at: [pad.x + 1.6, 1.9, pad.z - 1.1] },
      ],
      box: boxAt({ d: PAD.r * 2, w: PAD.r * 2, x: pad.x, z: pad.z }, 2.6),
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

const onBelt = (count: number) =>
  Array.from({ length: Math.max(ON_BELT * 2, count + 2) }, (_, index) => {
    const pile = Math.floor(index / (ON_BELT * TIERS));
    const layer = Math.floor((index % (ON_BELT * TIERS)) / ON_BELT);

    return {
      x: BELT_X + pile * 1.1,
      y: (pile === 0 ? 0.47 : 0.02) + layer * 0.37,
      yaw: (index % 3) * 0.1 - 0.1,
      z: LIFT.d + LIFT.belt - 0.38 - (index % ON_BELT) * 0.64,
    } satisfies Pose;
  });

const onTable = ([x, y, z]: Vec3, columns: number, count: number) => {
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
      const { column, row } = cells[index % cells.length] ?? {
        column: 0,
        row: 0,
      };

      return {
        x: x + (column - (columns - 1) / 2) * TABLE.step,
        y: y + Math.floor(index / cells.length) * 0.37,
        yaw: (index % 3) * 0.1 - 0.1,
        z: z + (row === 0 ? 0.36 : -0.33),
      } satisfies Pose;
    }
  );
};

const lotOf = (
  { at, room, standing }: ReturnType<typeof machinesOf>[number],
  { kind, x, z }: Suite
) =>
  ({
    ...sizeOf(kind),
    at,
    room,
    standing,
    z,
    benches: [],
    counter: 0,
    mat: null,
    x: x - sizeOf(kind).w / 2,
  }) satisfies Lot;

const seatsAt = (site: Site, { x, z }: Suite, at: number) => {
  const here = (pose: Pose) =>
    ({ ...pose, x: x + pose.x, z: z + pose.z }) satisfies Pose;

  return {
    bench: BENCH.map(here),
    front: FRONT.map(here),
    rest: restsFor(site, at),
  } satisfies Seats;
};

const freshFor = (scene: Scene, ratio: number) => {
  const machines = machinesOf(scene);
  const isAt = new Set(scene.folks.map(({ machine }) => machine));

  const lying = (stop: string) =>
    scene.parcels.filter(({ at }) => at === stop).length;

  const columns = Math.max(
    TABLE.columns,
    Math.ceil(lying("pull-request") / (TIERS * 2))
  );

  const wanted =
    machines.length === 0
      ? [{ kind: "free", name: "" } as const]
      : machines.map(({ room: { name }, standing }) => ({
          name,
          kind: kindOf(isAt.has(name), standing === "off"),
        }));

  const { site, spots } = laidOut(
    wanted.map(({ kind }) => kind),
    columns,
    ratio
  );

  const suites = spots.flatMap((spot, at) => {
    const own = wanted[at];

    return own === undefined ? [] : [{ ...own, ...spot }];
  });

  const named = suites.filter(({ name }) => name !== "");
  const busy = suites.filter(({ kind }) => kind === "open");
  const { main, pad, room } = site;
  const table = tableIn(site);
  const bring = { x: room.x + 0.35, y: 0, yaw: PI / 2, z: table[2] + 0.1 };
  const load = { x: pad.x - 1.5, y: 0, yaw: 1.9, z: pad.z - 0.9 };

  return {
    site,
    suites,
    ...waysOver({ site, suites }),
    bay: { d: PAD.r * 2, w: PAD.r * 2, x: pad.x, z: pad.z },
    board: scene.hasBoard
      ? {
          columns: ON_BELT,
          d: LIFT.belt,
          high: 2,
          w: 1,
          x: BELT_X,
          z: LIFT.d + LIFT.belt / 2,
        }
      : null,
    d: site.deep,
    door: { x: LIFT.x + LIFT.door, y: 0, yaw: 0, z: LIFT.d + 0.3 },
    floors: [
      { d: main.d, w: main.w, x: main.w / 2, y: 0, z: main.d / 2 },
      { d: 0.01, w: 0.01, x: 1, y: DEEP, z: 1 },
    ],
    hull: hullOf(site),
    lanes: [],
    lots: suites.flatMap((suite, at) => {
      const own = machines[at];

      return own === undefined ? [] : [lotOf(own, suite)];
    }),
    places: [...named.map(placeOf), ...stationsOf(site, scene.hasBoard)],
    road: {
      d: 0,
      w: main.w,
      x: main.w / 2,
      z: main.d + site.steps.count * STEPS.d,
    },
    rows: 1,
    scale: { d: ROOM.d, w: room.w, x: room.x + room.w / 2, z: table[2] },
    seats: new Map(
      busy.map((suite, at) => [suite.name, seatsAt(site, suite, at)])
    ),
    shelves: { columns, d: 1, high: 2, w: 3.2, x: table[0], z: table[2] },
    sights: sightsOf(site),
    signs: [
      ...slices(plate(signIn(site), { high: 1.2, wide: SIGN.wide })),
      ...named.map((own) => plate(nameAt(own), { high: 0.7, wide: 2.6 })),
      ...slices(
        boxAt(
          { d: 0.7, w: room.w - 1.2, x: table[0], z: table[2] },
          TABLE.high + 0.3,
          TABLE.high
        )
      ),
    ],
    slips: { d: 1, w: 2, x: pad.x, z: pad.z - PAD.r },
    stands: {
      board: {
        bring,
        fetch: { x: BELT_X + 1, y: 0, yaw: -PI / 2, z: LIFT.d + 1.6 },
        slots: onBelt(lying("board")),
      },
      merged: { bring: load, fetch: load, slots: [] },
      "pull-request": {
        bring,
        fetch: bring,
        slots: onTable(table, columns, lying("pull-request")),
      },
    },
    w: main.w,
  } satisfies Floor;
};

const EMPTIER = 0.55;

const isTooLarge = (floor: Floor, fresh: Floor) =>
  fresh.site.main.w * fresh.site.deep <
  floor.site.main.w * floor.site.deep * EMPTIER;

/** Lays out the top floor. It stays as it was `before` while everybody has a place in it. */
export const planFloor = (
  scene: Scene,
  ratio: number,
  before: Floor | null
) => {
  const fresh = freshFor(scene, ratio);

  return before === null ||
    !isRoomFor(scene, before) ||
    isTooLarge(before, fresh)
    ? fresh
    : before;
};
