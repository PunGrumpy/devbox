import type { Vec2, Vec3 } from "@/world/engine/types";
import type { MarketAtlas } from "@/world/market/atlas";
import { neonAtlas } from "@/world/market/neon";
import { MARKET } from "@/world/market/palette";
import type { Tarp } from "@/world/market/palette";
import { mix, shade } from "@/world/town/ink";
import type { Kit } from "@/world/town/kit";
import { hangAt } from "@/world/town/mesher";

const { PI } = Math;

const LEGS = [
  [-1, -1],
  [1, -1],
  [1, 1],
  [-1, 1],
] as const;

const LEAF = [
  [-0.06, 0.02, 0],
  [0.06, 0.02, 0],
  [0.075, 0.3, 0.02],
  [0, 0.58, 0.08],
  [-0.075, 0.3, 0.02],
] satisfies readonly Vec3[];

/** How a string of bulbs hangs. `pool` is how much light it throws on the ground. */
export interface Strung {
  readonly every?: number;
  readonly pool?: number;
  readonly sag: number;
}

const lightsOf = (kit: Kit, neon: number | null) =>
  neon === null
    ? kit
    : ({
        ...kit,
        halo: (at, size, _, power) => {
          kit.halo(at, size, neon, power);
        },
        lamp: (at, radius, _, power) => {
          kit.lamp(at, radius * 1.25, mix(neon, 0xff_ff_ff, 0.38), power);
        },
        letters: (text, at, high) => {
          kit.letters(text, at, high, neon);
        },
      } satisfies Kit);

/**
 * What the market is built with: what every town has, and the small things a market is full of. With
 * `neon` all its light is of that colour, and out of tubes.
 */
