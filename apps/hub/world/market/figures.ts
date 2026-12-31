import { Euler, Quaternion, Vector3 } from "three";

import type { Vec2, Vec3 } from "@/world/engine/types";
import type { Fruit } from "@/world/market/choices";
import type { Look, WearId } from "@/world/market/looks";
import { MARKET } from "@/world/market/palette";
import type { Atlas } from "@/world/town/atlas";
import type { Build } from "@/world/town/figures";
import { mix, shade } from "@/world/town/ink";
import { createMesher } from "@/world/town/mesher";
import type { Mesher } from "@/world/town/mesher";

const { PI } = Math;
const UP = new Vector3(0, 1, 0);

const BUILDS = {
  coconut: {
    limb: 0xe6_d9_bb,
    middle: 0.62,
    reach: [0.42, 0.44, 0.42],
    tall: 1.35,
  },
  durian: {
    limb: 0xa8_a2_40,
    middle: 0.67,
    reach: [0.42, 0.47, 0.41],
    tall: 1.3,
  },
  mango: {
    limb: 0xf0_b0_30,
    middle: 0.66,
    reach: [0.4, 0.46, 0.39],
    tall: 1.25,
  },
  mangosteen: {
    limb: 0x6f_3a_8c,
    middle: 0.62,
    reach: [0.44, 0.42, 0.43],
    tall: 1.22,
  },
  melon: {
    limb: 0x3f_9a_4a,
    middle: 0.63,
    reach: [0.46, 0.43, 0.45],
    tall: 1.15,
  },
  orange: {
    limb: 0xf0_7a_1c,
    middle: 0.62,
    reach: [0.45, 0.42, 0.44],
    tall: 1.2,
  },
  pineapple: {
    limb: 0xd9_9a_2b,
    middle: 0.68,
    reach: [0.38, 0.48, 0.38],
    tall: 1.6,
  },
} satisfies Record<Fruit, Build>;

/** How large a fruit is that looks like that. */
export const buildOf = (fruit: Fruit, { size }: Look) => {
  const { limb, middle, reach, tall }: Build = BUILDS[fruit];
  const [x, y, z] = reach;

  return {
    limb,
    middle: middle + y * (size - 1),
    reach: [x * size, y * size, z * size],
    tall: tall + y * 2 * (size - 1),
  } satisfies Build;
};

interface Fine {
  readonly isFine: boolean;
  readonly rings: number;
  readonly sides: number;
}

const leaf = (
  m: Mesher,
  {
    at,
    ink,
    long,
    turn,
    wide,
  }: {
    readonly at: Vec3;
    readonly ink: number;
    readonly long: number;
    readonly turn: Vec3;
    readonly wide: number;
  }
) => {
  const fold = 0.045;
  const tip: Vec3 = [0, 0, long];
  const right: Vec3 = [wide / 2, fold, long * 0.45];
  const left: Vec3 = [-wide / 2, fold, long * 0.45];

  m.group({ at, turn }, () => {
    m.face([[0, 0, 0], right, tip], ink);
    m.face([[0, 0, 0], tip, left], shade(ink, 0.84));
    m.group({ at: [0, -0.004, 0] }, () => {
      m.face([[0, 0, 0], tip, right], shade(ink, 0.7));
      m.face([[0, 0, 0], left, tip], shade(ink, 0.7));
    });
  });
};

const flesh = (
  m: Mesher,
  { middle, reach }: Build,
  { rings, sides }: Fine,
  paint: (up: number, round: number) => number
) => {
  m.ball(1, 0, { paint, rings, sides, at: [0, middle, 0], scale: reach });
};

const thorns = (
  m: Mesher,
  { middle, reach: [x, y, z] }: Build,
  count: number
) => {
  for (let index = 0; index < count; index += 1) {
    const up = 1 - (2 * (index + 0.5)) / count;
    const out = Math.sqrt(1 - up * up);
    const angle = index * 2.39996;
    const way = [Math.sin(angle) * out, up, Math.cos(angle) * out] as const;
    const isFace = way[2] > 0.52 && up < 0.72;

    const turn = new Euler().setFromQuaternion(
      new Quaternion().setFromUnitVectors(UP, new Vector3(...way))
    );

    if (!isFace) {
      m.lathe(
        [
          [0.075, 0],
          [0, 0.12],
        ],
        4,
        index % 2 === 0 ? 0xd3_cc_5e : 0xb3_ad_3f,
        {
          at: [
            way[0] * x * 0.97,
            middle + way[1] * y * 0.97,
            way[2] * z * 0.97,
          ],
          isFlat: true,
          isOpen: true,
          turn: [turn.x, turn.y, turn.z],
        }
      );
    }
  }
};

