import type {
  Anchor,
  Box,
  Layout,
  Place,
  Pose,
  Scene,
  Seat,
  Seats,
  Stand,
  Vec2,
  Vec3,
} from "@/world/engine/types";
import {
  deg,
  groundAt,
  MIDDLE,
  roundAt,
  yawOf,
} from "@/world/control/frame";
import {
  BOARD,
  costAt,
  DEEP,
  FLOOR,
  highAt,
  LOAD,
  PAD,
  PIT,
  RAIL,
  TABLE,
  WALL,
} from "@/world/control/site";
import type { Desk, Room } from "@/world/control/site";
import { waysOver } from "@/world/control/way";
import { rackFor } from "@/world/town/drafts";
import type { Machine } from "@/world/town/drafts";
import { machinesOf, NO_SEATS, stillHolds } from "@/world/town/plan";
import type { Patch, Rack } from "@/world/town/plan";

const APART = 0.98;
const ARC = deg(190);
const SPARE = 1;

const LARGE = [
  { turn: deg(-4), u: -2.75, v: -0.85 },
  { turn: deg(6), u: 2.55, v: -1.15 },
] as const;

const SMALL = [
  { turn: 0, u: 0.1, v: -4.75 },
  { turn: deg(38), u: 5.55, v: -2.5 },
  { turn: deg(-38), u: -5.55, v: -2.9 },
] as const;

const seat = ([u, v]: Vec2, y: number, turn: number) => {
  const [x, z] = groundAt(u, v);

  return { host: null, x, y, yaw: yawOf(turn), z } satisfies Seat;
};

/** Somebody at `at` who looks at `to`. */
const seeing = (at: Vec2, to: Vec2, y: number) =>
  seat(at, y, Math.atan2(to[0] - at[0], to[1] - at[1]));

const benchAt = ({ half, r, turn, u, v }: Desk, count: number) =>
  Array.from({ length: count }, (_, index) => {
    const part = count === 1 ? 0 : index / (count - 1) - 0.5;
    const at = roundAt([u, v], r, turn + part * 2 * half);

    return seeing(at, [u, v + r * 0.75], 0);
  });

const PIT_AT: Vec2 = [PIT.u, PIT.v];

const sofa = (degrees: number) =>
  seeing(roundAt(PIT_AT, 1.9, deg(degrees)), PIT_AT, PIT.seat);

const onRug = (far: number, degrees: number, turn: number) =>
  seat(roundAt(PIT_AT, far, deg(degrees)), PIT.floor, deg(turn));

/** Where those who rest lie about, in twos and threes. */
const RESTS = [
  [
    sofa(-101),
    sofa(-79),
    onRug(1.4, 196, 28),
    sofa(-30),
    onRug(1.34, 232, -34),
    seat([4.35, 5.4], 0, deg(98)),
    sofa(-8),
    onRug(1.2, 160, -8),
  ],
  [
    sofa(-52),
    onRug(1.62, 142, -26),
    sofa(92),
    seat([4.05, 4.5], 0, deg(84)),
    onRug(1.1, 96, 24),
    sofa(14),
    onRug(1.62, 214, 14),
    sofa(-122),
    onRug(1.2, -60, 20),
  ],
] as const;

const deskOf = (machine: Machine, isLarge: boolean, index: number) => {
  const { at, folks, room, standing } = machine;

  const spot = isLarge
    ? (LARGE[index % LARGE.length] ?? LARGE[0])
    : (SMALL[index % SMALL.length] ?? SMALL[0]);

  const seats =
    folks.filter(({ status }) =>
      ["done", "unknown", "working"].includes(status)
    ).length + SPARE;

  const r = isLarge ? Math.max(1.75, ((seats - 1) * APART) / ARC) : 1.1;
  const half = isLarge ? Math.min(ARC / 2, ((seats - 1) * APART) / r / 2) : 0;
  const [x, z] = groundAt(spot.u, spot.v);
  const reach = r + 0.5;

  const desk = {
    at,
    benches: [],
    counter: 0,
    d: reach * 2,
    half: Math.max(half, isLarge ? deg(72) : 0),
    isLarge,
    mat: null,
    r,
    room,
    standing,
    turn: spot.turn,
    u: spot.u,
    v: spot.v,
    w: reach * 2,
    x: x - reach,
    z: z - reach,
  } satisfies Desk;

  return { desk, seats };
};

