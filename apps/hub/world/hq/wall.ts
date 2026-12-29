import type { Vec3 } from "@/world/engine/types";
import { WALL } from "@/world/hq/floor";
import type { HouseKit } from "@/world/hq/kit";
import { passes, waves } from "@/world/hq/motions";
import { HOUSE } from "@/world/hq/palette";
import { SIGN } from "@/world/hq/plan";
import { WORDS } from "@/world/hq/words";
import { both, mix, shade } from "@/world/town/ink";
import { chance } from "@/world/town/kit";
import type { Piece } from "@/world/town/kit";

const { PI } = Math;
const WARM = 0xff_c8_70;
const baysNow = () => Math.max(6, Math.round((WALL.w - 0.5) / 1.62));
const TOP = WALL.high;

const SKY = [
  both(0xff_f0_d0, 0xff_c0_6a),
  both(0xf6_f2_de, 0xf0_a8_62),
  both(0xe2_f2_f2, 0xa8_8c_82),
  both(0xc4_e6_f4, 0x5c_74_96),
  both(0xa8_da_f2, 0x34_5c_90),
  both(0x90_cc_ee, 0x22_44_7c),
  both(0x7c_c0_ea, 0x18_34_68),
  both(0x6c_b4_e4, 0x12_28_58),
];

const LAYERS = [
  { ink: both(0xb4_d4_e2, 0x3a_52_7e), light: 0.35, z: 0.2 },
  { ink: both(0x8c_b8_cc, 0x22_3a_64), light: 0.62, z: 0.4 },
  { ink: both(0x64_98_b0, 0x12_24_46), light: 0.8, z: 0.62 },
];

const pane = (
  { flat }: HouseKit,
  [x, y, z]: Vec3,
  [wide, high]: readonly [number, number],
  ink: number,
  glow: number
) => {
  flat([wide, high], ink, { at: [x, y, z], glow });
};

const block = (
  kit: HouseKit,
  {
    high,
    layer,
    seed,
    wide,
    x,
  }: { high: number; layer: number; seed: number; wide: number; x: number }
) => {
  const { ink, light, z } = LAYERS[layer] ?? { ink: 0, light: 0, z: 0 };
  const { m } = kit;

  m.box([wide, high, 0.1], ink, {
    at: [x, high / 2, z],
    glow: 0.7,
  });

  if (seed % 3 === 0) {
    m.box([wide * 0.55, 0.14, 0.08], shade(ink, 1.1), {
      at: [x, high + 0.07, z],
      glow: 0.7,
    });
    m.bar([x, high + 0.1, z], [x, high + 0.42, z], 0.012, ink, { sides: 3 });
  }

  const across = Math.max(2, Math.floor(wide / 0.15));
  const up = Math.floor(high / 0.19);

  for (let index = 0; index < across * up; index += 1) {
    if (chance(index * 7 + seed * 31) < light * 0.72) {
      const column = index % across;
      const row = Math.floor(index / across);

      pane(
        kit,
        [
          x - wide / 2 + ((column + 0.5) * wide) / across,
          0.14 + row * 0.19,
          z + 0.053,
        ],
        [0.06, 0.09],
        both(
          mix(ink % 2 ** 24, HOUSE.white, 0.5),
          index % 5 === 0 ? 0xa8_e4_f0 : 0xff_d0_7c
        ),
        0.95
      );
    }
  }
};

/** The temple of the dawn, as it stands by the river. */
const prang = ({ m }: HouseKit, x: number) => {
  const z = 0.74;
  const ink = both(0xf4_ea_d4, 0xe8_b4_60);

  for (const [off, size] of [
    [0, 1],
    [-0.42, 0.52],
    [0.42, 0.52],
  ] as const) {
    m.lathe(
      [
        [0.36, 0],
        [0.33, 0.16],
        [0.27, 0.18],
        [0.25, 0.42],
        [0.19, 0.46],
        [0.17, 0.76],
        [0.13, 1.1],
        [0.055, 1.42],
        [0.012, 1.5],
        [0.01, 1.72],
      ],
      8,
      ink,
      {
        at: [x + off, 0, z],
        glow: 0.85,
        isFlat: true,
        paint: (up) => (Math.floor(up * 9) % 2 === 0 ? ink : shade(ink, 0.84)),
        scale: [size, size, size * 0.45],
      }
    );
  }
};