const FLESH = {
  coconut: (m, { middle, reach: [x, y] }, { isFine }) => {
    const low = middle - y;
    const top = middle + y;

    m.lathe(
      [
        [0, low],
        [0.3, low + 0.005],
        [x, low + 0.14],
        [x * 1.01, middle - 0.02],
        [x * 0.84, middle + 0.24],
        [x * 0.52, top],
        [0.13, top + 0.17],
        [0, top + 0.17],
      ],
      isFine ? 14 : 9,
      0xef_e4_c8,
      {
        isOpen: true,
        paint: (up) => {
          if (up > 0.9) {
            return 0xff_fd_f6;
          }

          return up < 0.2 ? 0xb9_c9_8a : mix(0xef_e4_c8, 0xf6_ee_d8, up);
        },
      }
    );
    m.bar(
      [0.05, top + 0.12, -0.02],
      [0.16, top + 0.42, -0.06],
      0.022,
      0x35_b0_c9
    );
    m.bar(
      [0.16, top + 0.42, -0.06],
      [0.27, top + 0.44, -0.08],
      0.022,
      0x35_b0_c9
    );
  },
  durian: (m, build, fine) => {
    flesh(m, build, fine, (up) => mix(0x7f_8a_2c, 0xc9_bd_4a, up));
    thorns(m, build, fine.isFine ? 74 : 34);
  },
  mango: (m, build, fine) => {
    flesh(m, build, fine, (up, round) =>
      mix(
        mix(0xf0_a0_20, 0xff_d0_45, up),
        0x9f_c0_4a,
        Math.max(0, Math.sin(round * PI * 2 + 0.8)) * up * 0.8
      )
    );
  },
  mangosteen: (m, build, fine) => {
    const top = build.middle + build.reach[1];

    flesh(m, build, fine, (up) =>
      mix(0x46_23_66, 0x7d_4b_a6, Math.min(1, up * 1.2))
    );

    for (let index = 0; index < 4; index += 1) {
      const angle = (index / 4) * PI * 2 + 0.78;

      m.group(
        {
          at: [Math.sin(angle) * 0.17, top - 0.02, Math.cos(angle) * 0.17],
          turn: [0.36, angle, 0],
        },
        () => {
          m.ball(1, 0, {
            paint: (up) => (up > 0.5 ? 0xa6_cf_62 : 0x6f_9a_44),
            rings: fine.isFine ? 5 : 3,
            scale: [0.17, 0.05, 0.19],
            sides: fine.isFine ? 9 : 6,
          });
        }
      );
    }

    m.cyl(0.05, 0.16, 0x7c_8f_3e, { at: [0, top + 0.07, 0], sides: 6 });
  },
  melon: (m, build, { isFine, rings }) => {
    flesh(m, build, { isFine, rings, sides: isFine ? 27 : 18 }, (up, round) => {
      const off = (round * 9 + Math.sin(up * 22) * 0.09 + 1) % 1;

      return Math.abs(off - 0.5) < 0.2 ? 0x1f_6b_3a : 0x6c_c0_65;
    });
  },
  orange: (m, build, fine) => {
    flesh(m, build, fine, (up) =>
      up > 0.94
        ? 0xd9_78_1c
        : mix(0xf0_70_1a, 0xff_a2_2e, Math.min(1, up * 1.25))
    );
  },
  pineapple: (m, { middle, reach }, { rings, sides }) => {
    const top = middle + reach[1];

    m.ball(1, 0, {
      rings,
      sides,
      at: [0, middle, 0],
      isFlat: true,
      paint: (up, round) =>
        (Math.floor(round * sides) + Math.floor(up * rings)) % 2 === 0
          ? 0xc2_7d_1f
          : 0xe0_a0_2c,
      scale: reach,
    });

    for (let index = 0; index < 15; index += 1) {
      const part = index / 15;

      leaf(m, {
        at: [0, top - 0.03 + part * 0.1, 0],
        ink: index % 2 === 0 ? 0x3b_84_40 : 0x4e_9e_44,
        long: 0.42 - part * 0.1,
        turn: [-1.42 + (1 - part) * 0.85, index * 2.4, 0],
        wide: 0.1,
      });
    }
  },
} satisfies Record<Fruit, (m: Mesher, build: Build, fine: Fine) => void>;

