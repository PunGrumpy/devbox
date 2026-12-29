import { breathes } from "@/world/hq/motions";
import { HOUSE } from "@/world/hq/palette";
import type { Joke } from "@/world/hq/suite";
import { shade } from "@/world/town/ink";
import { chance } from "@/world/town/kit";

const LEDS = [0x6c_f0_a0, 0x6c_f0_a0, 0xff_c8_40, 0x58_c0_ff];
const turnOf = (seed: number) => Math.floor(chance(seed * 97) * 12);

/** What one finds on a storey beside the work: the first ones are on every storey that has room. */
export const JOKES: readonly Joke[] = [
  {
    at: ({ x, z }) => ({ x: x + 0.46, z: z + 0.42 }),
    build: ({ halo, m }, { x, y, z }) => {
      const [at, back] = [x + 0.46, z + 0.42];

      m.box([0.62, 1.12, 0.5], HOUSE.coal, {
        at: [at, y + 0.56, back],
        bevel: 0.03,
      });

      for (let row = 0; row < 6; row += 1) {
        m.box([0.52, 0.12, 0.02], shade(HOUSE.slate, 0.8), {
          at: [at, y + 0.16 + row * 0.165, back + 0.255],
        });

        for (let led = 0; led < 3; led += 1) {
          m.box([0.035, 0.035, 0.02], LEDS[(row * 2 + led) % 4] ?? HOUSE.lit, {
            at: [at + 0.08 + led * 0.07, y + 0.16 + row * 0.165, back + 0.268],
            shine: 0.9,
          });
        }
      }

      halo([at + 0.1, y + 0.6, back + 0.4], 1.1, 0x70_e0_c0, 0.2);
    },
    fits: ({ part }) => part === 0,
  },
  {
    at: ({ x, z }) => ({ x: x + 0.46, z: z + 0.42 }),
    build: ({ m, mover }, { x, y, z }) => {
      const at = [x + 0.46, y + 1.12, z + 0.42] as const;
      const fur = 0xf0_a8_48;

      m.box([0.5, 0.02, 0.4], HOUSE.sky, { at: [at[0], at[1] + 0.012, at[2]] });
      mover(breathes(0.5), [at[0], at[1] + 0.02, at[2]], () => {
        m.ball(1, fur, {
          at: [0, 0.12, 0],
          rings: 6,
          scale: [0.24, 0.14, 0.17],
          sides: 10,
        });
        m.ball(0.12, fur, { at: [0.2, 0.13, 0.1], rings: 5, sides: 9 });
        m.bar([-0.2, 0.06, 0], [0.02, 0.05, 0.2], 0.035, HOUSE.cream);

        for (const side of [-1, 1]) {
          m.cyl(0.04, 0.08, fur, {
            at: [0.2 + side * 0.06, 0.25, 0.09],
            end: 0.005,
            sides: 4,
          });
        }
      });
    },
    fits: ({ part }, seed) => part === 0 && turnOf(seed) % 3 === 0,
  },
  {
    at: ({ w, x, z }) => ({ x: x + w - 0.42, z: z + 0.42 }),
    build: ({ m }, { x, y, z, w }) => {
      const at = x + w - 0.42;
      const back = z + 0.42;

      m.box([0.36, 0.66, 0.34], HOUSE.paper, {
        at: [at, y + 0.33, back],
        bevel: 0.03,
      });
      m.box([0.2, 0.12, 0.05], HOUSE.sky, { at: [at, y + 0.46, back + 0.17] });
      m.lathe(
        [
          [0.07, 0],
          [0.15, 0.08],
          [0.15, 0.38],
          [0.1, 0.44],
        ],
        10,
        0x8c_cc_f0,
        { at: [at, y + 0.66, back], glow: 0.35 }
      );
    },
    fits: ({ part, w }) => part === 0 && w > 4,
  },
  {
    at: ({ d, x, z }) => ({ x: x + 0.42, z: z + d - 0.5 }),
    build: ({ flat, atlas, m, plant }, { d, x, y, z }) => {
      const [at, front] = [x + 0.42, z + d - 0.52];

      plant([at, y + 0.03, front], 0.94, {
        ink: 0xa8_84_46,
        potInk: HOUSE.brick,
        seed: 3,
      });
      m.bar(
        [at + 0.13, y + 0.1, front + 0.18],
        [at + 0.13, y + 0.44, front + 0.18],
        0.012,
        HOUSE.oak
      );
      flat(
        [0.42, 0.157],
        0xff_ff_ff,
        { at: [at + 0.13, y + 0.42, front + 0.2], glow: 0.3 },
        atlas.picture("plant")
      );
    },
    fits: (_, seed) => turnOf(seed) % 4 === 1,
  },
  {
    at: ({ d, x, z }) => ({ x: x + 0.42, z: z + d - 0.5 }),
    build: ({ plant }, { d, x, y, z }) => {
      plant([x + 0.42, y + 0.03, z + d - 0.52], 1.05, { seed: 1 });
    },
    fits: (_, seed) => turnOf(seed) % 4 !== 1,
  },
  {
    at: ({ free, terrace, z }) => ({
      x: free.terrace[1] - 0.2,
      z: z + terrace + 0.6,
    }),
    build: ({ blot, picture, m }, { free, terrace, y, z }) => {
      const at = [free.terrace[1] - 0.2, y + 0.03, z + terrace + 0.6] as const;

      blot([at[0], at[2]], [0.5, 0.5], 0.5, y);

      for (const side of [1, -1]) {
        m.group(
          {
            at: [at[0], at[1] + 0.27, at[2] + side * 0.1],
            turn: [side * -0.24, 0, 0],
          },
          () => {
            m.box([0.4, 0.56, 0.025], HOUSE.yellow, { bevel: 0.01 });

            if (side > 0) {
              picture("wet", [0.36, 0.5], { at: [0, 0, 0.015], glow: 0.2 });
            }
          }
        );
      }
    },
    fits: ({ free }, seed) =>
      free.terrace[1] - free.terrace[0] > 2.7 && turnOf(seed) % 3 === 1,
  },
  {
    at: ({ w, x, z }) => ({ x: x + w / 2, z: z + 0.2 }),
    build: ({ m, picture }, { w, x, y, z }) => {
      const at = x + w * 0.5;

      m.box([1.16, 0.8, 0.05], HOUSE.steel, {
        at: [at, y + 1.02, z + 0.2],
        bevel: 0.02,
      });
      picture("board", [1.06, 0.7], {
        at: [at, y + 1.02, z + 0.232],
        glow: 0.35,
      });
    },
    fits: ({ w }, seed) => w > 6 && turnOf(seed) % 2 === 0,
  },
];