/** The bridge on one mast, with its ropes in gold. */
const bridge = ({ m }: HouseKit, x: number) => {
  const z = 0.8;
  const gold = both(0xf0_c0_5c, 0xff_cc_66);

  m.bar([x - 0.2, 0, z], [x, 2.1, z], 0.045, HOUSE.cream, { glow: 0.8 });
  m.bar([x + 0.2, 0, z], [x, 2.1, z], 0.045, HOUSE.cream, { glow: 0.8 });
  m.box([3.3, 0.06, 0.12], HOUSE.steel, { at: [x + 0.55, 0.42, z], glow: 0.6 });

  for (let index = 0; index < 8; index += 1) {
    m.bar(
      [x, 2 - index * 0.13, z],
      [x + 2.15 - index * 0.24, 0.44, z],
      0.012,
      gold,
      { glow: 0.95, sides: 3 }
    );

    if (index % 2 === 0) {
      m.bar(
        [x, 2 - index * 0.13, z],
        [x - 1.05 + index * 0.12, 0.44, z],
        0.012,
        gold,
        { glow: 0.95, sides: 3 }
      );
    }
  }
};

const city = (kit: HouseKit) => {
  const { m } = kit;
  const from = WALL.x + 0.25;
  const wide = WALL.w - 0.5;
  const high = TOP / SKY.length;

  for (const [index, ink] of SKY.entries()) {
    pane(
      kit,
      [from + wide / 2, (index + 0.5) * high, 0.1],
      [wide, high],
      ink,
      0.92
    );
  }

  m.cyl(0.36, 0.02, both(0xff_f8_dc, 0xff_f4_d8), {
    at: [from + 6.9, 2.52, 0.13],
    glow: 1,
    sides: 24,
    turn: [PI / 2, 0, 0],
  });

  for (let index = 0; index < 34 * (WALL.w / 10.2); index += 1) {
    pane(
      kit,
      [
        from + 0.2 + chance(index * 3) * (wide - 0.4),
        1.9 + chance(index * 5) * 1.25,
        0.12,
      ],
      [0.025, 0.025],
      both(0x7c_c0_ea, 0xff_ff_ff),
      1
    );
  }

  for (let index = 0; index < Math.floor((wide - 0.3) / 0.74); index += 1) {
    block(kit, {
      high: 0.9 + chance(index * 5 + 1) * 1.15,
      layer: 0,
      seed: index,
      wide: 0.5 + chance(index * 3) * 0.3,
      x: from + 0.45 + index * 0.74,
    });
  }

  for (const [x, high, wide] of [
    [0.55, 1.5, 0.62],
    [1.35, 2.15, 0.5],
    [2.05, 1.2, 0.7],
    [4.15, 1.55, 0.55],
    [4.9, 2.55, 0.6],
    [5.65, 1.3, 0.6],
    [7.75, 1.7, 0.6],
    [8.6, 2.3, 0.52],
    [9.25, 1.35, 0.6],
  ] as const) {
    for (let by = 0; by + x < WALL.w - 1; by += 9.75) {
      block(kit, {
        high: high * (by === 0 ? 1 : 0.8 + chance(x + by) * 0.4),
        wide,
        layer: 1,
        seed: Math.round(x * 13 + by),
        x: from + x + by,
      });
    }
  }

  for (const [x, y, wide] of [
    [4.75, 2.05, 0.2],
    [5.05, 1.5, 0.18],
    [4.72, 1.02, 0.16],
  ] as const) {
    m.box([wide, 0.3, 0.14], both(0xa4_cc_da, 0x34_50_80), {
      at: [from + x, y, 0.42],
      glow: 0.7,
    });
  }

  for (const [x, high, wide] of [
    [0.3, 0.85, 0.7],
    [1.0, 0.55, 0.6],
    [3.9, 0.62, 0.8],
    [9.4, 0.8, 0.6],
  ] as const) {
    for (let by = 0; by + x < WALL.w - 1; by += 9.75) {
      block(kit, {
        high,
        wide,
        layer: 2,
        seed: Math.round(x * 17 + by) + 2,
        x: from + x + by,
      });
    }
  }

  prang(kit, from + 2.55);
  bridge(kit, from + 6.35);
};