const STEMS = {
  durian: (m, top) => {
    m.bar([0, top, 0], [0.03, top + 0.2, 0], 0.045, 0x8a_6a_35);
  },
  mango: (m, top) => {
    m.bar([0.02, top - 0.02, 0], [0.05, top + 0.1, 0], 0.03, 0x6d_5a_2b);
    leaf(m, {
      at: [0.04, top + 0.06, 0],
      ink: 0x3f_9a_45,
      long: 0.36,
      turn: [-0.35, 1.3, 0],
      wide: 0.13,
    });
  },
  melon: (m, top) => {
    m.bar([0, top - 0.01, 0], [0.06, top + 0.1, 0.02], 0.025, 0x7c_8f_3e);
    m.bar([0.06, top + 0.1, 0.02], [0.14, top + 0.08, 0.02], 0.02, 0x7c_8f_3e);
  },
  orange: (m, top) => {
    m.cyl(0.035, 0.1, 0x6d_5a_2b, { at: [0, top + 0.02, 0], sides: 5 });

    for (let index = 0; index < 5; index += 1) {
      leaf(m, {
        at: [0, top - 0.005, 0],
        ink: 0x4c_9a_35,
        long: 0.13,
        turn: [-0.12, (index / 5) * PI * 2, 0],
        wide: 0.09,
      });
    }

    leaf(m, {
      at: [0.01, top + 0.04, 0],
      ink: MARKET.leaf,
      long: 0.36,
      turn: [-0.5, 0.9, 0.1],
      wide: 0.2,
    });
    leaf(m, {
      at: [-0.01, top + 0.04, 0],
      ink: 0x47_a0_35,
      long: 0.27,
      turn: [-0.6, -1.7, -0.1],
      wide: 0.16,
    });
  },
} satisfies Partial<Record<Fruit, (m: Mesher, top: number) => void>>;

interface Worn extends Fine {
  readonly build: Build;
  readonly ink: number;
}

const WEARS = {
  cloth: (m, { build: { middle, reach }, ink, sides }) => {
    const [x, y, z] = reach;

    m.lathe(
      [0.76, 0.92, 1.08].map(
        (up) => [Math.cos(up) * 1.07, Math.sin(up) * 1.05] satisfies Vec2
      ),
      sides,
      ink,
      {
        at: [0, middle, 0],
        isOpen: true,
        paint: (up) => (up > 0.4 && up < 0.6 ? shade(ink, 0.82) : ink),
        scale: [x, y, z],
      }
    );
    m.group(
      {
        at: [x * 0.68, middle + y * 0.84, z * 0.12],
        turn: [0, 0.5, -0.5],
      },
      () => {
        m.ball(0.055, shade(ink, 0.9), { rings: 4, sides: 6 });
        leaf(m, {
          ink,
          at: [0, 0, 0],
          long: 0.2,
          turn: [0.5, 1.2, 0],
          wide: 0.1,
        });
        leaf(m, {
          ink,
          at: [0, 0, 0],
          long: 0.16,
          turn: [-0.6, 1.9, 0],
          wide: 0.1,
        });
      }
    );
  },
  flower: (m, { build: { middle, reach } }) => {
    const [x, y, z] = reach;

    m.group(
      {
        at: [x * 0.62, middle + y * 0.74, z * 0.42],
        turn: [-0.5, 0.75, -0.2],
      },
      () => {
        for (let petal = 0; petal < 5; petal += 1) {
          m.group({ turn: [0, 0, (petal / 5) * PI * 2] }, () => {
            m.ball(1, 0xff_fb_f0, {
              at: [0, 0.09, 0],
              rings: 3,
              scale: [0.055, 0.08, 0.02],
              sides: 6,
            });
          });
        }

        m.ball(0.045, MARKET.yellow, { at: [0, 0, 0.02], rings: 3, sides: 6 });
      }
    );
  },
  hat: (m, { build: { middle, reach }, sides }) => {
    const [x, y, z] = reach;
    const straw = 0xe2_bf_7c;

    m.lathe(
      [
        [x * 0.6, 0],
        [x * 0.98, -0.05],
        [x, -0.02],
        [x * 0.5, 0.13],
        [0.04, 0.25],
        [0, 0.25],
      ],
      sides,
      straw,
      {
        at: [0, middle + y * 0.88, -z * 0.34],
        isFlat: true,
        isOpen: true,
        paint: (up) => (up < 0.3 ? shade(straw, 0.72) : straw),
        turn: [-0.5, 0, 0.08],
      }
    );
  },
} satisfies Record<WearId, (m: Mesher, worn: Worn) => void>;

