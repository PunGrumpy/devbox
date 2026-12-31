import type { Vec3 } from "@/world/engine/types";
import type { HouseKit } from "@/world/kitchen/kit";
import { HOUSE } from "@/world/kitchen/palette";
import { both, shade } from "@/world/town/ink";
import type { Motion } from "@/world/town/kit";

const { PI } = Math;
const FLAME = both(0xff_a4_2c, 0xff_9c_24);
const CORE = 0xff_e8_8c;
const BAMBOO = 0xe0_b4_70;
const BAMBOO_DARK = 0xb0_80_44;
const CLAY = 0xa8_70_44;

/** How often a cook tosses, pounds or fans, in seconds: the things on a counter keep that time with them. */
export const BEAT = { fan: 0.5, pound: 0.9, pull: 3.4, toss: 1.6 } as const;

const flickers = (at: number) =>
  (({ idle }) => {
    const high =
      0.86 + 0.2 * Math.sin(idle * 13 + at * 5) * Math.sin(idle * 7.3 + at);

    return { size: [1, high, 1], turn: [0, idle * 0.8 + at, 0] };
  }) satisfies Motion;

/** How far a wok is tilted at a moment, from 0 to 1, for whoever holds it as well. */
export const tossAt = (idle: number) => {
  const part = (idle % BEAT.toss) / BEAT.toss;

  return part < 0.4 ? Math.sin((part / 0.4) * PI) : 0;
};

const tosses = (({ idle }) => {
  const up = tossAt(idle);

  return { off: [0, up * 0.1, -up * 0.05], turn: [up * -0.32, 0, 0] };
}) satisfies Motion;

const fire = (
  { halo, m, mover }: HouseKit,
  [x, y, z]: Vec3,
  size: number,
  count = 6
) => {
  for (let index = 0; index < count; index += 1) {
    const turn = (index / count) * PI * 2;

    const at = [
      x + Math.sin(turn) * size * 0.62,
      y,
      z + Math.cos(turn) * size * 0.62,
    ] satisfies Vec3;

    mover(flickers(index), at, () => {
      m.lathe(
        [
          [size * 0.3, 0],
          [size * 0.34, size * 0.34],
          [0, size * 1.25],
        ],
        6,
        FLAME,
        {
          isFlat: true,
          paint: (up) => (up < 0.5 ? CORE : FLAME),
          shine: 0.85,
        }
      );
    });
  }

  halo([x, y + size * 0.5, z + 0.3], size * 5.4, 0xff_a8_40, 0.62);
};

const burner = ({ m }: HouseKit, r: number) => {
  m.cyl(r, 0.22, HOUSE.char, { at: [0, 0.11, 0], end: r * 0.86, sides: 16 });
  m.cyl(r * 0.8, 0.02, CORE, { at: [0, 0.225, 0], shine: 0.6, sides: 14 });
};

const wok = (kit: HouseKit, isOn: boolean) => {
  const { m, mover } = kit;

  burner(kit, 0.5);

  if (isOn) {
    fire(kit, [0, 0.16, 0], 0.4, 8);
  }

  const pan = () => {
    m.lathe(
      [
        [0, 0],
        [0.36, 0.05],
        [0.64, 0.2],
        [0.8, 0.42],
        [0.74, 0.42],
        [0.56, 0.22],
        [0.3, 0.1],
        [0, 0.08],
      ],
      22,
      HOUSE.char,
      {
        isOpen: true,
        paint: (up) => (up > 0.45 && up < 0.6 ? HOUSE.steelDark : HOUSE.char),
      }
    );
    m.bar([0, 0.36, -0.74], [0, 0.52, -1.02], 0.05, HOUSE.teak);
    m.cyl(0.5, 0.05, 0x6c_9c_44, { at: [0, 0.24, 0], sides: 14 });

    for (const [x, z, ink] of [
      [-0.2, 0.12, HOUSE.leaf],
      [0.16, 0.22, HOUSE.amber],
      [0.24, -0.1, 0xc8_94_5c],
      [-0.06, -0.2, 0xc8_94_5c],
      [-0.3, -0.12, HOUSE.leafDark],
      [0.02, 0.05, HOUSE.bone],
    ] as const) {
      m.box([0.2, 0.1, 0.14], ink, {
        at: [x, 0.3, z],
        bevel: 0.03,
        turn: [0.2, x * 9, 0.2],
      });
    }
  };

  if (isOn) {
    mover(tosses, [0, 0.42, 0], pan);
  } else {
    m.group({ at: [0, 0.42, 0] }, pan);
  }
};

