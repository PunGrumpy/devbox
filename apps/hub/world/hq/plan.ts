import type {
  Box,
  Place,
  Pose,
  Room,
  Scene,
  Seat,
  Seats,
  Sight,
  Vec3,
} from "@/world/engine/types";
import {
  ALL_DEEP,
  CORNERS,
  DEEP,
  EDGE,
  formOf,
  GARDEN,
  grow,
  GROWN,
  HIGHS,
  LIFT,
  longerFor,
  MAIN,
  PAD,
  RESTS,
  ROOM,
  WALL,
} from "@/world/hq/floor";
import type { Corner, Floor, FormId } from "@/world/hq/floor";
import { heightAt, lay, wayOver } from "@/world/hq/way";
import { plate } from "@/world/town/places";
import { machinesOf, stillHolds } from "@/world/town/plan";
import type { Lot } from "@/world/town/plan";

const { PI } = Math;
const ORDER = ["ring", "long", "high", "bench"] as const satisfies FormId[];

/** The sign over the glass wall. */
export const SIGN = {
  high: 1.75,
  wide: 8.4,
  x: 5.1,
  y: 4.55,
  z: 0.62,
};

/** Where the cat of the house is. */
export const PET = { x: 8.55, y: GARDEN.y, z: 12.75 };

const seat = (pose: Pose) =>
  ({
    host: null,
    x: pose.x,
    y: pose.y,
    yaw: pose.yaw,
    z: pose.z,
  }) satisfies Seat;

type Need = Record<"front" | "rest" | "work", number>;

const needOf = (folks: Scene["folks"], name: string) => {
  const own = folks.filter(({ machine }) => machine === name);
  const count = (...all: string[]) =>
    own.filter(({ status }) => all.includes(status)).length;

  return {
    front: count("blocked", "failed"),
    rest: count("idle"),
    work: count("working", "done", "unknown"),
  } satisfies Need;
};

interface Table {
  readonly d: number;
  readonly form: FormId;
  readonly isFirst: boolean;
  readonly name: string;
  readonly seats: number;
  readonly w: number;
}

const LONGEST = 14;

const tableOf = (name: string, form: FormId, seats: number, isFirst: boolean) =>
  ({
    ...CORNERS[form],
    form,
    isFirst,
    name,
    seats,
    w: CORNERS[form].w + (form === "long" ? longerFor(seats) : 0),
  }) satisfies Table;

/** The tables of one machine: one that fits those who work there, or a ring and long ones for many. */
const tablesOf = (
  name: string,
  isOff: boolean,
  work: number,
  isLargest: boolean
) => {
  if (isOff) {
    return [tableOf(name, "bench", 0, true)];
  }

  if (work <= 3 && !isLargest) {
    return [tableOf(name, "high", 3, true)];
  }

  if (work <= 6 && !isLargest) {
    return [tableOf(name, "long", 6, true)];
  }

  const all = [tableOf(name, "ring", 8, true)];

  for (let left = work - 8; left > 0; left -= LONGEST) {
    all.push(
      tableOf(
        name,
        "long",
        Math.max(6, Math.min(LONGEST, left + (left % 2))),
        false
      )
    );
  }

  return all;
};

const RIGHT = 5.1;
const BACK = 1.55;
const APART = 0.45;

/** Lays the tables in rows on a floor that is `wide`, the low ones at the back. */
const rowsOn = (tables: readonly Table[], wide: number) => {
  const order = tables.toSorted((one, other) => one.d - other.d);
  const rows: {
    d: number;
    tables: Table[];
    until: number;
    w: number;
    z: number;
  }[] = [];
  let z = BACK;

  for (const table of order) {
    const row = rows.at(-1);

    if (row !== undefined && row.w + APART + table.w <= row.until) {
      row.tables.push(table);
      row.w += APART + table.w;
      row.d = Math.max(row.d, table.d);
    } else {
      z = row === undefined ? BACK : row.z + row.d + 0.3;
      rows.push({
        d: table.d,
        tables: [table],
        until: wide - 0.35 - (z < 8.2 ? RIGHT : 0.35),
        w: table.w,
        z,
      });
    }
  }

  const corners = rows.flatMap(({ d, tables: own, until, w, z: top }, at) => {
    const gap = Math.min(1.4, (until - w) / (own.length + 1));
    let x = 0.35 + (until - w - gap * (own.length - 1)) / 2;

    return own.map((table, index) => {
      const corner = {
        ...table,
        x: x + table.w / 2,
        z:
          top + d / 2 + (d - table.d) * 0.3 * ((index + at) % 2 === 0 ? 1 : -1),
      } satisfies Corner;

      x += table.w + gap;

      return corner;
    });
  });

  const last = rows.at(-1);

  return {
    corners,
    d: Math.max(9.6 - 1.55, last === undefined ? 0 : last.z + last.d),
    widest: Math.max(...rows.map(({ w }) => w)),
  };
};

