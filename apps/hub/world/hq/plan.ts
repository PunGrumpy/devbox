import type {
  Box,
  Place,
  Pose,
  Scene,
  Seat,
  Seats,
  Sight,
  Vec2,
  Vec3,
} from "@/world/engine/types";
import {
  CIRCLE,
  CIRCLE_RESTS,
  DEEP,
  FORMS,
  GARDEN,
  GARDEN_RESTS,
  LEAST,
  LENS,
  LIFT,
  PAD,
  placesAt,
  ROOM,
  siteOf,
  STEPS,
  TABLE,
  tableIn,
} from "@/world/hq/floor";
import type { Floor, Rest, Site, Table } from "@/world/hq/floor";
import { FREE, homeOf, inOrder, rowsOn } from "@/world/hq/tables";
import type { Need, Own } from "@/world/hq/tables";
import { waysOver } from "@/world/hq/way";
import { standingOf } from "@/world/town/lots";
import { plate } from "@/world/town/places";
import { isRoomFor, machinesOf } from "@/world/town/plan";
import type { Lot } from "@/world/town/plan";

const { PI } = Math;
const DESK = 0.66;
const ACROSS = 1.12;
const DOWN = 0.92;
const TALL = 5.4;
const WIDEST = 60;
const NARROW = 0.9;
const TIERS = 4;
const BITS = 6;
const ROLLERS = 4;

/** The sign over the glass wall. */
export const SIGN = { high: 1.75, wide: 8.4, y: 4.55, z: 0.62 } as const;

/** Where the pet of the house is, in the garden. */
export const PET = { x: 6.05, z: 4.45 } as const;

const seatAt = ({ x, y, yaw, z }: Pose) =>
  ({ host: null, x, y, yaw, z }) satisfies Seat;

const inHouse = [
  { kind: "bag", x: 4.2, y: 0, yaw: 0.3, z: 1.25 },
  { kind: "bag", x: 5.02, y: 0, yaw: -0.35, z: 1.15 },
  { kind: "bag", x: 10.95, y: 0, yaw: -0.5, z: 5.55 },
  { kind: "bag", x: 10.15, y: 0, yaw: 0.2, z: 5.95 },
] satisfies readonly Rest[];

const EDGE = [
  [0.68, 9.06],
  [1.56, 8.9],
  [2.46, 9.08],
  [3.36, 8.92],
  [4.24, 9.04],
  [6.72, 9.04],
  [7.66, 8.9],
  [8.6, 9.08],
  [9.56, 8.92],
  [10.52, 9.06],
] as const satisfies readonly Vec2[];

const isOnSteps = (x: number) =>
  Math.abs(x - STEPS.garden) < STEPS.wide / 2 + 0.15;

const columnsOn = (wide: number) =>
  Array.from(
    { length: Math.floor((wide - 6.6) / ACROSS) },
    (_, index) => 0.95 + index * ACROSS
  );

const stageOn = ({ d, w }: Site["main"], rows: number) =>
  Array.from({ length: rows }, (_, row) =>
    columnsOn(w).flatMap((column) => {
      const x = column + (row % 2) * (ACROSS / 2);

      return row > 0 || !isOnSteps(x)
        ? [{ x, y: 0, yaw: 0, z: d - 0.58 - row * DOWN } satisfies Pose]
        : [];
    })
  ).flat();

const stageRows = (wide: number, count: number) => {
  const columns = columnsOn(wide);
  const first = columns.filter((x) => !isOnSteps(x)).length;

  return 1 + Math.max(0, Math.ceil((count - first) / columns.length));
};

const circlesIn = ({ d, w }: Pick<Site["garden"], "d" | "w">) => {
  const all: Vec2[] = [];

  for (let z = 0.45; z + CIRCLE.d < d; z += CIRCLE.d) {
    const from = z + CIRCLE.d < GARDEN.d ? GARDEN.w : 0.2;

    for (let x = from; x + CIRCLE.w < w - 0.1; x += CIRCLE.w) {
      all.push([x + CIRCLE.w / 2, z + CIRCLE.d / 2 + 0.2]);
    }
  }

  return all;
};