const mortar = ({ m }: HouseKit) => {
  m.lathe(
    [
      [0.4, 0],
      [0.32, 0.12],
      [0.5, 0.5],
      [0.56, 0.86],
      [0.48, 0.88],
      [0.42, 0.6],
      [0, 0.56],
    ],
    18,
    CLAY,
    {
      isOpen: true,
      paint: (up) => (up > 0.3 && up < 0.48 ? shade(CLAY, 1.25) : CLAY),
    }
  );
  m.cyl(0.42, 0.06, 0xd8_dc_88, { at: [0, 0.72, 0], sides: 14 });

  for (const [x, z, ink] of [
    [-0.16, 0.1, HOUSE.leaf],
    [0.18, 0.06, HOUSE.amber],
    [0, -0.18, 0xe4_e8_a8],
  ] as const) {
    m.box([0.22, 0.05, 0.06], ink, { at: [x, 0.77, z], turn: [0, x * 8, 0.1] });
  }

  m.lathe(
    [
      [0.34, 0],
      [0.52, 0.12],
      [0.55, 0.2],
    ],
    14,
    BAMBOO,
    { at: [0.94, 0, 0.14], isOpen: true }
  );

  for (const [x, y, z] of [
    [0.8, 0.2, 0.1],
    [1.06, 0.2, 0.02],
    [0.94, 0.22, 0.3],
    [0.94, 0.36, 0.12],
  ] as const) {
    m.ball(0.15, y > 0.3 ? 0xf0_b8_40 : 0x9c_c0_54, {
      at: [x, y, z],
      rings: 5,
      sides: 9,
    });
  }

  m.ball(1, 0x7c_a8_48, {
    at: [-0.86, 0.16, 0.12],
    rings: 6,
    scale: [0.42, 0.17, 0.18],
    sides: 11,
    turn: [0, 0.4, 0],
  });
};

const grill = (kit: HouseKit, isOn: boolean) => {
  const { halo, m, steam } = kit;

  m.box([1.9, 0.34, 0.72], HOUSE.steelDark, {
    at: [0, 0.19, 0],
    bevel: 0.03,
    top: 0xf0_78_20,
  });
  m.box([1.7, 0.02, 0.54], 0xff_9c_30, { at: [0, 0.362, 0], shine: 0.8 });

  for (let index = 0; index < 9; index += 1) {
    m.box([0.22, 0.05, 0.16], HOUSE.char, {
      at: [(index - 4) * 0.19, 0.37, ((index * 7) % 3) * 0.16 - 0.16],
      turn: [0, index, 0],
    });
  }

  for (const z of [-0.24, 0, 0.24]) {
    m.box([1.84, 0.03, 0.035], HOUSE.steel, { at: [0, 0.45, z] });
  }

  for (let index = 0; index < 6; index += 1) {
    const x = (index - 2.5) * 0.3;

    m.bar([x, 0.52, 0.62], [x, 0.52, -0.4], 0.022, BAMBOO);

    for (const z of [0.24, 0.04, -0.16]) {
      m.ball(1, index % 3 === 2 ? HOUSE.amber : 0xb8_78_40, {
        at: [x, 0.53, z],
        rings: 4,
        scale: [0.1, 0.075, 0.11],
        sides: 8,
      });
    }
  }

  if (isOn) {
    halo([0, 0.5, 0.2], 2.6, 0xff_8c_30, 0.6);
    steam([0.3, 0.6, 0], { count: 2, high: 1.1, size: 0.14 });
  }
};