const STAND = 1.12;

const standsAt = (wide: number, d: number, count: number) => {
  const across = Math.floor((wide - 1.4) / STAND);

  return Array.from({ length: count }, (_, index) => {
    const row = Math.floor(index / across);

    return [
      0.9 + (index % across) * STAND + (row % 2) * 0.5,
      d - 0.6 - row * 0.92,
      0,
    ] as const;
  });
};

/** The size at which all of a floor is in a view: how much of the view one metre takes. */
const largeness = (wide: number, deep: number, ratio: number) => {
  const across = wide * Math.cos(0.44) + deep * Math.sin(0.44);
  const up =
    (wide * Math.sin(0.44) + deep * Math.cos(0.44)) * Math.sin(0.68) + 5.4;

  return Math.min(ratio / across, 1 / up);
};

const laidFor = (scene: Scene, ratio: number) => {
  const machines = machinesOf(scene);
  const needs = new Map(
    machines.map(({ room: { name } }) => [name, needOf(scene.folks, name)])
  );
  const most = Math.max(...[...needs.values()].map(({ work }) => work));
  const largest = [...needs].find(([, { work }]) => work === most)?.[0];
  const tables = machines.flatMap(({ room }) =>
    tablesOf(
      room.name,
      room.kind === "off",
      needs.get(room.name)?.work ?? 0,
      room.name === largest
    )
  );
  const front = [...needs.values()].reduce((sum, own) => sum + own.front, 0);
  const rest = [...needs.values()].reduce((sum, own) => sum + own.rest, 0);
  const widest = Math.max(16.2, ...tables.map(({ w }) => w + 1 + RIGHT));
  let best: {
    deck: number;
    deep: number;
    laid: ReturnType<typeof rowsOn>;
    size: number;
    wide: number;
  } | null = null;

  for (let wide = widest; wide < 46; wide += 0.6) {
    const laid = rowsOn(tables, wide);
    const across = Math.floor((wide - 1.4) / STAND);
    const rows = Math.max(1, Math.ceil((front + 2) / across));
    const deep = laid.d + 0.7 + rows * 0.92;
    const spare = Math.max(0, rest - 14);
    const deck = Math.min(
      wide - 5.9 - 9.1 - 0.3,
      spare === 0 ? 0 : Math.ceil(spare / 9) * 3.7 + 0.3
    );
    const size = largeness(wide, deep + 5.4, ratio);

    if (
      deck >= 0 &&
      (best === null || size > best.size) &&
      Math.floor(deck / 3.7) * 9 >= spare
    ) {
      best = { deck, deep, laid, size, wide };
    }
  }

  return { best, front, needs, rest };
};

const seatsFor = (
  corners: readonly Corner[],
  needs: ReadonlyMap<string, Need>
) => {
  const rests = RESTS.map(seat);
  const fronts = EDGE.map(([x, z, yaw]) => seat({ x, y: 0, yaw, z }));
  const names = [...new Set(corners.map(({ name }) => name))];
  const middle = (name: string) =>
    corners.find((corner) => corner.name === name)?.x ?? 0;
  const byPlace = names.toSorted((one, other) => middle(one) - middle(other));
  const seats = new Map<string, Seats>();

  for (const name of byPlace) {
    const { front = 0, rest = 0 } = needs.get(name) ?? {};

    seats.set(name, {
      bench: corners
        .filter((corner) => corner.name === name)
        .flatMap(({ form, seats: count, x, z }) =>
          formOf(form, count).map((place) =>
            seat({ ...place, x: x + place.x, z: z + place.z })
          )
        ),
      front: fronts.splice(0, front),
      rest: rests.splice(0, rest),
    });
  }

  return seats;
};

const lotOf = (corner: Corner, room: Room, at: number) =>
  ({
    at,
    benches: [],
    counter: 0,
    d: corner.d,
    mat: null,
    room,
    standing: room.kind,
    w: corner.w,
    x: corner.x - corner.w / 2,
    z: corner.z - corner.d / 2,
  }) satisfies Lot;

const boxAt = (
  { d, w, x, z }: { d: number; w: number; x: number; z: number },
  high: number,
  low = 0
) =>
  ({
    max: [x + w / 2, high, z + d / 2],
    min: [x - w / 2, low, z - d / 2],
  }) satisfies Box;