const gardenFor = (count: number, wide: number) => {
  const sizes = [GARDEN.w, wide - PAD.side - PAD.r - 0.3];

  return sizes.map((w) => {
    let d: number = GARDEN.d;

    while (circlesIn({ d, w }).length < count) {
      d += CIRCLE.d;
    }

    return { d, w: count === 0 ? GARDEN.w : w };
  });
};

const hullOf = ({ deep, garden, lift, main, pad, room, wall }: Site) =>
  [
    [0, 0, 0],
    [0, SIGN.y + SIGN.high / 2 - 0.4, 0.4],
    [wall / 2 + SIGN.wide / 2, SIGN.y + SIGN.high / 2, SIGN.z],
    [lift + 0.8, 5.2, 0.6],
    [main.w, 2.2, 0],
    [main.w, 1, ROOM.z],
    [room.x, ROOM.high, ROOM.z],
    [0, DEEP, garden.z + garden.d],
    [garden.w, DEEP, garden.z + garden.d],
    [pad.x + PAD.r, 0, pad.z + 1.2],
    [pad.x + 0.8, -0.2, deep],
  ] satisfies readonly Vec3[];

const sizeIn = ({ deep, main: { w } }: Site, ratio: number) => {
  const yaw = ratio < NARROW ? LENS.narrow : LENS.yaw;
  const across = w * Math.cos(yaw) + deep * Math.sin(yaw);

  const up =
    (w * Math.sin(yaw) + deep * Math.cos(yaw)) * Math.sin(LENS.pitch) +
    TALL * Math.cos(LENS.pitch);

  return Math.min(ratio / across, 1 / up);
};

const add = (machines: readonly Own[], kind: keyof Need) =>
  machines.reduce((sum, { need }) => sum + need[kind], 0);

interface Laid {
  readonly circles: readonly Vec2[];
  readonly isHome: boolean;
  readonly site: Site;
  readonly stage: readonly Pose[];
  readonly tables: readonly Table[];
}

const homeFor = (machines: readonly Own[], columns: number) => {
  const tables = machines.length === 0 ? FREE : homeOf(machines);

  const isIn =
    add(machines, "front") <= EDGE.length &&
    add(machines, "rest") <= GARDEN_RESTS.length + inHouse.length &&
    columns === TABLE.columns;

  if (tables === null || !isIn) {
    return null;
  }

  return {
    tables,
    circles: [],
    isHome: true,
    site: siteOf(LEAST, { d: GARDEN.d, w: GARDEN.w }, columns),
    stage: EDGE.map(([x, z]) => ({ x, z, y: 0, yaw: 0 })),
  } satisfies Laid;
};

const hallFor = (machines: readonly Own[], columns: number, ratio: number) => {
  const order = inOrder(machines);
  const room = siteOf(LEAST, GARDEN, columns).room.w;
  const fronts = add(machines, "front") + Math.ceil(machines.length / 3);
  const spare = add(machines, "rest") + 1 - GARDEN_RESTS.length;
  const count = Math.max(0, Math.ceil(spare / CIRCLE_RESTS.length));
  let best: Laid | null = null;
  let most = 0;

  for (let w: number = LEAST.w; w < WIDEST; w += 0.5) {
    const laid = rowsOn(order, w, room);

    if (laid !== null) {
      const rows = stageRows(w, fronts);
      const d = Math.max(LEAST.d, laid.deep + 0.55 + rows * DOWN);

      for (const garden of gardenFor(count, w)) {
        const site = siteOf({ d, w }, garden, columns);
        const size = sizeIn(site, ratio);

        if (size > most) {
          most = size;
          best = {
            site,
            circles: circlesIn(garden).slice(0, count),
            isHome: false,
            stage: stageOn(site.main, rows),
            tables: laid.tables,
          };
        }
      }
    }
  }

  return best;
};