/** Those who wait stand along the balcony, each machine with its own. */
const frontsOf = (machines: readonly Machine[]) => {
  const wants = machines.map(({ folks, need }) =>
    folks.length === 0
      ? 0
      : Math.max(
          1,
          folks.filter(({ status }) => status === "blocked").length +
            Number(need.fronts > 0)
        )
  );

  const all = wants.reduce((sum, count) => sum + count, 0);
  const step = (RAIL.to - RAIL.from - deg(6)) / Math.max(1, all - 1);
  let next = 0;

  return wants.map((count) =>
    Array.from({ length: count }, () => {
      const angle = RAIL.from + deg(3) + next * Math.min(step, deg(8.2));

      next += 1;

      return seat(
        [Math.sin(angle) * 8.22, Math.cos(angle) * 8.22],
        RAIL.floor,
        0
      );
    })
  );
};

const seatsOf = (
  { desk, seats }: ReturnType<typeof deskOf>,
  front: readonly Seat[],
  index: number
) => {
  if (!desk.isLarge) {
    return NO_SEATS;
  }

  const { r, u, v } = desk;

  return {
    front,
    bench: benchAt(desk, seats),
    broke: [
      seat([u + 0.3, v + Math.min(0.75, r - 1.35)], 0, deg(-6)),
      seat([u - 0.75, v + r * 0.7], 0, deg(20)),
      seat([u + 1.1, v + r * 0.75], 0, deg(-20)),
    ],
    rest: RESTS[index % RESTS.length] ?? [],
  } satisfies Seats;
};

const rackAt = (
  count: number,
  tiers: number,
  { u, v }: { readonly u: number; readonly v: number }
) => {
  const [x, z] = groundAt(u, v);

  return { ...rackFor(count, tiers), d: 1.4, x, z } satisfies Rack;
};

/** A point of a thing that stands turned in the room. */
export const onto = (
  { turn, u, v }: { readonly turn: number; readonly u: number; readonly v: number },
  [right, front]: Vec2
) =>
  [
    u + Math.cos(turn) * right + Math.sin(turn) * front,
    v - Math.sin(turn) * right + Math.cos(turn) * front,
  ] satisfies Vec2;

/** Where work lies on the counter of the board, and on the light table. */
export const LIES = {
  board: { high: 0.62, rows: [0.62], step: 0.56, wide: 5 },
  table: { high: 0.9, rows: [-0.28, 0.26], step: 0.54, wide: 4 },
};

const slotsOn = (
  spot: { readonly turn: number; readonly u: number; readonly v: number },
  { high, rows, step, wide }: (typeof LIES)["board"],
  count: number
) => {
  const each = rows.length * wide;

  return Array.from({ length: Math.max(each, count) }, (_, index) => {
    const layer = Math.floor(index / each);
    const row = rows[Math.floor((index % each) / wide)] ?? 0;
    const column = (index % wide) - (wide - 1) / 2;
    const [x, z] = groundAt(...onto(spot, [column * step, row]));

    return {
      x,
      y: high + layer * 0.27,
      yaw: yawOf(spot.turn),
      z,
    } satisfies Pose;
  });
};

const poseOf = (at: Vec2, y: number, turn: number) => {
  const { x, yaw, z } = seat(at, y, turn);

  return { x, y, yaw, z } satisfies Pose;
};

const { PI } = Math;

const standAt = (
  spot: { readonly turn: number; readonly u: number; readonly v: number },
  lies: (typeof LIES)["board"],
  { count, front }: { count: number; front: number }
) =>
  ({
    bring: poseOf(onto(spot, [0, front]), 0, spot.turn + PI),
    fetch: poseOf(onto(spot, [0.3, front]), 0, spot.turn + PI),
    slots: slotsOn(spot, lies, count),
  }) satisfies Stand;

const point = (u: number, v: number, y: number) => {
  const [x, z] = groundAt(u, v);

  return [x, y, z] satisfies Vec3;
};

const boxAt = (u: number, v: number, r: number, [low, high]: Vec2) => {
  const [x, z] = groundAt(u, v);

  return {
    max: [x + r, high, z + r],
    min: [x - r, low, z - r],
  } satisfies Box;
};

const overDesk = ({ isLarge, r, u, v }: Desk) =>
  (isLarge
    ? [
        { at: point(u - r - 0.2, v - 0.6, 1.5) },
        { at: point(u + 1.2, v - r - 0.3, 3.1) },
        { at: point(u, v + r * 0.6, 0), isFoot: true },
      ]
    : [
        { at: point(u, v, 1.7) },
        { at: point(u, v + 0.9, 0), isFoot: true },
      ]) satisfies readonly Anchor[];

