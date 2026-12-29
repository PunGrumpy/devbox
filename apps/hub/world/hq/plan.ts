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
  FORMS,
  GARDEN,
  LIFT,
  MAIN,
  PAD,
  RESTS,
  ROOM,
  WALL,
} from "@/world/hq/floor";
import type { Corner, Floor, FormId } from "@/world/hq/floor";
import { heightAt, wayOver } from "@/world/hq/way";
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
} as const;

/** Where the cat of the house is. */
export const PET = { x: 8.55, y: GARDEN.y, z: 12.75 } as const;

const seat = (pose: Pose) =>
  ({
    host: null,
    x: pose.x,
    y: pose.y,
    yaw: pose.yaw,
    z: pose.z,
  }) satisfies Seat;

const formsFor = (scene: Scene) => {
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

  return forms;
};

const seatsFor = (scene: Scene, corners: readonly Corner[]) => {
  const rests = RESTS.map(seat);
  const fronts = EDGE.map(([x, z, yaw]) => seat({ x, y: 0, yaw, z }));
  const machines = machinesOf(scene);

  const taken = (kind: "front" | "rest", name: string) =>
    machines
      .find(({ room }) => room.name === name)
      ?.folks.filter(({ status }) =>
        kind === "rest"
          ? status === "idle"
          : status === "blocked" || status === "failed"
      ).length ?? 0;

  const shareOf = (kind: "front" | "rest", all: Seat[]) => {
    const spare = Math.max(
      0,
      all.length - corners.reduce((sum, { name }) => sum + taken(kind, name), 0)
    );

    return corners.map(({ form, name }, index) =>
      all.splice(
        0,
        form === "bench"
          ? 0
          : taken(kind, name) + (index === 0 ? Math.ceil(spare / 2) : 1)
      )
    );
  };

  const front = shareOf("front", fronts);
  const rest = shareOf("rest", rests);

  return new Map(
    corners.map(({ form, name, x, z }, index) => [
      name,
      {
        bench: FORMS[form].map((place) =>
          seat({ ...place, x: x + place.x, z: z + place.z })
        ),
        front: front[index] ?? [],
        rest: rest[index] ?? [],
      } satisfies Seats,
    ])
  );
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

const PLACES = [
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
      { d: ROOM.d, w: ROOM.w, x: ROOM.x + ROOM.w / 2, z: ROOM.z + ROOM.d / 2 },
      ROOM.high
    ),
    id: "pull-request",
  },
] satisfies readonly Place[];

const HULL = [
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

const SIGHTS = [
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

const freshFor = (scene: Scene) => {
  const forms = formsFor(scene);

  const corners = scene.rooms.flatMap(({ name }) => {
    const form = forms.get(name);

    return form === undefined
      ? []
      : [{ ...CORNERS[form], form, name } satisfies Corner];
  });

  const byName = new Map(scene.rooms.map((room) => [room.name, room]));

  const lots = corners.flatMap((corner, at) => {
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
    door: { x: STAIRS.x, y: 0, yaw: 0, z: STAIRS.z },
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
    hull: HULL,
    lanes: [],
    places: [...corners.map(placeOf), ...PLACES],
    road: { d: 0, w: MAIN.w, x: MAIN.w / 2, z: ALL_DEEP },
    rows: 1,
    scale: { d: 0.8, w: 0.8, x: table.x - 1.35, z: table.z },
    seats: seatsFor(scene, corners),
    shelves: { columns: 6, d: 1, high: 2, w: 3.2, x: table.x, z: table.z },
    sights: SIGHTS,
    signs: [
      plate([SIGN.x, SIGN.y, SIGN.z], SIGN),
      ...corners.map(({ x, z }) =>
        plate([x, 2.4, z - 0.4], { high: 0.7, wide: 2.4 })
      ),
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
        slots: Array.from({ length: 12 }, (_, index) => ({
          x: table.x - 0.62 + (index % 6) * 0.46,
          y: table.y + Math.floor(index / 6) * 0.27,
          yaw: (index % 3) * 0.1 - 0.1,
          z: table.z + (index % 2 === 0 ? -0.1 : 0.12),
        })),
      },
    },
    w: MAIN.w,
    way: wayOver,
  } satisfies Floor;
};

/** Where one comes up to the floor: by the stairs beside the glass wall. */
export const STAIRS = { x: WALL.w - 0.05, z: 1.75 } as const;

/** Lays out the top floor. It stays as it was `before` while everybody has a place in it. */
export const planFloor = (scene: Scene, _: number, before: Floor | null) =>
  before !== null && stillHolds(scene, before) ? before : freshFor(scene);