const noodles = (kit: HouseKit, isOn: boolean) => {
  const { m, steam } = kit;

  m.cyl(0.6, 0.72, HOUSE.steel, { at: [0, 0.4, 0], sides: 20 });
  m.cyl(0.64, 0.06, HOUSE.steelDark, { at: [0, 0.77, 0], sides: 20 });
  m.cyl(0.56, 0.02, both(0xf0_e0_b4, 0xe0_cc_98), {
    at: [0, 0.81, 0],
    sides: 18,
  });
  m.cyl(0.62, 0.05, HOUSE.brass, { at: [0, 0.24, 0], sides: 20 });

  for (const [x, z, turn] of [
    [-0.26, 0.16, 0.5],
    [0.2, 0.22, -0.4],
  ] as const) {
    m.lathe(
      [
        [0.08, -0.16],
        [0.17, -0.02],
        [0.19, 0.12],
      ],
      10,
      BAMBOO,
      { at: [x, 0.84, z], isFlat: true, isOpen: true }
    );
    m.bar([x, 0.94, z], [x + turn * 0.6, 1.18, z + 0.42], 0.03, HOUSE.teak);
  }

  for (const [x, count] of [
    [-0.98, 5],
    [1, 4],
  ] as const) {
    for (let index = 0; index < count; index += 1) {
      m.cyl(0.18, 0.1, HOUSE.glaze, {
        at: [x, 0.06 + index * 0.085, 0.12],
        end: 0.3,
        sides: 14,
      });
    }

    m.cyl(0.29, 0.02, HOUSE.blueDark, {
      at: [x, 0.11 + (count - 1) * 0.085, 0.12],
      sides: 14,
    });
  }

  if (isOn) {
    steam([0, 0.9, 0], { count: 3, high: 1.3, size: 0.24 });
  }
};

const steamer = (kit: HouseKit, isOn: boolean) => {
  const { m, steam } = kit;

  for (const [x, count, r] of [
    [-0.46, 4, 0.46],
    [0.54, 3, 0.42],
  ] as const) {
    m.cyl(r + 0.05, 0.16, HOUSE.steelDark, { at: [x, 0.09, 0], sides: 18 });

    for (let index = 0; index < count; index += 1) {
      const y = 0.29 + index * 0.24;

      m.cyl(r, 0.22, index % 2 === 0 ? BAMBOO : shade(BAMBOO, 0.93), {
        at: [x, y, 0],
        sides: 18,
      });
      m.cyl(r + 0.015, 0.045, BAMBOO_DARK, { at: [x, y + 0.09, 0], sides: 18 });
    }

    const top = 0.4 + (count - 1) * 0.24;

    if (x < 0) {
      m.lathe(
        [
          [r, 0],
          [r * 0.7, 0.13],
          [0, 0.18],
        ],
        18,
        BAMBOO,
        { at: [x, top, 0] }
      );
      m.box([0.24, 0.06, 0.07], BAMBOO_DARK, { at: [x, top + 0.2, 0] });
    } else {
      m.cyl(r - 0.05, 0.02, HOUSE.leaf, { at: [x, top + 0.005, 0], sides: 16 });

      for (const turn of [0, 1.57, 3.14, 4.71]) {
        m.lathe(
          [
            [0.13, 0],
            [0.15, 0.07],
            [0.05, 0.16],
            [0, 0.17],
          ],
          9,
          HOUSE.bone,
          { at: [x + Math.sin(turn) * 0.19, top, Math.cos(turn) * 0.19] }
        );
      }
    }
  }

  if (isOn) {
    steam([0.5, 1.05, 0], { count: 3, high: 1.1, size: 0.22 });
  }
};

const curry = (kit: HouseKit, isOn: boolean) => {
  const { m, steam } = kit;

  for (const [x, z, ink] of [
    [-0.72, 0, 0xe8_ac_30],
    [0, -0.06, 0x7c_a4_4c],
    [0.72, 0, 0xc4_88_44],
  ] as const) {
    m.cyl(0.36, 0.44, HOUSE.brass, { at: [x, 0.22, z], end: 0.4, sides: 18 });
    m.cyl(0.42, 0.05, shade(HOUSE.brass, 1.12), {
      at: [x, 0.45, z],
      sides: 18,
    });
    m.cyl(0.36, 0.02, ink, { at: [x, 0.482, z], sides: 16 });

    for (const side of [-1, 1]) {
      m.box([0.1, 0.08, 0.16], shade(HOUSE.brass, 0.8), {
        at: [x + side * 0.43, 0.36, z],
      });
    }

    m.ball(1, HOUSE.leafDark, {
      at: [x + 0.1, 0.5, z + 0.08],
      rings: 3,
      scale: [0.1, 0.03, 0.05],
      sides: 7,
    });
  }

  m.bar([0.05, 0.46, 0], [0.34, 1.02, 0.2], 0.035, HOUSE.steel);

  if (isOn) {
    steam([-0.6, 0.6, 0], { count: 3, high: 1, size: 0.18 });
  }
};