/** The train over the streets, one car after the other, from one end of the wall to the other. */
const train = ({ m, mover }: HouseKit) => {
  for (let car = 0; car < 4; car += 1) {
    mover(passes(car, WALL.w - 0.8), [WALL.x + 0.4, 0.3, 0.92], () => {
      m.box([0.62, 0.2, 0.08], HOUSE.cream, { bevel: 0.03, glow: 0.4 });
      m.box([0.56, 0.08, 0.085], both(0x4a_80_9c, 0xff_dc_8c), {
        at: [0, 0.025, 0],
        glow: 1,
      });
      m.box([0.62, 0.03, 0.085], HOUSE.teal, { at: [0, -0.06, 0], glow: 0.6 });
    });
  }

  m.box([WALL.w - 0.5, 0.06, 0.14], both(0xb4_c0_c0, 0x3a_4c_60), {
    at: [WALL.x + WALL.w / 2, 0.15, 0.92],
    glow: 0.5,
  });
};

const frames = (kit: HouseKit) => {
  const { blot, m, plant } = kit;
  const { d, w, x } = WALL;
  const BAYS = baysNow();
  const wide = (w - 0.5) / BAYS;
  const z = d - 0.04;

  for (const side of [x + 0.12, x + w - 0.12]) {
    m.box([0.26, TOP, d + 0.06], HOUSE.frame, {
      at: [side, TOP / 2, d / 2],
      bevel: 0.03,
    });
    m.box([0.3, 0.14, d + 0.1], HOUSE.brass, {
      at: [side, 0.07, d / 2],
      bevel: 0.02,
    });
  }

  m.box([w - 0.4, TOP, 0.05], HOUSE.stoneDark, {
    at: [x + w / 2, TOP / 2, 0.03],
  });
  m.box([w - 0.5, 0.12, 0.2], HOUSE.frame, {
    at: [x + w / 2, 0.06, z],
    bevel: 0.02,
  });

  for (let bay = 0; bay <= BAYS; bay += 1) {
    const at = x + 0.25 + bay * wide;

    m.box([0.075, TOP, 0.1], HOUSE.frame, { at: [at, TOP / 2, z] });

    if (bay < BAYS) {
      const middle = at + wide / 2;

      m.box([wide, 0.055, 0.09], HOUSE.frame, { at: [middle, 2.42, z] });
      kit.pane([wide - 0.08, 2.3], [middle, 1.24, z]);
      kit.pane([wide - 0.08, 0.74], [middle, 2.82, z]);

      for (const [off, high] of [
        [-0.34, 0.9],
        [-0.12, 1.3],
      ] as const) {
        kit.flat([0.1, high], HOUSE.white, {
          at: [middle + off, 1.4 + off, z + 0.012],
          clear: 0.86,
          turn: [0, 0, -0.42],
        });
      }
    }
  }

  for (const [bay, down] of [
    [0, 0.42],
    [3, 0.9],
    [5, 0.6],
  ] as const) {
    const middle = x + 0.25 + (bay + 0.5) * wide;

    m.box([wide - 0.1, down, 0.03], HOUSE.cream, {
      at: [middle, TOP - 0.05 - down / 2, z + 0.07],
      glow: 0.25,
    });

    for (let slat = 1; slat < down / 0.1; slat += 1) {
      m.box([wide - 0.1, 0.012, 0.036], shade(HOUSE.cream, 0.8), {
        at: [middle, TOP - 0.05 - slat * 0.1, z + 0.07],
      });
    }

    m.box([wide - 0.08, 0.05, 0.05], HOUSE.oak, {
      at: [middle, TOP - 0.05 - down, z + 0.07],
    });
  }

  m.box([w + 0.24, 0.42, d + 0.34], HOUSE.frame, {
    at: [x + w / 2, TOP + 0.21, d / 2],
    bevel: 0.05,
  });
  m.box([w + 0.28, 0.09, d + 0.4], HOUSE.marigold, {
    at: [x + w / 2, TOP + 0.04, d / 2],
    bevel: 0.02,
    glow: 0.7,
  });
  m.box([w + 0.12, 0.02, d + 0.2], HOUSE.slate, {
    at: [x + w / 2, TOP + 0.43, d / 2],
  });

  for (let index = 0; index < (WALL.w - 1) / 1.05; index += 1) {
    m.box([0.34, 0.12, 0.04], HOUSE.coal, {
      at: [x + 0.9 + index * 1.05, TOP + 0.25, d + 0.16],
    });
  }

  blot([x + w / 2, d + 0.3], [w, 1.1], 0.5);
  plant([x + 2.95, 0, d + 0.42], 1.35, { kind: 1, seed: 3 });
  plant([x + 3.42, 0, d + 0.36], 0.8, { seed: 5 });
  plant([x + 9.3, 0, d + 0.42], 1.7, { seed: 8 });
};