const hasStem = (fruit: Fruit): fruit is keyof typeof STEMS => fruit in STEMS;

const apron = (
  m: Mesher,
  { middle, reach: [x, y, z] }: Build,
  isFine: boolean
) => {
  const half = 1.12;
  const steps = isFine ? 6 : 4;

  const profile = Array.from({ length: steps + 1 }, (_, step) => {
    const angle = -1.05 + (step / steps) * 1.16;

    return [Math.cos(angle), Math.sin(angle)] satisfies Vec2;
  });

  m.lathe(profile, isFine ? 9 : 5, 0, {
    arc: half * 2,
    at: [0, middle, 0],
    isOpen: true,
    paint: (up) => (up > 0.9 ? 0xff_ff_ff : 0xe9_e9_ee),
    scale: [x * 1.035, y * 1.035, z * 1.035],
    tint: 1,
    turn: [0, -half, 0],
  });
  m.lathe(
    [
      [Math.cos(0.05) * 1.03, Math.sin(0.05) * 1.03],
      [Math.cos(0.13) * 1.045, Math.sin(0.13)],
    ],
    isFine ? 14 : 8,
    0xff_ff_ff,
    {
      at: [0, middle, 0],
      isOpen: true,
      scale: [x * 1.01, y, z * 1.01],
      tint: 1,
    }
  );
};

/** One fruit in its apron, which takes the colour of the app it works in. */
export const fruitGeometry = (
  fruit: Fruit,
  look: Look,
  atlas: Atlas,
  isFine: boolean
) => {
  const m = createMesher(atlas.white);
  const build = buildOf(fruit, look);
  const { ink, wears } = look;

  const fine = {
    isFine,
    rings: isFine ? 11 : 6,
    sides: isFine ? 18 : 10,
  } satisfies Fine;

  FLESH[fruit](m, build, fine);

  if (hasStem(fruit) && wears !== "hat") {
    STEMS[fruit](m, build.middle + build.reach[1]);
  }

  if (wears !== null) {
    WEARS[wears](m, { ...fine, build, ink });
  }

  apron(m, build, isFine);

  return m.build();
};

export const armGeometry = (atlas: Atlas, isFine: boolean) => {
  const m = createMesher(atlas.white);
  const sides = isFine ? 7 : 5;

  m.lathe(
    [
      [0.058, -0.35],
      [0.072, -0.1],
      [0.062, 0.03],
      [0, 0.05],
    ],
    sides,
    0xf2_f2_f2,
    { isOpen: true, tint: 1 }
  );
  m.ball(0.088, 0xff_ff_ff, {
    at: [0, -0.38, 0],
    rings: 4,
    sides: isFine ? 7 : 5,
    tint: 1,
  });

  return m.build();
};

export const legGeometry = (atlas: Atlas, isFine: boolean) => {
  const m = createMesher(atlas.white);

  m.lathe(
    [
      [0.075, -0.2],
      [0.09, 0.02],
    ],
    isFine ? 7 : 5,
    0xe6_e6_e6,
    { isOpen: true, tint: 1 }
  );
  m.box([0.17, 0.05, 0.27], 0x2f_6f_e0, {
    at: [0, -0.2, 0.045],
    bevel: isFine ? 0.015 : 0,
    top: 0xf4_f1_e6,
  });
  m.box([0.16, 0.025, 0.05], 0x2f_6f_e0, { at: [0, -0.16, 0.08] });

  return m.build();
};