const restsOf = ({ circles, isHome, site }: Laid) => {
  const { z: from } = site.garden;

  return [
    ...GARDEN_RESTS.map((rest) => ({ ...rest, z: rest.z + from })),
    ...(isHome ? inHouse : []),
    ...circles.flatMap(([x, z]) =>
      CIRCLE_RESTS.map(
        ([dx, dz, yaw]) =>
          ({
            yaw,
            kind: "bag",
            x: x + dx,
            y: GARDEN.y,
            z: from + z + dz,
          }) satisfies Rest
      )
    ),
  ] satisfies readonly Rest[];
};

interface Asks {
  readonly count: number;
  readonly name: string;
}

const shared = (all: readonly Pose[], machines: readonly Asks[]) => {
  const needed = machines.reduce((sum, { count }) => sum + count, 0);
  const spare = Math.max(0, all.length - needed) / Math.max(1, machines.length);
  const own = new Map<string, Seat[]>();
  const left: Pose[] = [];
  let at = 0;

  for (const [index, { count, name }] of machines.entries()) {
    const until = at + count;

    const next =
      until + Math.floor(spare * (index + 1)) - Math.floor(spare * index);

    own.set(name, all.slice(at, until).map(seatAt));
    left.push(...all.slice(until, next));
    at = next;
  }

  left.push(...all.slice(at));

  for (const [index, pose] of left.entries()) {
    const { name = "" } = machines[index % machines.length] ?? {};

    own.get(name)?.push(seatAt(pose));
  }

  return own;
};

const spotOf = ({ x, z }: Pick<Pose, "x" | "z">) =>
  `${x.toFixed(2)} ${z.toFixed(2)}`;

const sharedAfter = (
  all: readonly Pose[],
  machines: readonly Asks[],
  had: ReadonlyMap<string, readonly Seat[]>
) => {
  const spots = new Set(all.map(spotOf));

  const isKept = ({ count, name }: Asks) => {
    const seats = had.get(name) ?? [];

    return (
      seats.length >= count && seats.every((seat) => spots.has(spotOf(seat)))
    );
  };

  const kept = machines.filter(isKept);

  const taken = new Set(
    kept.flatMap(({ name }) => (had.get(name) ?? []).map(spotOf))
  );

  const free = all.filter((pose) => !taken.has(spotOf(pose)));
  const others = machines.filter((each) => !isKept(each));

  return others.reduce((sum, { count }) => sum + count, 0) > free.length
    ? shared(all, machines)
    : new Map([
        ...shared(free, others),
        ...kept.map(({ name }) => [name, had.get(name) ?? []] as const),
      ]);
};