export const createMarketKit = (
  plain: Kit,
  signs: MarketAtlas,
  neon: number | null = null
) => {
  const kit = lightsOf(plain, neon);
  const atlas = neon === null ? signs : neonAtlas(signs, neon);
  const { blot, halo, lamp, m } = kit;

  const tube = (from: Vec3, to: Vec3, ink: number) => {
    m.bar(from, to, 0.036, ink, { shine: 0.95, sides: 4 });
  };

  const bulb = (at: Vec3) => {
    if (neon !== null) {
      m.ball(0.05, neon, { at, rings: 3, shine: 0.9, sides: 4 });

      return;
    }

    m.cyl(0.028, 0.07, MARKET.ink, {
      at: [at[0], at[1] + 0.09, at[2]],
      sides: 4,
    });
    m.ball(0.066, MARKET.bulb, { at, glow: 1, rings: 4, sides: 6 });
    halo(at, 1.05, MARKET.bulb, 0.62);
  };

  const frame = (wide: number, high: number, z: number, ink: number) => {
    const [x, y] = [wide / 2, high / 2];

    for (const side of [-1, 1]) {
      tube([-x, side * y, z], [x, side * y, z], ink);
      tube([side * x, -y, z], [side * x, y, z], ink);
    }
  };

  const crate = (at: Vec3, ink: number, turn: number) => {
    m.group({ at, turn: [0, turn, 0] }, () => {
      m.box([0.62, 0.05, 0.42], shade(ink, 0.7), { at: [0, 0.03, 0] });

      for (const [w, d, x, z] of [
        [0.62, 0.04, 0, 0.2],
        [0.62, 0.04, 0, -0.2],
        [0.04, 0.42, 0.3, 0],
        [0.04, 0.42, -0.3, 0],
      ] as const) {
        m.box([w, 0.07, d], ink, { at: [x, 0.1, z] });
        m.box([w, 0.09, d], ink, { at: [x, 0.26, z] });
      }
    });
  };

  const stoolLegs = ([x, y, z]: Vec3, high: number, ink: number) => {
    for (const [right, front] of LEGS) {
      m.bar(
        [x + right * 0.23, y, z + front * 0.23],
        [x + right * 0.16, y + high, z + front * 0.16],
        0.035,
        ink,
        { sides: 4 }
      );
    }
  };

  const leaf = (tilt: number, ink: number) => {
    m.group({ turn: [tilt, 0, 0] }, () => {
      m.face(LEAF, ink);
    });
  };

  return {
    ...kit,
    atlas,
    bulb,
    crate,
    frame,
    neon,
    pool: plain.lamp,
    tube,
    basket: (at: Vec3, ink: number) => {
      m.lathe(
        [
          [0.14, 0],
          [0.2, 0.2],
          [0.22, 0.2],
          [0.22, 0.24],
        ],
        10,
        ink,
        { at, isFlat: true, isOpen: true }
      );
      m.cyl(0.19, 0.02, shade(ink, 0.45), {
        at: [at[0], at[1] + 0.16, at[2]],
      });
    },
    cooler: ([x, z]: Vec2, ink: number, turn: number) => {
      blot([x, z], [0.95, 0.65], 0.55);
      m.group({ at: [x, 0, z], turn: [0, turn, 0] }, () => {
        m.box([0.82, 0.42, 0.5], ink, { at: [0, 0.22, 0], bevel: 0.04 });
        m.box([0.88, 0.12, 0.56], MARKET.white, {
          at: [0, 0.49, 0],
          bevel: 0.04,
        });
        m.box([0.2, 0.03, 0.06], 0xc9_c5_ba, { at: [0, 0.56, 0] });
        m.box([0.1, 0.1, 0.03], MARKET.white, { at: [0, 0.38, 0.27] });
      });
    },
    machineSign: (
      name: string,
      tarp: Tarp,
      {
        at: [x, y, z],
        high,
        isLit,
        most,
      }: {
        readonly at: Vec3;
        readonly high: number;
        readonly isLit: boolean;
        readonly most: number;
      }
    ) => {
      const letters = `#${tarp.letters.toString(16).padStart(6, "0")}`;
      const print = atlas.machine(name, letters, isLit);
      const tall = Math.min(high, most / print.ratio);
      const wide = tall * print.ratio;
      const shine = tarp.tube === undefined ? 0.45 : 0.95;

      m.group({ at: [x, y, z], turn: [-0.12, 0, 0] }, () => {
        m.box(
          [wide + 0.16, tall + 0.16, 0.14],
          isLit ? tarp.stripe : 0x6a_6d_78,
          { bevel: 0.03 }
        );
        m.sign(wide, tall, print, {
          at: [0, 0, 0.076],
          shine: isLit ? shine : 0,
        });

        if (isLit && tarp.tube !== undefined) {
          frame(wide + 0.1, tall + 0.1, 0.1, tarp.tube);
        }

        const count =
          isLit && tarp.tube === undefined ? Math.round(wide / 0.36) : -1;

        for (let index = 0; index <= count; index += 1) {
          for (const side of [-1, 1]) {
            m.ball(0.036, MARKET.bulb, {
              at: [
                -wide / 2 - 0.02 + (index * (wide + 0.04)) / count,
                side * (tall / 2 + 0.03),
                0.09,
              ],
              glow: 1,
              rings: 3,
              sides: 5,
            });
          }
        }
      });

      if (isLit) {
        halo([x, y, z + 0.1], wide * 1.5, 0xff_d9_a0, 0.22);
        lamp([x, z + 0.5], 2.4, 0xff_ca_85, 0.32);
      }
    },
    plant: ([x, z]: Vec2, size: number) => {
      blot([x, z], [0.6 * size, 0.6 * size], 0.5);
      m.group({ at: [x, 0, z], size }, () => {
        m.lathe(
          [
            [0.15, 0],
            [0.21, 0.26],
            [0.24, 0.26],
            [0.24, 0.32],
          ],
          8,
          0xa8_78_4a,
          { isFlat: true }
        );

        for (let index = 0; index < 18; index += 1) {
          const tilt = 0.35 + (index % 3) * 0.28;

          m.group({ at: [0, 0.3, 0], turn: [0, index * 1.2, 0] }, () => {
            leaf(tilt, index % 2 === 0 ? 0x4f_a8_4a : MARKET.leafDark);
          });
        }
      });
    },
    stools: ([x, z]: Vec2, count: number, ink: number) => {
      blot([x, z], [0.62, 0.62], 0.5);
      stoolLegs([x, 0, z], 0.42, shade(ink, 0.85));

      for (let index = 0; index < count; index += 1) {
        m.box([0.44, 0.06, 0.44], ink, {
          at: [x, index * 0.13 + 0.44, z],
          bevel: 0.02,
          top: shade(ink, 1.12),
          turn: [0, index * 0.12, 0],
        });
      }

      m.cyl(0.05, 0.012, shade(ink, 0.45), {
        at: [x, (count - 1) * 0.13 + 0.476, z],
        sides: 8,
      });
    },
    stoolUpsideDown: (at: Vec3, ink: number) => {
      m.group({ at, turn: [PI, 0.3, 0] }, () => {
        m.box([0.42, 0.05, 0.42], shade(ink, 0.6), {
          at: [0, 0.42, 0],
          bevel: 0.02,
        });
        stoolLegs([0, 0, 0], 0.41, shade(ink, 0.5));
      });
    },
    strung: (from: Vec3, to: Vec3, { every = 0.85, pool = 1, sag }: Strung) => {
      const long = Math.hypot(to[0] - from[0], to[2] - from[2]);
      const count = Math.max(2, Math.round(long / every));

      m.hang(from, to, {
        sag,
        ink: MARKET.wire,
        radius: 0.011,
        steps: Math.max(4, count),
      });

      for (let index = 1; index < count; index += 1) {
        const [x, y, z] = hangAt(from, to, sag, index / count);

        bulb([x, y - 0.12, z]);

        if (pool > 0) {
          lamp([x, z], 1.5, 0xff_b2_5e, 0.46 * pool);
        }
      }
    },
  };
};

export type MarketKit = ReturnType<typeof createMarketKit>;