const placesNow = () =>
  [
    {
      anchors: [
        { at: [LIFT.x, 4.9, 0.6] },
        { at: [LIFT.x + 0.8, 0.1, LIFT.d + LIFT.long], isFoot: true },
      ],
      box: boxAt(
        {
          d: LIFT.d + LIFT.long,
          w: LIFT.w,
          x: LIFT.x,
          z: (LIFT.d + LIFT.long) / 2,
        },
        3.6
      ),
      id: "board",
    },
    {
      anchors: [
        { at: [PAD.x + 1.4, 3.1, PAD.z] },
        { at: [PAD.x, DEEP, PAD.z + PAD.r], isFoot: true },
      ],
      box: boxAt({ d: PAD.r * 2, w: PAD.r * 2, x: PAD.x, z: PAD.z }, 2.8),
      id: "merged",
    },
    {
      anchors: [
        { at: [ROOM.x + ROOM.w * 0.75, ROOM.high + 0.75, ROOM.z] },
        { at: [ROOM.x + 0.5, 0, ROOM.z + ROOM.d + 0.2], isFoot: true },
      ],
      box: boxAt(
        {
          d: ROOM.d,
          w: ROOM.w,
          x: ROOM.x + ROOM.w / 2,
          z: ROOM.z + ROOM.d / 2,
        },
        ROOM.high
      ),
      id: "pull-request",
    },
  ] satisfies readonly Place[];

const hullNow = () =>
  [
    [0, 0, 0],
    [0, SIGN.y + SIGN.high / 2 - 0.4, 0.4],
    [SIGN.x + SIGN.wide / 2, SIGN.y + SIGN.high / 2, SIGN.z],
    [LIFT.x + 0.8, 5.2, 0.6],
    [MAIN.w, 2.2, 0],
    [MAIN.w, 1, ROOM.z],
    [0, DEEP, GARDEN.z + GARDEN.d],
    [GARDEN.w, DEEP, GARDEN.z + GARDEN.d],
    [PAD.x + PAD.r, 0, PAD.z + 1.2],
    [PAD.x + 0.8, -0.2, PAD.z + PAD.r],
  ] satisfies readonly Vec3[];

const sightsNow = () =>
  [
    {
      box: plate([SIGN.x, SIGN.y - 0.6, SIGN.z], {
        high: SIGN.high + 1.6,
        wide: SIGN.wide + 0.6,
      }),
      id: "sign",
    },
    {
      box: boxAt({ d: 1.6, w: 2.6, x: PET.x, z: PET.z }, 1, PET.y),
      id: "pet",
    },
  ] satisfies readonly Sight[];

const placeOf = (corner: Corner) =>
  ({
    anchors: [
      { at: [corner.x, 2.9, corner.z - corner.d / 2] },
      { at: [corner.x, 0, corner.z + corner.d / 2], isFoot: true },
    ],
    box: boxAt(corner, 1.6),
    id: `machine:${corner.name}`,
  }) satisfies Place;

const smallFor = (scene: Scene) => {
  const left = new Set<FormId>(ORDER);
  const forms = new Map<string, FormId>();

  const byNeed = machinesOf(scene).toSorted(
    (one, other) =>
      Number(one.room.kind === "off") - Number(other.room.kind === "off") ||
      other.folks.length - one.folks.length
  );

  for (const { room } of byNeed) {
    const form: FormId | undefined =
      room.kind === "off" && left.has("bench") ? "bench" : [...left][0];

    if (form !== undefined) {
      left.delete(form);
      forms.set(room.name, form);
    }
  }

  return scene.rooms.flatMap(({ name }) => {
    const form = forms.get(name);

    return form === undefined
      ? []
      : [
          {
            ...CORNERS[form],
            form,
            isFirst: true,
            name,
            seats:
              form === "bench"
                ? 0
                : form === "ring"
                  ? 8
                  : form === "long"
                    ? 6
                    : 3,
          } satisfies Corner,
        ];
  });
};