const seatsFor = (
  { stage, tables }: Laid,
  rests: readonly Rest[],
  machines: readonly Own[],
  before: Floor | null
) => {
  const order = machines
    .map(({ need, room: { name } }) => ({
      name,
      need,
      x: tables.find((table) => table.name === name)?.x ?? 0,
    }))
    .toSorted((one, other) => one.x - other.x);

  const sharedOf = (kind: "front" | "rest", all: readonly Pose[]) =>
    sharedAfter(
      all,
      order.map(({ name, need }) => ({ count: need[kind], name })),
      new Map(
        [...(before?.seats ?? [])].map(([name, seats]) => [name, seats[kind]])
      )
    );

  const fronts = sharedOf(
    "front",
    stage.toSorted((one, other) => one.x - other.x)
  );

  const naps = sharedOf("rest", rests);

  return new Map(
    order.map(({ name }) => [
      name,
      {
        bench: tables.flatMap(({ form, seats, x, z, ...table }) =>
          table.name === name
            ? placesAt(form, seats).map((place) =>
                seatAt({ ...place, x: x + place.x, z: z + place.z })
              )
            : []
        ),
        front: fronts.get(name) ?? [],
        rest: naps.get(name) ?? [],
      } satisfies Seats,
    ])
  );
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

const signOf = ({ form, x, z }: Table) => {
  const [dx, y, dz] = FORMS[form].sign;

  return [x + dx, y, z + dz] satisfies Vec3;
};

const placeOf = (table: Table) => {
  const [x, y, z] = signOf(table);
  const side = table.w * 0.3;

  return {
    anchors: [
      { at: [x, y + 0.34, z] },
      { at: [x - 0.9, y + 0.34, z] },
      { at: [x + 0.9, y + 0.34, z] },
      { at: [table.x + side, DESK, table.z + 0.3], isFoot: true },
      { at: [table.x - side, DESK, table.z + 0.3], isFoot: true },
    ],
    box: boxAt(table, 1.6),
    id: `machine:${table.name}`,
  } satisfies Place;
};

const stationsOf = (site: Site, hasBoard: boolean) => {
  const { lift, main, pad, room } = site;
  const [x, y, z] = tableIn(site);
  const wide = room.w / 2 - 0.9;

  return [
    ...(hasBoard
      ? [
          {
            anchors: [
              { at: [lift, 4, LIFT.d] },
              { at: [lift, 0.5, LIFT.d + LIFT.long], isFoot: true },
            ],
            box: boxAt(
              {
                d: LIFT.d + LIFT.long,
                w: LIFT.w,
                x: lift,
                z: (LIFT.d + LIFT.long) / 2,
              },
              3.6
            ),
            id: "board",
          } satisfies Place,
        ]
      : []),
    {
      anchors: [
        { at: [x + wide * 0.6, y - 0.06, z + 0.57], isFoot: true },
        { at: [x, y - 0.06, z + 0.57], isFoot: true },
        { at: [x + wide, y, z - 0.3] },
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
        { at: [pad.x + 2.15, PAD.y + 2.4, pad.z - 1.05] },
        { at: [pad.x, PAD.y - 0.2, pad.z + PAD.r], isFoot: true },
        { at: [main.w - 0.6, PAD.y, pad.z + 1.4], isFoot: true },
      ],
      box: boxAt({ d: PAD.r * 2, w: PAD.r * 2, x: pad.x, z: pad.z }, 2.8),
      id: "merged",
    },
  ] satisfies readonly Place[];
};

const sightsOf = ({ garden, wall }: Site) =>
  [
    {
      box: plate([wall / 2, SIGN.y - 0.6, SIGN.z], {
        high: SIGN.high + 1.6,
        wide: SIGN.wide + 0.6,
      }),
      id: "sign",
    },
    {
      box: boxAt(
        { d: 1.6, w: 2.6, x: PET.x, z: garden.z + PET.z },
        1,
        GARDEN.y
      ),
      id: "pet",
    },
  ] satisfies readonly Sight[];

const lotOf = ({ need: _, room, standing }: Own, at: number, table: Table) =>
  ({
    at,
    room,
    standing,
    benches: [],
    counter: 0,
    d: table.d,
    mat: null,
    w: table.w,
    x: table.x - table.w / 2,
    z: table.z - table.d / 2,
  }) satisfies Lot;

const onRollers = (lift: number, count: number) =>
  Array.from({ length: Math.max(ROLLERS * 2, count + 2) }, (_, index) => {
    const pile = Math.floor(index / (ROLLERS * TIERS));
    const layer = Math.floor((index % (ROLLERS * TIERS)) / ROLLERS);

    return {
      x: lift + (index % 2 === 0 ? -0.04 : 0.05) + pile * 0.95,
      y: (pile === 0 ? 0.5 : 0.02) + layer * 0.27,
      yaw: (index % 3) * 0.16 - 0.14,
      z: LIFT.d + LIFT.long - 0.36 - (index % ROLLERS) * 0.62,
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
        x: x + (column - (columns - 1) / 2) * TABLE.step + 0.25,
        y: y + Math.floor(index / cells.length) * 0.27,
        yaw: (index % 3) * 0.12 - 0.12,
        z: z + (row === 0 ? -0.2 : 0.2) + (column % 2) * 0.04,
      } satisfies Pose;
    }
  );
};

