import type { Anchor, Box, Sight, Vec3 } from "@/world/engine/types";
import { placesWith, plate } from "@/world/town/places";
import type { Ground, Lot, Patch, Site } from "@/world/town/plan";

/** How high the floor of a box is, how far the road lies under the yard, and how deep the board goes. */
export const FLOOR = 0.14;
export const ROAD = -0.12;
export const DEEP = -0.72;

/** How high the walls of a box are, and its flap over them that has the name on it. */
export const WALL = { flap: 0.94, high: 1.16, near: 0.34, thick: 0.1 };

/** A box that is shut. */
export const SHUT = { d: 1.7, high: 1.3, w: 2.4 };

/** The ledge under the cork board and the steps where pull requests wait. */
export const TIERS = {
  board: [
    [0.98, -0.12],
    [0.52, 0.34],
  ],
  shelves: [
    [1.36, -0.42],
    [0.92, -0.02],
    [0.48, 0.42],
  ],
} as const;

const TOP = FLOOR + WALL.high;

/** Where the sign of the works stands, over the back of it. */
export const gateOf = (w: number) => {
  const wide = Math.min(7.4, w * 0.52);

  return { wide, high: wide / 5.4, x: w * 0.6, y: 3.05, z: 0.12 };
};

/** Where the pet of the works has its place: in the middle of a lane, where it is in the way. */
export const petAt = ({ lanes, lots, w }: Ground) =>
  ({
    d: 1.1,
    w: 1.3,
    x: w * (lots.length === 0 ? 0.26 : 0.53),
    z: (lanes.at(-2) ?? lanes.at(-1) ?? 5) + 0.05,
  }) satisfies Patch;

const overLot = ({ d, standing, w, x, z }: Lot) => {
  const middle = x + w / 2;

  return (
    standing === "open"
      ? [
          { at: [middle, TOP + WALL.flap, z - 0.1] },
          { at: [x + 0.25, TOP, z + 0.4] },
          { at: [x + w - 0.25, TOP, z + 0.4] },
        ]
      : [
          { at: [middle, SHUT.high + 0.1, z + 0.6] },
          { at: [middle, 0, z + d - 0.1], isFoot: true },
        ]
  ) satisfies readonly Anchor[];
};

const lotSign = ({ d, standing, w, x, z }: Lot) => {
  const middle = x + w / 2;

  return standing === "open"
    ? plate([middle, TOP + WALL.flap / 2, z], {
        high: WALL.flap,
        wide: Math.min(w, 4.6),
      })
    : plate([middle, SHUT.high * 0.45, z + d / 2 + SHUT.d / 2], {
        high: 0.7,
        wide: SHUT.w,
      });
};

const signsOf = ({ bay, board, lots, shelves, slips, w }: Ground) => {
  const gate = gateOf(w);

  return [
    ...lots.map(lotSign),
    plate([gate.x, gate.y, gate.z], gate),
    ...(board === null
      ? []
      : [
          plate([board.x, 1.8, board.z - 0.36], {
            high: 0.9,
            wide: Math.min(board.w, 2.3),
          }),
        ]),
    plate([shelves.x, 1.85, shelves.z - 0.64], {
      high: 0.6,
      wide: Math.min(shelves.w, 2.4),
    }),
    plate([slips.x, 1.2, slips.z], { high: 0.8, wide: slips.w }),
    plate([bay.x, ROAD + 1.3, bay.z], { high: 2.4, wide: 1.5 }),
  ] satisfies readonly Box[];
};

const sightsOf = (town: Ground) => {
  const gate = gateOf(town.w);
  const pet = petAt(town);

  return [
    {
      box: plate([gate.x, gate.y - 0.4, gate.z], {
        high: gate.high + 2,
        wide: gate.wide + 0.6,
      }),
      id: "sign",
    },
    {
      box: {
        max: [pet.x + 1.6, 1.5, pet.z + 1],
        min: [pet.x - 1.6, 0, pet.z - 1],
      },
      id: "pet",
    },
  ] satisfies readonly Sight[];
};

const hullOf = (town: Ground) => {
  const { road, w } = town;
  const deep = road.z + road.d / 2;
  const { high, wide, x, y, z } = gateOf(w);

  return [
    [0, 0, 0],
    [w, 1.5, 0],
    [0, DEEP, deep],
    [w, DEEP, deep],
    [0, 2.3, 0.4],
    [w, DEEP, 0],
    [x - wide / 2, y + high / 2 + 0.7, z],
    [x + wide / 2, y + high / 2 + 0.7, z],
    [w + 1.2, DEEP, deep - 0.4],
  ] satisfies readonly Vec3[];
};

/** The works as a town: open boxes on a yard of board, seen from their low side. */
export const SITE: Site = {
  hullOf,
  sightsOf,
  signsOf,
  few: { counter: 0.62, lane: 1.75 },
  heights: { deep: DEEP, floor: FLOOR, road: ROAD },
  isMirrored: true,
  lens: { fov: 17, narrow: -0.24, pitch: 0.72, yaw: -0.42 },
  many: { counter: 0.5, lane: 1.6 },
  placesOf: placesWith({
    board: ({ x, z }) => [
      { at: [x + 0.5, 2.3, z - 0.4] },
      { at: [x + 0.6, 0.1, z + 0.75], isFoot: true },
    ],
    lot: overLot,
    merged: ({ bay, slips }) => [
      { at: [slips.x, 1.7, slips.z] },
      { at: [bay.x - 0.4, ROAD, bay.z + 0.8], isFoot: true },
    ],
    requests: ({ scale, shelves }) => {
      const front = shelves.z + shelves.d / 2;

      return [
        { at: [scale.x, 1.6, scale.z] },
        { at: [shelves.x, 2.1, shelves.z - 0.6] },
        { at: [shelves.x + shelves.w / 2, 0, front], isFoot: true },
        { at: [shelves.x, 0, front], isFoot: true },
      ];
    },
    tall: {
      board: 2.2,
      merged: 1.7,
      open: TOP + WALL.flap,
      requests: 2,
      road: ROAD,
      shut: SHUT.high,
    },
  }),
  tall: 2.6,
  tiers: TIERS,
};
