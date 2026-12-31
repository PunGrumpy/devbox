import type { Anchor, Box, Sight, Sign, Vec3 } from "@/world/engine/types";
import { LENS } from "@/world/town/lens";
import { lettersOn } from "@/world/town/pen";
import { placesWith, plate } from "@/world/town/places";
import type { Ground, Lot, Patch, Site } from "@/world/town/plan";

/** How high the floor of a stall is, how far the road lies under the paving, and how deep the block goes. */
export const FLOOR = 0.2;
export const ROAD = -0.34;
export const DEEP = -1.05;

/** The shelves of the Board and of the pull requests, each by how high it is and how far to the front. */
export const TIERS = {
  board: [
    [1.12, -0.12],
    [0.62, 0.34],
  ],
  shelves: [
    [1.62, -0.42],
    [1.12, -0.02],
    [0.62, 0.42],
  ],
} as const;

const SIGN = { high: 0.78, lift: 0.72, wide: 3.6 };

/** Where the name of the whole market hangs, over the back of it. */
export const gateOf = (w: number) => {
  const wide = Math.min(8.2, w * 0.56);

  return { wide, high: wide / 5.4, x: w * 0.4, y: 3.75, z: 0.3 };
};

/**
 * Where the pet of the market is: on the road by the crossing, where nothing stands before it and the
 * tuk-tuk goes by.
 */
export const petAt = ({ bay, road }: Ground) =>
  ({
    d: 1,
    w: 1,
    x: Math.min(3.65, bay.x - 2.2),
    z: road.z + 0.92,
  }) satisfies Patch;

/** Where the sign of a stall is, from left to right: clear of who failed at the stall behind it. */
export const signOf = ({ w, x }: Lot) => x + Math.min(w / 2, 2.4);

const overLot = (lot: Lot) => {
  const { d, standing, w, x, z } = lot;
  const middle = signOf(lot);

  return (
    standing === "open"
      ? [
          { at: [middle, 3.76, z + 1.95] },
          { at: [x + 0.25, 2.5, z + 1.3] },
          { at: [x + w - 0.25, 2.5, z + 1.3] },
        ]
      : [
          { at: [middle, 2.12, z + 0.5] },
          { at: [middle, 0, z + d - 0.1], isFoot: true },
        ]
  ) satisfies readonly Anchor[];
};

const lotSign = (lot: Lot) => {
  const { counter, d, standing, w, z } = lot;
  const middle = signOf(lot);

  return standing === "open"
    ? plate([middle, 2.62 + SIGN.lift, z + counter + 0.2], {
        high: SIGN.high,
        wide: Math.min(w, SIGN.wide),
      })
    : plate([middle, 1.7, z + d / 2 - 0.7], { high: 0.6, wide: 1.8 });
};

const LETTERS = { high: 0.54, wide: 3.2 };

const nameOf = (lot: Lot) => {
  const { max, min } = lotSign(lot);

  return {
    at: [(min[0] + max[0]) / 2, (min[1] + max[1]) / 2, max[2]],
    high: lettersOn(lot.room.name, LETTERS),
    wide: max[0] - min[0],
  } satisfies Sign;
};

const signsOf = ({ bay, board, lots, shelves, slips, w }: Ground) => {
  const gate = gateOf(w);

  return [
    ...lots.map(lotSign),
    plate([gate.x, gate.y, gate.z], gate),
    ...(board === null
      ? []
      : [
          plate([board.x, 1.86, board.z - 0.3], {
            high: 0.75,
            wide: Math.min(board.w, 2.3),
          }),
        ]),
    plate([shelves.x, 2.28, shelves.z - 0.6], {
      high: 0.7,
      wide: Math.min(shelves.w, 2.6),
    }),
    plate([slips.x, 1.5, slips.z], { high: 1, wide: slips.w }),
    plate([bay.x, ROAD + 1.1, bay.z + 0.4], { high: 1.8, wide: 3.1 }),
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
        max: [pet.x + 1.6, ROAD + 1.4, pet.z + 1],
        min: [pet.x - 1.6, ROAD, pet.z - 1],
      },
      id: "pet",
    },
  ] satisfies readonly Sight[];
};

const hullOf = ({ road, w }: Ground) => {
  const deep = road.z + road.d / 2;

  return [
    [0, 0, 0],
    [w, 0.6, 0],
    [0, DEEP, deep],
    [w + 0.5, DEEP, deep],
    [0, DEEP, 0],
    [w * 0.16, 4.5, 0.3],
    [w * 0.66, 4.4, 0.3],
    [w - 0.2, 3.6, 0.6],
  ] satisfies readonly Vec3[];
};

/** The market as a town: stalls under a roof, and a road that lies lower than they do. */
export const SITE: Site = {
  hullOf,
  sightsOf,
  signsOf,
  few: { counter: 1.75, lane: 1.7 },
  heights: { deep: DEEP, floor: FLOOR, road: ROAD },
  isMirrored: false,
  lens: LENS,
  many: { counter: 1.5, lane: 1.45 },
  placesOf: placesWith({
    board: ({ x, z }) => [
      { at: [x - 0.5, 2.24, z - 0.3] },
      { at: [x - 0.6, 0.1, z + 0.75], isFoot: true },
    ],
    lot: overLot,
    merged: ({ bay, slips }) => [
      { at: [slips.x, 2.02, slips.z] },
      { at: [bay.x + 0.4, ROAD, bay.z + 0.8], isFoot: true },
    ],
    requests: ({ scale, shelves }) => {
      const front = shelves.z + shelves.d / 2;

      return [
        { at: [scale.x, 1.85, scale.z] },
        { at: [shelves.x, 2.66, shelves.z - 0.6] },
        { at: [shelves.x - shelves.w / 2, 0, front], isFoot: true },
        { at: [shelves.x, 0, front], isFoot: true },
      ];
    },
    sign: nameOf,
    tall: {
      board: 2,
      merged: 2,
      open: 3.5,
      requests: 2.4,
      road: ROAD,
      shut: 2,
    },
  }),
  tall: 4.2,
  tiers: TIERS,
};