const placesOf = (desks: readonly Desk[], hasBoard: boolean) =>
  [
    ...desks.map(
      (desk) =>
        ({
          anchors: overDesk(desk),
          box: boxAt(desk.u, desk.v, desk.isLarge ? desk.r + 0.4 : 1.15, [
            0,
            desk.isLarge ? 2.6 : 1.6,
          ]),
          id: `machine:${desk.room.name}`,
        }) satisfies Place
    ),
    ...(hasBoard
      ? [
          {
            anchors: [
              { at: point(BOARD.u - 0.4, BOARD.v, 3.3) },
              { at: point(BOARD.u, BOARD.v + 1.1, 0), isFoot: true },
            ],
            box: boxAt(BOARD.u, BOARD.v, 1.4, [0, 3.2]),
            id: "board",
          } satisfies Place,
        ]
      : []),
    {
      anchors: [
        { at: point(PAD.u + 0.2, PAD.v + PAD.r, PAD.floor), isFoot: true },
        { at: point(PAD.u, PAD.v, 5.4) },
      ],
      box: boxAt(PAD.u, PAD.v, PAD.r, [PAD.floor, 5]),
      id: "merged",
    },
    {
      anchors: [
        { at: point(TABLE.u + 1.4, TABLE.v - 0.4, 1) },
        { at: point(TABLE.u, TABLE.v + 0.8, 0), isFoot: true },
      ],
      box: boxAt(TABLE.u, TABLE.v, 1.5, [0, 2.6]),
      id: "pull-request",
    },
  ] satisfies readonly Place[];

const HULL = [
  point(-PIT.outer + PIT.u, PIT.v - 0.6, DEEP),
  point(PIT.u - 1, PIT.v + PIT.outer, DEEP),
  point(PIT.u + 1.6, PIT.v + PIT.outer - 0.4, DEEP),
  point(PAD.u + 1, PAD.v + PAD.r, DEEP),
  point(PAD.u + PAD.r, PAD.v, DEEP),
  point(PAD.u + 0.6, PAD.v, 5),
  point(-FLOOR, 0, 2),
  point(-4, -6, WALL.high + 1.2),
  point(4, -6, WALL.high + 1.2),
  point(0, -7.2, WALL.high + 1.9),
] satisfies readonly Vec3[];

const patchAt = (u: number, v: number, size: number) => {
  const [x, z] = groundAt(u, v);

  return { d: size, w: size, x, z } satisfies Patch;
};

const SIZE = { d: 17.6, w: 18.6 };

const fresh = (scene: Scene) => {
  const machines = machinesOf(scene);
  let large = 0;
  let small = 0;

  const placed = machines.map((machine) => {
    const isLarge = machine.folks.length > 0;
    const index = isLarge ? large : small;

    if (isLarge) {
      large += 1;
    } else {
      small += 1;
    }

    return { ...deskOf(machine, isLarge, index), index };
  });

  const desks = placed.map(({ desk }) => desk);
  const fronts = frontsOf(machines);

  const count = (stop: string) =>
    scene.parcels.filter(({ at }) => at === stop).length;

  const load = poseOf(LOAD, PAD.floor, deg(118));
  const { d, w } = SIZE;

  const seats = new Map(
    placed.map((own, at) => [
      own.desk.room.name,
      seatsOf(own, fronts[at] ?? [], own.index),
    ])
  );

  const [doorX, doorZ] = groundAt(-6.5, 3);

  const layout = {
    door: { x: doorX, y: 0, yaw: yawOf(deg(90)), z: doorZ },
    ground: highAt,
    hull: HULL,
    places: placesOf(desks, scene.hasBoard),
    seats,
    sights: [
      {
        box: {
          max: [MIDDLE.x + 5, WALL.high + 2, MIDDLE.z - 3],
          min: [MIDDLE.x - 3, WALL.high - 1, MIDDLE.z - 7],
        },
        id: "sign",
      },
    ],
    signs: [],
    stands: {
      board: scene.hasBoard
        ? standAt(BOARD, LIES.board, { count: count("board"), front: 1.35 })
        : null,
      merged: { bring: load, fetch: load, slots: [] },
      "pull-request": standAt(TABLE, LIES.table, {
        count: count("pull-request"),
        front: 1.2,
      }),
    },
    way: waysOver(w, d + 2, costAt(desks)),
  } satisfies Layout;

  return {
    ...layout,
    bay: patchAt(PAD.u, PAD.v, PAD.r * 2),
    board: scene.hasBoard ? rackAt(count("board"), 1, BOARD) : null,
    d,
    desks,
    lanes: [],
    lots: desks,
    road: { d, w, x: w / 2, z: d / 2 },
    rows: 1,
    scale: patchAt(TABLE.u, TABLE.v, 1),
    shelves: rackAt(count("pull-request"), 2, TABLE),
    slips: patchAt(PAD.u, PAD.v, 1),
    tall: 4,
    w,
  } satisfies Room;
};

/** Lays out the room. It stays as it was `before` while everybody has a place in it. */
export const planRoom = (scene: Scene, _ratio: number, before: Room | null) =>
  before !== null && stillHolds(scene, before) ? before : fresh(scene);
