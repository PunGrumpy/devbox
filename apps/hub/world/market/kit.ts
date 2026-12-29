import type { Vec2, Vec3 } from "@/world/engine/types";
import type { Atlas, Print } from "@/world/market/atlas";
import { hangAt } from "@/world/market/mesher";
import type { Mesher } from "@/world/market/mesher";
import { MARKET, shade } from "@/world/market/palette";
import type { Tarp } from "@/world/market/palette";

const { PI } = Math;

/** The light a lamp throws on the ground, in the picture the shaders read. */
export interface Lamp {
  readonly ink: number;
  readonly part: number;
  readonly power: number;
  readonly radius: number;
  readonly x: number;
  readonly z: number;
}

/** The soft light round a bulb or a sign. */
export interface Halo {
  readonly at: Vec3;
  readonly ink: number;
  readonly part: number;
  readonly power: number;
  readonly size: number;
}

/** The dark under what stands on the ground. */
export interface Blot {
  readonly at: Vec3;
  readonly part: number;
  readonly power: number;
  readonly size: Vec2;
}

/** Letters painted on the ground, `size` by how wide and deep they are. */
export interface Letters {
  readonly at: Vec3;
  readonly ink: number;
  readonly part: number;
  readonly print: Print;
  readonly size: Vec2;
}

/** What moves by itself and says nothing. */
export type Motion =
  | "blade"
  | "breath"
  | "broom"
  | "chaser"
  | "needle"
  | "tail";

export interface Mover {
  readonly at: Vec3;
  readonly motion: Motion;
  /** The part it stands on, and the one it is. */
  readonly on: number;
  readonly own: number;
  readonly turn: number;
}

/** A piece of the ground, by its back left corner, and what stands on it. */
export interface Block {
  readonly d: number;
  readonly key: string;
  readonly w: number;
  readonly x: number;
  readonly z: number;
}

/**
 * A piece of the market that goes to its new place as one, where the market is laid out again. It has to
 * build the same thing wherever it stands, since a thing that keeps to another piece would jump.
 */
export interface Piece extends Block {
  readonly build: (kit: Kit) => void;
}

/** A piece as it was built, with the number of its bone. */
export interface Built {
  readonly block: Block;
  readonly part: number;
}

/** All that belongs to the market beside its one solid. */
export interface Fittings {
  readonly blots: Blot[];
  readonly halos: Halo[];
  readonly lamps: Lamp[];
  readonly letters: Letters[];
  readonly movers: Mover[];
}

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

/** Between 0 and 1, and always the same for one number. */
export const chance = (index: number) => {
  const wave = Math.sin(index * 127.1 + 3.7) * 43_758.5453;

  return wave - Math.floor(wave);
};

/**
 * What the market is built with: the solids of a mesher, the lights and the dark that go with them, and
 * the small things a market is full of. All of one `piece` goes to its new place as one.
 */
export const createKit = (m: Mesher, atlas: Atlas) => {
  const built: Built[] = [];

  const fittings: Fittings = {
    blots: [],
    halos: [],
    lamps: [],
    letters: [],
    movers: [],
  };

  let part = 0;
  let parts = 0;

  const newPart = () => {
    parts += 1;

    return parts;
  };

  const halo = (at: Vec3, size: number, ink: number, power: number) => {
    fittings.halos.push({ at, ink, part, power, size });
  };

  const lamp = ([x, z]: Vec2, radius: number, ink: number, power: number) => {
    fittings.lamps.push({ ink, part, power, radius, x, z });
  };

  const blot = ([x, z]: Vec2, size: Vec2, power: number, y = 0) => {
    fittings.blots.push({ at: [x, y, z], part, power, size });
  };

  const bulb = (at: Vec3) => {
    m.cyl(0.028, 0.07, MARKET.ink, {
      at: [at[0], at[1] + 0.09, at[2]],
      sides: 4,
    });
    m.ball(0.066, MARKET.bulb, { at, glow: 1, rings: 4, sides: 6 });
    halo(at, 1.05, MARKET.bulb, 0.62);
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
    atlas,
    blot,
    built,
    bulb,
    crate,
    fittings,
    halo,
    lamp,
    m,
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
    letters: (text: string, at: Vec3, high: number, ink: number) => {
      const print = atlas.paint(text, 64);

      fittings.letters.push({
        at,
        ink,
        part,
        print,
        size: [high * print.ratio, high],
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

      m.group({ at: [x, y, z], turn: [-0.12, 0, 0] }, () => {
        m.box(
          [wide + 0.16, tall + 0.16, 0.14],
          isLit ? tarp.stripe : 0x6a_6d_78,
          { bevel: 0.03 }
        );
        m.sign(wide, tall, print, {
          at: [0, 0, 0.076],
          shine: isLit ? 0.45 : 0,
        });

        const count = isLit ? Math.round(wide / 0.36) : -1;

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
    mover: (motion: Motion, at: Vec3, turn: number, make: () => void) => {
      const own = newPart();

      fittings.movers.push({ at, motion, own, turn, on: part });
      m.part(own, make);
    },
    parts: () => parts,
    piece: (block: Block, make: () => void) => {
      part = newPart();
      built.push({ block, part });
      m.part(part, make);
      part = 0;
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

export type Kit = ReturnType<typeof createKit>;