const sign = (kit: HouseKit, text: string | null) => {
  const { halo, lamp, m, mover, written } = kit;
  const foot = TOP + 0.44;
  const { high, wide, x, y, z } = SIGN;
  const from = x - wide / 2;

  const across = written(text ?? WORDS.house, {
    at: [x, y + 0.02, z],
    deep: 0.3,
    glow: 1,
    high,
    ink: both(0xff_b3_26, 0xff_d6_74),
    isOneLine: true,
    most: wide,
  });

  for (const up of [foot + 0.1, y + 0.18]) {
    m.box([across, 0.055, 0.055], HOUSE.steel, { at: [x, up, z - 0.4] });
  }

  for (let index = 0; index < 8; index += 1) {
    const at = x - across / 2 + ((index + 0.5) * across) / 8;

    m.bar([at, foot, z - 0.4], [at, y + 0.35, z - 0.4], 0.03, HOUSE.steel, {
      sides: 4,
    });
    m.bar([at, y + 0.2, z - 0.4], [at, foot, z - 0.62], 0.024, HOUSE.steel, {
      sides: 4,
    });

    if (index < 7) {
      m.bar(
        [at, foot + 0.05, z - 0.4],
        [at + across / 8, y + 0.2, z - 0.4],
        0.018,
        HOUSE.steel,
        { sides: 3 }
      );
    }
  }

  for (let index = 0; index < 5; index += 1) {
    const at = from + 0.7 + (index * (wide - 1.4)) / 4;

    m.bar([at, foot, z + 0.3], [at, foot + 0.12, z + 0.62], 0.02, HOUSE.coal);
    m.box([0.24, 0.12, 0.14], HOUSE.coal, {
      at: [at, foot + 0.12, z + 0.62],
      bevel: 0.02,
      turn: [-0.7, 0, 0],
    });
    m.box([0.18, 0.02, 0.1], HOUSE.lit, {
      at: [at, foot + 0.18, z + 0.58],
      shine: 0.9,
      turn: [-0.7, 0, 0],
    });
  }

  for (const off of [-0.34, 0, 0.34]) {
    halo([x + off * wide, y, z + 0.3], 5.2, WARM, 0.32);
  }

  for (let index = 0; index < WALL.w / 2.5; index += 1) {
    lamp([1.4 + index * 2.5, WALL.d + 0.8], 2.2, 0xa8_c8_f0, 0.42);
  }

  mover(waves, [WALL.x + 0.35, TOP + 0.42, 0.5], () => {
    m.bar([0, 0, 0], [0, 1.9, 0], 0.03, HOUSE.steel);
    m.ball(0.06, HOUSE.brass, { at: [0, 1.92, 0], rings: 4, sides: 7 });
  });
};

/** The glass wall at the back, the city behind it, and the sign on it. */
export const wallPieces = (text: string | null) =>
  [
    {
      build: (kit) => {
        city(kit);
        train(kit);
        frames(kit);
      },
      d: WALL.d,
      key: "wall",
      w: WALL.w,
      x: WALL.x,
      z: 0,
    },
    {
      build: (kit) => {
        sign(kit, text);
      },
      d: 1,
      key: "sign",
      w: SIGN.wide,
      x: SIGN.x - SIGN.wide / 2,
      z: 0,
    },
  ] satisfies readonly Piece<HouseKit>[];