const freshFor = (scene: Scene, ratio: number, before: Floor | null) => {
  const machines = machinesOf(scene).map(
    ({ folks, room }) =>
      ({
        room,
        need: {
          front: folks.filter(
            ({ status }) => status === "blocked" || status === "failed"
          ).length,
          rest: folks.filter(({ status }) => status === "idle").length,
          work: folks.filter(({ status }) =>
            ["done", "unknown", "working"].includes(status)
          ).length,
        },
        standing: standingOf(room, folks),
      }) satisfies Own
  );

  const lying = (stop: string) =>
    scene.parcels.filter(({ at }) => at === stop).length;

  const columns = Math.max(
    TABLE.columns,
    Math.ceil(lying("pull-request") / (TIERS * 2))
  );

  const laid = homeFor(machines, columns) ?? hallFor(machines, columns, ratio);

  if (laid === null) {
    throw new Error("no floor is large enough");
  }

  const { circles, site, stage, tables } = laid;
  const rests = restsOf(laid);
  const named = tables.filter(({ isFirst, name }) => isFirst && name !== "");
  const { garden, lift, main, pad, room, wall } = site;
  const table = tableIn(site);
  const bring = { x: room.x + 0.42, y: 0, yaw: PI / 2, z: table[2] + 0.1 };
  const load = { x: pad.x - 0.9, y: PAD.y, yaw: 2.2, z: pad.z - 1.75 };

  return {
    circles,
    rests,
    site,
    stage,
    tables,
    ...waysOver({ circles, site, tables }),
    bay: { d: PAD.r * 2, w: PAD.r * 2, x: pad.x, z: pad.z },
    board: scene.hasBoard
      ? {
          columns: ROLLERS,
          d: LIFT.long,
          high: 2,
          w: 1,
          x: lift,
          z: LIFT.d + LIFT.long / 2,
        }
      : null,
    d: site.deep,
    door: { x: wall - 0.05, y: 0, yaw: 0, z: 1.75 },
    floors: [
      { d: main.d, w: main.w, x: main.w / 2, y: 0, z: main.d / 2 },
      {
        d: garden.d,
        w: garden.w,
        x: garden.w / 2,
        y: GARDEN.y,
        z: garden.z + garden.d / 2,
      },
    ],
    hull: hullOf(site),
    lanes: [],
    lots: machines.flatMap((own, at) => {
      const first = named.find(({ name }) => name === own.room.name);

      return first === undefined ? [] : [lotOf(own, at, first)];
    }),
    places: [...named.map(placeOf), ...stationsOf(site, scene.hasBoard)],
    road: { d: 0, w: main.w, x: main.w / 2, z: site.deep },
    rows: 1,
    scale: { d: ROOM.d, w: room.w, x: room.x + room.w / 2, z: table[2] },
    seats: seatsFor(laid, rests, machines, before),
    shelves: { columns, d: 1, high: 2, w: 3.2, x: table[0], z: table[2] },
    sights: sightsOf(site),
    signs: [
      ...slices(
        plate([wall / 2, SIGN.y, SIGN.z], { high: 1.2, wide: SIGN.wide })
      ),
      ...named.map((own) => plate(signOf(own), { high: 0.7, wide: 2.4 })),
      ...slices(
        plate([room.x + room.w / 2 - 0.5, ROOM.high + 0.33, ROOM.z], {
          high: 0.5,
          wide: 2.7,
        })
      ),
      ...slices(
        boxAt(
          { d: 0.7, w: room.w - 1.6, x: table[0], z: table[2] },
          TABLE.high + 0.3,
          TABLE.high
        )
      ),
    ],
    slips: { d: 1, w: 2, x: pad.x, z: pad.z - PAD.r },
    stands: {
      board: {
        bring,
        fetch: { x: lift - 0.85, y: 0, yaw: PI / 2, z: LIFT.d + 1.6 },
        slots: onRollers(lift, lying("board")),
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
  const fresh = freshFor(scene, ratio, before);

  return before === null ||
    !isRoomFor(scene, before) ||
    isTooLarge(before, fresh)
    ? fresh
    : before;
};