const freshFor = (scene: Scene, ratio: number) => {
  const { best, front, needs, rest } = laidFor(scene, ratio);
  const isSmall =
    scene.rooms.length <= 4 &&
    rest <= 16 &&
    front <= 10 &&
    [...needs.values()].every(({ work }) => work <= 8);
  let corners: readonly Corner[] = [];

  HIGHS.splice(0);

  if (best === null || isSmall) {
    grow(0, 0, 0);
    corners = smallFor(scene);
  } else {
    grow(best.wide - 16.2, best.deep - 9.6, best.deck);
    corners = best.laid.corners;
    EDGE.splice(0, EDGE.length, ...standsAt(MAIN.w, MAIN.d, front + 2));

    const columns = Math.floor(best.deck / 3.7);

    for (let index = 0; index < columns * 9; index += 1) {
      const [column, row, one] = [
        Math.floor(index / 9),
        Math.floor((index % 9) / 3),
        index % 3,
      ];

      RESTS.push({
        kind: "bag",
        x: 9.6 + column * 3.7 + (one + 0.5) * 1.08 + (row % 2) * 0.25,
        y: GARDEN.y,
        yaw: [0.35, -0.1, -0.45][one] ?? 0,
        z: GARDEN.z + 1.15 + row * 1.35 + (one === 1 ? 0.28 : 0),
      });
    }
  }

  Object.assign(SIGN, { x: 5.1 + GROWN.x / 2 });
  Object.assign(PET, { z: 12.75 + GROWN.z });
  for (const { form, x, z } of corners) {
    if (form === "high") {
      HIGHS.push({ x, z });
    }
  }

  lay(corners);

  const byName = new Map(scene.rooms.map((room) => [room.name, room]));

  const lots = corners
    .filter(({ isFirst }) => isFirst)
    .flatMap((corner, at) => {
      const room = byName.get(corner.name);

      return room === undefined ? [] : [lotOf(corner, room, at)];
    });

  const table = {
    x: ROOM.x + ROOM.w / 2 + 0.15,
    y: 0.86,
    z: ROOM.z + ROOM.d / 2,
  };

  const bring = { x: ROOM.x + 0.42, y: 0, yaw: PI / 2, z: table.z + 0.1 };
  const load = { x: PAD.x - 0.9, y: PAD.y, yaw: 2.2, z: PAD.z - 1.75 };

  return {
    corners,
    lots,
    bay: { d: PAD.r * 2, w: PAD.r * 2, x: PAD.x, z: PAD.z },
    board: scene.hasBoard
      ? { columns: 4, d: LIFT.long, high: 2, w: 1, x: LIFT.x, z: LIFT.d + 1.2 }
      : null,
    d: ALL_DEEP,
    door: { x: WALL.w - 0.05, y: 0, yaw: 0, z: STAIRS.z },
    floors: [
      { d: MAIN.d, w: MAIN.w, x: MAIN.w / 2, y: 0, z: MAIN.d / 2 },
      {
        d: GARDEN.d,
        w: GARDEN.w,
        x: GARDEN.x + GARDEN.w / 2,
        y: GARDEN.y,
        z: GARDEN.z + GARDEN.d / 2,
      },
    ],
    ground: heightAt,
    hull: hullNow(),
    lanes: [],
    places: [
      ...corners.filter(({ isFirst }) => isFirst).map(placeOf),
      ...placesNow(),
    ],
    road: { d: 0, w: MAIN.w, x: MAIN.w / 2, z: ALL_DEEP },
    rows: 1,
    scale: { d: 0.8, w: 0.8, x: table.x - 1.35, z: table.z },
    seats: seatsFor(corners, needs),
    shelves: { columns: 6, d: 1, high: 2, w: 3.2, x: table.x, z: table.z },
    sights: sightsNow(),
    signs: [
      plate([SIGN.x, SIGN.y, SIGN.z], SIGN),
      ...corners
        .filter(({ isFirst }) => isFirst)
        .map(({ x, z }) => plate([x, 2.4, z - 0.4], { high: 0.7, wide: 2.4 })),
    ],
    slips: { d: 1, w: 2, x: PAD.x, z: PAD.z - PAD.r },
    stands: {
      board: {
        bring,
        fetch: { x: LIFT.x - 0.85, y: 0, yaw: PI / 2, z: LIFT.d + 1.6 },
        slots: [0, 1, 2, 3, 4, 5].map((index) => ({
          x: LIFT.x + (index % 2 === 0 ? -0.04 : 0.05),
          y: 0.5 + Math.floor(index / 4) * 0.27,
          yaw: (index % 3) * 0.16 - 0.14,
          z: LIFT.d + LIFT.long - 0.36 - (index % 4) * 0.62,
        })),
      },
      merged: { bring: load, fetch: load, slots: [] },
      "pull-request": {
        bring,
        fetch: bring,
        slots: Array.from({ length: 48 }, (_, index) => ({
          x: table.x - 0.62 + (index % 6) * 0.46,
          y: table.y + Math.floor(index / 12) * 0.27,
          yaw: (index % 3) * 0.1 - 0.1,
          z:
            table.z +
            (index % 12 < 6 ? 0.16 : -0.18) +
            (index % 2 === 0 ? -0.05 : 0.05),
        })),
      },
    },
    w: MAIN.w,
    way: wayOver,
  } satisfies Floor;
};

/** Where one comes up to the floor: by the stairs beside the glass wall. */
export const STAIRS = { x: WALL.w - 0.05, z: 1.75 };

/** Lays out the top floor. It stays as it was `before` while everybody has a place in it. */
export const planFloor = (scene: Scene, ratio: number, before: Floor | null) =>
  before !== null && stillHolds(scene, before)
    ? before
    : freshFor(scene, ratio);
