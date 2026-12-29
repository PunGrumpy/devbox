import type { Vec3 } from "@/world/engine/types";
import type { HouseKit } from "@/world/hq/kit";
import { breathes } from "@/world/hq/motions";
import { HOUSE } from "@/world/hq/palette";
import type { Suite } from "@/world/hq/palette";
import { mix, shade } from "@/world/town/ink";

const { PI } = Math;

/** Something that fills a place on a storey where nobody has a seat, and how wide it is. */
export interface Filling {
  readonly build: (kit: HouseKit, at: Vec3, suite: Suite) => void;
  readonly w: number;
}

const rug = (
  { m }: HouseKit,
  [x, y, z]: Vec3,
  [w, d]: readonly [number, number],
  ink: number
) => {
  m.box([w, 0.012, d], ink, { at: [x, y + 0.034, z] });
  m.box([w - 0.16, 0.014, d - 0.16], mix(ink, HOUSE.paper, 0.45), {
    at: [x, y + 0.036, z],
  });
};

const lounge: Filling = {
  build: (kit, [x, y, z], { blind }) => {
    const { blot, m } = kit;
    const ink = shade(blind, 0.86);

    blot([x, z], [1.8, 1], 0.4, y);
    rug(kit, [x, y, z + 0.1], [1.9, 1.24], ink);
    m.box([1.4, 0.22, 0.52], ink, { at: [x, y + 0.2, z - 0.28], bevel: 0.06 });
    m.box([1.4, 0.4, 0.16], ink, { at: [x, y + 0.42, z - 0.5], bevel: 0.06 });

    for (const side of [-1, 1]) {
      m.box([0.15, 0.32, 0.52], ink, {
        at: [x + side * 0.68, y + 0.26, z - 0.28],
        bevel: 0.05,
      });
      m.box([0.3, 0.26, 0.09], side < 0 ? HOUSE.yellow : HOUSE.cream, {
        at: [x + side * 0.42, y + 0.44, z - 0.38],
        bevel: 0.04,
        turn: [-0.25, 0, side * 0.1],
      });
    }

    m.cyl(0.3, 0.05, HOUSE.oakPale, { at: [x, y + 0.26, z + 0.32], sides: 12 });
    m.bar([x, y + 0.03, z + 0.32], [x, y + 0.24, z + 0.32], 0.035, HOUSE.oak);
    m.cyl(0.045, 0.09, HOUSE.sky, {
      at: [x - 0.1, y + 0.33, z + 0.34],
      sides: 7,
      top: HOUSE.coffee,
    });
  },
  w: 2,
};

const pingPong: Filling = {
  build: ({ blot, m }, [x, y, z]) => {
    const green = 0x2f_7a_62;

    blot([x, z], [2, 1.1], 0.5, y);
    m.box([1.84, 0.05, 1], green, { at: [x, y + 0.5, z], bevel: 0.01 });
    m.box([1.84, 0.006, 0.03], HOUSE.paper, { at: [x, y + 0.528, z] });

    for (const side of [-1, 1]) {
      m.box([1.84, 0.006, 0.03], HOUSE.paper, {
        at: [x, y + 0.528, z + side * 0.48],
      });
      m.box([0.03, 0.006, 1], HOUSE.paper, {
        at: [x + side * 0.9, y + 0.528, z],
      });

      for (const deep of [-0.36, 0.36]) {
        m.box([0.06, 0.48, 0.06], HOUSE.slate, {
          at: [x + side * 0.7, y + 0.24, z + deep],
        });
      }

      m.cyl(0.085, 0.02, side < 0 ? HOUSE.teal : HOUSE.marigold, {
        at: [x + side * 0.55, y + 0.54, z + side * 0.2],
        sides: 9,
      });
      m.box([0.03, 0.02, 0.1], HOUSE.oakPale, {
        at: [x + side * 0.55, y + 0.54, z + side * 0.2 + 0.12],
      });
    }

    m.box([0.02, 0.13, 1.1], HOUSE.paper, { at: [x, y + 0.59, z] });
    m.ball(0.03, HOUSE.paper, {
      at: [x + 0.3, y + 0.56, z - 0.1],
      rings: 3,
      sides: 6,
    });
  },
  w: 2.1,
};

const library: Filling = {
  build: (kit, [x, y, z]) => {
    const { blot, m, plant } = kit;

    const inks = [
      HOUSE.sky,
      HOUSE.cream,
      HOUSE.teal,
      HOUSE.yellow,
      HOUSE.oakDark,
    ];

    blot([x, z], [1.4, 0.6], 0.5, y);
    m.box([1.24, 0.78, 0.36], HOUSE.oakPale, { at: [x, y + 0.4, z - 0.1] });

    for (let shelf = 0; shelf < 2; shelf += 1) {
      m.box([1.14, 0.3, 0.02], HOUSE.oakDark, {
        at: [x, y + 0.22 + shelf * 0.35, z + 0.085],
      });

      for (let book = 0; book < 7; book += 1) {
        const high = 0.19 + ((book * 3 + shelf) % 4) * 0.022;

        if ((book + shelf * 2) % 6 !== 0) {
          m.box([0.1, high, 0.06], inks[(book + shelf) % 5] ?? HOUSE.cream, {
            at: [
              x - 0.46 + book * 0.15,
              y + 0.08 + shelf * 0.35 + high / 2,
              z + 0.1,
            ],
          });
        }
      }
    }

    plant([x + 0.36, y + 0.79, z - 0.1], 0.5, { seed: 2 });
    m.ball(0.14, HOUSE.sky, {
      at: [x - 0.36, y + 0.97, z - 0.1],
      rings: 6,
      sides: 10,
    });
    m.cyl(0.08, 0.04, HOUSE.brass, {
      at: [x - 0.36, y + 0.81, z - 0.1],
      sides: 8,
    });
  },
  w: 1.4,
};

