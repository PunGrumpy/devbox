import type { Thing } from "@/world/hq/floor";
import { shifted } from "@/world/hq/kit";
import type { HouseKit } from "@/world/hq/kit";
import { HOUSE } from "@/world/hq/palette";
import { both, shade } from "@/world/town/ink";
import type { Piece } from "@/world/town/kit";

const { PI } = Math;
const WATER = both(0x8c_cc_e4, 0x74_bc_dc);

/** How much room each of them takes. */
export const THINGS = {
  coffee: { d: 0.9, w: 2.3 },
  copies: { d: 0.9, w: 2.3 },
  tree: { d: 1.4, w: 1.4 },
} as const satisfies Record<Thing["id"], { d: number; w: number }>;

const tree = ({ blot, m }: HouseKit) => {
  blot([0, 0], [1.9, 1.9], 0.5);
  m.cyl(0.52, 0.62, HOUSE.pot, { at: [0, 0.31, 0], end: 0.62, sides: 12 });
  m.cyl(0.68, 0.12, HOUSE.cream, {
    at: [0, 0.64, 0],
    sides: 12,
    top: HOUSE.bark,
  });
  m.cyl(0.12, 0.9, HOUSE.bark, { at: [0, 1.05, 0], end: 0.09, sides: 7 });

  for (const [x, y, z, size, ink] of [
    [0, 1.95, 0, 0.72, HOUSE.leaf],
    [-0.42, 1.6, 0.22, 0.46, HOUSE.leafDark],
    [0.4, 1.68, 0.2, 0.44, HOUSE.leafDark],
  ] as const) {
    m.ball(size, ink, { at: [x, y, z], isFlat: true, rings: 5, sides: 9 });
  }
};

const counter = (kit: HouseKit) => {
  const { blot, capped, m } = kit;

  blot([0.3, 0.1], [2.7, 1.3], 0.45);
  capped([1.56, 0.86, 0.72], [0, 0, 0], { ink: HOUSE.petrol, thick: 0.12 });

  for (const side of [-1, 1]) {
    m.box([0.68, 0.6, 0.05], HOUSE.petrolPale, {
      at: [side * 0.37, 0.4, 0.37],
      bevel: 0.02,
    });
  }

  m.group({ at: [-0.36, 0.86, -0.02] }, () => {
    m.box([0.7, 0.62, 0.5], HOUSE.cream, { at: [0, 0.31, 0], bevel: 0.05 });
    m.box([0.5, 0.26, 0.06], HOUSE.petrolDark, { at: [0, 0.2, 0.25] });
    m.cyl(0.1, 0.16, HOUSE.marigold, { at: [0, 0.14, 0.32], sides: 9 });
    m.box([0.5, 0.1, 0.4], HOUSE.petrolDark, {
      at: [0, 0.67, 0],
      bevel: 0.02,
    });
  });

  for (const [x, z, ink] of [
    [0.16, 0.08, HOUSE.aqua],
    [0.38, -0.1, HOUSE.cream],
    [0.6, 0.1, HOUSE.marigold],
  ] as const) {
    m.cyl(0.1, 0.2, ink, { at: [x, 0.96, z], sides: 9 });
  }
};

const coffee = (kit: HouseKit) => {
  const { m } = kit;

  shifted(kit, [-0.34, 0, 0], counter);
  m.cyl(0.32, 0.5, HOUSE.pot, { at: [0.82, 0.25, 0], end: 0.4, sides: 11 });

  for (const [x, y, z, size, ink] of [
    [0.82, 1.36, -0.04, 0.46, HOUSE.leaf],
    [0.62, 0.94, 0.12, 0.36, HOUSE.leafDark],
    [1.02, 0.98, 0.1, 0.34, HOUSE.leaf],
  ] as const) {
    m.ball(size, ink, { at: [x, y, z], isFlat: true, rings: 5, sides: 8 });
  }
};

const copies = (kit: HouseKit) => {
  const { blot, capped, m } = kit;

  blot([0, 0.1], [2.7, 1.3], 0.45);
  capped([1.1, 0.66, 0.72], [-0.55, 0, 0], { ink: HOUSE.petrol, thick: 0.1 });

  for (const y of [0.17, 0.42]) {
    m.box([0.9, 0.18, 0.05], HOUSE.petrolPale, {
      at: [-0.55, y, 0.37],
      bevel: 0.02,
    });
  }

  m.box([0.94, 0.42, 0.6], HOUSE.cream, { at: [-0.55, 0.87, 0], bevel: 0.05 });
  m.box([0.7, 0.12, 0.08], HOUSE.petrolDark, { at: [-0.55, 0.84, 0.29] });
  m.box([0.58, 0.03, 0.34], HOUSE.white, { at: [-0.55, 0.8, 0.42] });
  m.box([0.66, 0.08, 0.5], HOUSE.petrolPale, {
    at: [-0.55, 1.11, -0.02],
    bevel: 0.02,
  });

  m.box([0.5, 0.92, 0.5], HOUSE.cream, { at: [0.42, 0.46, 0], bevel: 0.05 });
  m.box([0.3, 0.22, 0.04], HOUSE.petrolDark, { at: [0.42, 0.66, 0.25] });
  m.lathe(
    [
      [0.12, 0],
      [0.22, 0.1],
      [0.22, 0.44],
      [0.16, 0.52],
      [0, 0.52],
    ],
    12,
    WATER,
    { at: [0.42, 0.92, 0], glow: 0.25, shine: 0.6 }
  );

  m.cyl(0.21, 0.5, HOUSE.petrol, {
    at: [0.98, 0.25, 0.05],
    end: 0.25,
    sides: 11,
    top: shade(HOUSE.petrolDark, 0.7),
  });
  m.cyl(0.27, 0.06, HOUSE.oakPale, {
    at: [0.98, 0.52, 0.05],
    sides: 11,
    top: shade(HOUSE.petrolDark, 0.7),
    turn: [0, PI / 11, 0],
  });
};

const BUILD = { coffee, copies, tree } as const;

/** What people have at work anyhow, each a group of its own along the wall. */
export const thingPiece = ({ id, x, z }: Thing) => {
  const { d, w } = THINGS[id];

  return {
    d,
    w,
    build: (kit) => {
      shifted(kit, [x, 0, z], BUILD[id]);
    },
    key: `thing:${id}`,
    x: x - w / 2,
    z: z - d / 2,
  } satisfies Piece<HouseKit>;
};