const tea = (kit: HouseKit, isOn: boolean) => {
  const { m, steam } = kit;

  m.cyl(0.34, 1.02, HOUSE.steel, { at: [-0.5, 0.52, 0], sides: 18 });
  m.lathe(
    [
      [0.36, 0],
      [0.26, 0.12],
      [0.06, 0.18],
      [0.06, 0.28],
    ],
    16,
    HOUSE.brass,
    { at: [-0.5, 1.03, 0] }
  );
  m.cyl(0.05, 0.2, HOUSE.brass, {
    at: [-0.5, 0.3, 0.4],
    sides: 7,
    turn: [PI / 2, 0, 0],
  });

  for (const [x, z, high] of [
    [0.2, 0.1, 0.42],
    [0.5, -0.1, 0.42],
    [0.8, 0.14, 0.42],
  ] as const) {
    m.cyl(0.13, high, 0xe8_98_40, {
      at: [x, high / 2, z],
      end: 0.15,
      sides: 11,
    });
    m.cyl(0.152, 0.08, 0xfc_ee_d4, { at: [x, high - 0.02, z], sides: 11 });
    m.bar([x, high, z], [x + 0.07, high + 0.24, z], 0.02, HOUSE.blueDark);
  }

  for (const x of [0.14, 0.42]) {
    m.cyl(0.13, 0.26, HOUSE.glaze, { at: [x + 0.05, 0.13, -0.38], sides: 10 });
    m.cyl(0.132, 0.1, HOUSE.blueDark, {
      at: [x + 0.05, 0.13, -0.38],
      sides: 10,
    });
  }

  if (isOn) {
    steam([-0.5, 1.3, 0], { count: 2, high: 0.9, size: 0.16 });
  }
};

const roti = (kit: HouseKit, isOn: boolean) => {
  const { halo, m, steam } = kit;

  m.cyl(0.7, 0.26, HOUSE.steelDark, { at: [0, 0.14, 0], sides: 22 });
  m.lathe(
    [
      [0.76, 0],
      [0.72, 0.06],
      [0, 0.02],
    ],
    22,
    HOUSE.char,
    { at: [0, 0.27, 0], isOpen: true }
  );
  m.cyl(0.36, 0.04, 0xf4_d0_84, { at: [-0.16, 0.33, 0.1], sides: 15 });
  m.box([0.34, 0.07, 0.34], 0xe8_b4_58, {
    at: [0.38, 0.35, -0.12],
    bevel: 0.03,
    turn: [0, 0.4, 0],
  });

  for (let index = 0; index < 5; index += 1) {
    m.ball(0.12, 0xf8_ec_cc, {
      at: [0.98 + (index % 2) * 0.24, 0.1, -0.3 + index * 0.14],
      rings: 5,
      sides: 9,
    });
  }

  for (const [x, turn] of [
    [-1.06, 0.2],
    [-1, -0.1],
    [-0.94, -0.4],
  ] as const) {
    m.ball(1, HOUSE.amber, {
      at: [x, 0.12, 0.1 + turn * 0.4],
      rings: 5,
      scale: [0.09, 0.09, 0.3],
      sides: 8,
      turn: [0, turn, 0],
    });
  }

  if (isOn) {
    halo([0, 0.3, 0.3], 1.7, 0xff_a8_40, 0.3);
    steam([0, 0.5, 0], { count: 2, high: 0.9, size: 0.14 });
  }
};

/** What is made on a counter, round the middle of the top of it, with a fire under it or without. */
export const DISHES = {
  curry,
  grill,
  mortar,
  noodles,
  roti,
  steamer,
  tea,
  wok,
} satisfies Record<string, (kit: HouseKit, isOn: boolean) => void>;

export type DishId = keyof typeof DISHES;

/** The ids of those, in the order that machines get one by their names. */
export const DISH_IDS = [
  "wok",
  "mortar",
  "noodles",
  "grill",
  "steamer",
  "curry",
  "tea",
  "roti",
] as const satisfies readonly DishId[];