const parasol: Filling = {
  build: ({ blot, m }, [x, y, z], { blind }) => {
    blot([x, z], [1.4, 1.2], 0.45, y);
    m.cyl(0.34, 0.04, HOUSE.paper, { at: [x, y + 0.42, z], sides: 12 });
    m.bar([x, y, z], [x, y + 1.3, z], 0.024, HOUSE.steel);

    for (let side = 0; side < 8; side += 1) {
      const [from, to] = [(side / 8) * PI * 2, ((side + 1) / 8) * PI * 2];

      const corners = [
        [x + Math.sin(from) * 0.7, y + 1.18, z + Math.cos(from) * 0.7],
        [x + Math.sin(to) * 0.7, y + 1.18, z + Math.cos(to) * 0.7],
        [x, y + 1.46, z],
      ] as const;

      const ink = side % 2 === 0 ? blind : HOUSE.paper;

      m.face(corners, ink, { glow: 0.25 });
      m.face(corners.toReversed(), shade(ink, 0.7), { glow: 0.2 });
    }

    for (const side of [-1, 1]) {
      m.cyl(0.15, 0.26, HOUSE.oakPale, {
        at: [x + side * 0.56, y + 0.14, z + 0.06],
        sides: 9,
        top: HOUSE.cream,
      });
    }

    m.cyl(0.04, 0.09, HOUSE.teal, {
      at: [x + 0.12, y + 0.48, z + 0.1],
      sides: 7,
      top: HOUSE.coffee,
    });
  },
  w: 1.7,
};

const beds: Filling = {
  build: ({ blot, m }, [x, y, z]) => {
    blot([x, z], [1.3, 0.6], 0.5, y);
    m.box([1.24, 0.26, 0.46], HOUSE.oak, { at: [x, y + 0.15, z], bevel: 0.02 });
    m.box([1.14, 0.02, 0.36], HOUSE.coffee, { at: [x, y + 0.28, z] });

    for (let index = 0; index < 6; index += 1) {
      const at = x - 0.46 + index * 0.185;

      m.ball(
        0.11 + (index % 3) * 0.02,
        [HOUSE.leaf, HOUSE.leafPale, HOUSE.leafDark][index % 3] ?? HOUSE.leaf,
        {
          at: [at, y + 0.36, z + ((index % 2) - 0.5) * 0.12],
          isFlat: true,
          rings: 3,
          sides: 6,
        }
      );

      if (index % 2 === 0) {
        m.ball(0.045, index === 2 ? HOUSE.yellow : HOUSE.marigold, {
          at: [at + 0.04, y + 0.47, z + 0.06],
          rings: 3,
          sides: 5,
        });
      }
    }
  },
  w: 1.4,
};

const dog: Filling = {
  build: ({ blot, m, mover }, [x, y, z]) => {
    const fur = 0xd8_9c_54;

    blot([x, z], [0.9, 0.7], 0.5, y);
    m.cyl(0.42, 0.07, HOUSE.sky, {
      at: [x, y + 0.06, z],
      sides: 14,
      top: HOUSE.cream,
    });
    mover(breathes(0.7), [x, y + 0.08, z], () => {
      m.ball(1, fur, {
        at: [0, 0.12, 0],
        rings: 5,
        scale: [0.28, 0.14, 0.2],
        sides: 10,
      });
      m.ball(0.13, fur, { at: [0.22, 0.12, 0.13], rings: 5, sides: 9 });
      m.ball(1, HOUSE.cream, {
        at: [0.29, 0.09, 0.22],
        rings: 3,
        scale: [0.06, 0.05, 0.07],
        sides: 7,
      });
      m.bar([-0.24, 0.07, 0.04], [-0.02, 0.05, 0.2], 0.035, fur);

      for (const side of [-1, 1]) {
        m.cyl(0.045, 0.1, shade(fur, 0.8), {
          at: [0.2 + side * 0.08, 0.25, 0.09],
          end: 0.006,
          sides: 4,
        });
      }
    });
  },
  w: 1,
};

/** What stands between the desks, and what stands out on the terrace. */
export const FILLINGS = {
  inside: [lounge, pingPong, library],
  terrace: [parasol, beds, dog],
} as const satisfies Record<string, readonly Filling[]>;

/** The first of `fillings` that goes in `room`, from the one at `turn` on. */
export const fillingIn = (
  fillings: readonly Filling[],
  room: number,
  turn: number
) =>
  fillings
    .keys()
    .map((index) => (index + turn) % fillings.length)
    .find((index) => (fillings[index]?.w ?? 0) <= room);
