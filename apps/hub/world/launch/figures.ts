import type { Vec2, Vec3 } from "@/world/engine/types";
import type { Crew } from "@/world/launch/choices";
import type { Look } from "@/world/launch/looks";
import { PORT } from "@/world/launch/palette";
import type { Atlas } from "@/world/town/atlas";
import type { Build } from "@/world/town/figures";
import { shade } from "@/world/town/ink";
import { createMesher } from "@/world/town/mesher";
import type { Mesher } from "@/world/town/mesher";

const { PI } = Math;
const CHEST = { middle: 0.44, reach: [0.29, 0.26, 0.23] } as const;
const HEAD = { middle: 0.93, reach: [0.33, 0.32, 0.31] } as const;
const GLOVE = 0x4c_5c_70;
const SOLE = 0x5c_6a_7a;
const BRASS = 0xc8_98_48;

const HELMET = { opens: 0.84, r: 0.47, up: 0.48 } as const;

const sized = ([x, y, z]: Vec3, size: number) =>
  [x * size, y * size, z * size] satisfies Vec3;

/** How large one of the crew is in its `look`. Its arms and its legs are of the colour of its suit. */
export const buildOf = ({ size, suit }: Look) =>
  ({
    chest: { middle: CHEST.middle, reach: sized(CHEST.reach, size) },
    limb: suit,
    middle: HEAD.middle + (size - 1) * 0.9,
    reach: sized(HEAD.reach, size),
    tall: 1.36 * size,
  }) satisfies Build;

interface Made {
  readonly isFine: boolean;
  readonly look: Look;
  readonly m: Mesher;
  readonly middle: number;
}

const helmet = ({ isFine, look, m, middle }: Made, ink: number) => {
  const { opens, r, up } = HELMET;
  const rings = isFine ? 9 : 5;
  const sides = isFine ? 18 : 9;

  const shell = Array.from({ length: rings + 1 }, (_, ring) => {
    const angle = PI - ((PI - opens) * ring) / rings;

    return [
      ring === 0 ? 0 : Math.sin(angle) * r,
      Math.cos(angle) * r,
    ] satisfies Vec2;
  });

  const [wide, out] = [Math.sin(opens) * r, Math.cos(opens) * r];

  const rim = [
    [wide + 0.02, out - 0.05],
    [wide + 0.045, out],
    [wide + 0.02, out + 0.045],
    [wide - 0.03, out + 0.03],
    [wide - 0.045, out - 0.12],
  ] as const;

  m.group({ at: [0, middle + 0.02, -0.035], turn: [PI / 2 - up, 0, 0] }, () => {
    m.lathe(shell, sides, ink, { isOpen: true });
    m.lathe(rim, sides, shade(look.suit, 0.74), { isOpen: true });
  });
};

const stripe = ({ m, middle }: Made, ink: number, wide = 0.1) => {
  const r = HELMET.r + 0.018;

  m.lathe(
    [
      [r - 0.03, -wide],
      [r, -wide],
      [r, wide],
      [r - 0.03, wide],
    ],
    18,
    ink,
    {
      arc: 1.75,
      at: [0, middle + 0.02, -0.035],
      isFlat: true,
      isOpen: true,
      turn: [0, PI, PI / 2],
    }
  );
};

const head = ({ isFine, look, m, middle }: Made) => {
  const reach = sized(HEAD.reach, look.size);

  m.ball(1, look.skin, {
    at: [0, middle, 0],
    rings: isFine ? 9 : 5,
    scale: reach,
    sides: isFine ? 14 : 8,
  });

  m.ball(1, look.hair, {
    at: [0, middle + reach[1] * 0.42, -0.05],
    rings: isFine ? 6 : 4,
    scale: [reach[0] * 0.99, reach[1] * 0.74, reach[2] * 0.94],
    sides: isFine ? 12 : 7,
  });
};

const suit = ({ isFine, look, m }: Made) => {
  const { middle } = CHEST;
  const [x, y, z] = sized(CHEST.reach, look.size);

  m.ball(1, look.suit, {
    at: [0, middle, 0],
    rings: isFine ? 8 : 5,
    scale: [x, y, z],
    sides: isFine ? 12 : 7,
  });
  m.cyl(x * 0.93, 0.09, look.spot, {
    at: [0, middle - y * 0.42, 0],
    scale: [1, 1, z / x],
    sides: isFine ? 12 : 7,
  });
  m.cyl(0.25, 0.07, shade(look.suit, 0.82), {
    at: [0, 0.655, 0],
    sides: isFine ? 12 : 7,
  });
  m.box([0.25, 0.19, 0.04], PORT.coal, {
    at: [0, middle - 0.055, z * 0.92],
    bevel: 0.015,
    turn: [0.24, 0, 0],
  });
};

const pack = ({ look, m }: Made, ink = shade(look.suit, 0.86)) => {
  m.box([0.5, 0.54, 0.24], ink, { at: [0, 0.54, -0.32], bevel: 0.05 });
};

const pod = ({ m, middle }: Made, ink: number, r = 0.13) => {
  for (const side of [-1, 1]) {
    m.cyl(r, 0.1, ink, {
      at: [side * 0.46, middle, -0.04],
      sides: 10,
      turn: [0, 0, PI / 2],
    });
  }
};

const BODIES = {
  commander: (made) => {
    const { look, m, middle } = made;

    helmet(made, PORT.suit);
    pack(made);
    pod(made, look.spot);
    stripe(made, look.spot);
    m.bar(
      [0.46, middle + 0.06, -0.06],
      [0.54, middle + 0.62, -0.12],
      0.02,
      SOLE
    );
    m.ball(0.06, look.spot, {
      at: [0.54, middle + 0.64, -0.12],
      rings: 4,
      sides: 7,
    });
  },
  cook: (made) => {
    const { look, m, middle } = made;

    helmet(made, PORT.suit);
    pack(made, look.spot);
    m.cyl(0.25, 0.14, PORT.white, {
      at: [0, middle + 0.47, -0.1],
      end: 0.27,
      sides: 12,
      turn: [-0.16, 0, 0],
    });

    for (const [x, z] of [
      [-0.17, 0.02],
      [0.17, 0.02],
      [0, -0.2],
      [0, 0.12],
    ] as const) {
      m.ball(0.17, PORT.white, {
        at: [x * 0.9, middle + 0.6, z - 0.12],
        rings: 5,
        sides: 9,
      });
    }

    m.cyl(0.27, 0.07, PORT.coal, {
      at: [-0.36, 0.62, -0.44],
      sides: 12,
      turn: [PI / 2, 0, 0],
    });
    m.bar([-0.4, 0.86, -0.44], [-0.52, 1.36, -0.44], 0.035, SOLE);
  },
  diver: (made) => {
    const { look, m, middle } = made;

    helmet(made, BRASS);
    pod(made, shade(BRASS, 0.78), 0.17);
    m.lathe(
      [
        [0.42, 0],
        [0.4, 0.05],
        [0.28, 0.12],
      ],
      14,
      shade(BRASS, 0.88),
      { at: [0, 0.6, -0.02] }
    );
    m.cyl(0.13, 0.14, shade(BRASS, 0.78), {
      at: [0, middle + 0.48, -0.12],
      sides: 9,
    });

    for (const side of [-1, 1]) {
      m.lathe(
        [
          [0.14, 0],
          [0.14, 0.56],
          [0.05, 0.7],
          [0.05, 0.78],
        ],
        9,
        look.spot,
        { at: [side * 0.17, 0.26, -0.36] }
      );
    }
  },
  engineer: (made) => {
    const { look, m, middle } = made;

    helmet(made, PORT.suit);
    pack(made, shade(look.spot, 0.86));
    m.group({ at: [0, middle + 0.02, -0.05], turn: [-0.46, 0, 0] }, () => {
      m.lathe(
        [
          [0.54, 0.22],
          [0.53, 0.26],
          [0.47, 0.29],
          [0.42, 0.42],
          [0.26, 0.54],
          [0, 0.58],
        ],
        16,
        look.spot
      );
      m.box([0.1, 0.1, 0.72], shade(look.spot, 0.84), {
        at: [0, 0.53, 0],
        bevel: 0.03,
      });
    });
    m.bar([0.3, 0.5, -0.4], [0.5, 1.24, -0.4], 0.05, PORT.steelDark);
    m.lathe(
      [
        [0.08, -0.05],
        [0.17, -0.05],
        [0.17, 0.05],
        [0.08, 0.05],
      ],
      8,
      PORT.steelDark,
      { arc: 4.6, at: [0.54, 1.36, -0.4], isFlat: true, turn: [PI / 2, 0, 0] }
    );
  },
  gardener: (made) => {
    const { look, m, middle } = made;

    helmet(made, PORT.suit);
    m.cyl(0.29, 0.46, shade(look.spot, 0.86), {
      at: [0, 0.46, -0.34],
      end: 0.34,
      sides: 11,
    });

    for (const [turn, tilt, long] of [
      [-0.9, 0.7, 0.82],
      [0.9, 0.7, 0.86],
      [2.6, 0.5, 0.7],
      [0, 0.16, 0.98],
      [-2.4, 0.55, 0.72],
    ] as const) {
      m.group({ at: [0, 0.64, -0.36], turn: [0, turn, 0] }, () => {
        m.group({ turn: [tilt, 0, 0] }, () => {
          m.ball(1, turn > 0 ? PORT.leaf : shade(PORT.leaf, 0.84), {
            at: [0, long / 2, 0],
            rings: 5,
            scale: [0.12, long / 2, 0.05],
            sides: 7,
          });
        });
      });
    }

    m.bar([0, middle + 0.44, -0.1], [0, middle + 0.6, -0.08], 0.022, PORT.leaf);

    for (const side of [-1, 1]) {
      m.ball(1, PORT.leaf, {
        at: [side * 0.1, middle + 0.64, -0.08],
        rings: 4,
        scale: [0.11, 0.05, 0.07],
        sides: 7,
        turn: [0, 0, side * 0.4],
      });
    }
  },
  navigator: (made) => {
    const { look, m, middle } = made;

    helmet(made, PORT.suit);
    pack(made, shade(look.spot, 0.9));
    pod(made, look.spot, 0.18);
    m.bar([-0.3, 0.7, -0.4], [-0.44, middle + 0.5, -0.34], 0.035, SOLE);
    m.group({ at: [-0.46, middle + 0.6, -0.3], turn: [1.1, 0, 0.2] }, () => {
      m.lathe(
        [
          [0.03, -0.02],
          [0.24, 0.04],
          [0.33, 0.16],
        ],
        12,
        look.spot,
        { isOpen: true }
      );
      m.lathe(
        [
          [0.33, 0.16],
          [0.22, 0.06],
          [0, 0.02],
        ],
        12,
        PORT.white,
        { isOpen: true }
      );
      m.cyl(0.04, 0.2, SOLE, { at: [0, 0.12, 0], sides: 6 });
    });
  },
  pilot: (made) => {
    const { look, m, middle } = made;

    helmet(made, PORT.suit);
    m.group({ at: [0, middle + 0.02, -0.05], turn: [-0.42, 0, 0] }, () => {
      m.lathe(
        [
          [0.62, -0.05],
          [0.62, 0.05],
        ],
        14,
        look.spot,
        {
          arc: 2.1,
          at: [0, 0, 0],
          isOpen: true,
          turn: [0, PI / 2, PI / 2],
        }
      );
      m.box([0.1, 0.26, 0.72], look.spot, {
        at: [0, 0.46, -0.04],
        bevel: 0.04,
      });
    });

    for (const side of [-1, 1]) {
      m.lathe(
        [
          [0.12, 0],
          [0.15, 0.1],
          [0.15, 0.56],
          [0, 0.76],
        ],
        10,
        PORT.steel,
        { at: [side * 0.19, 0.26, -0.36] }
      );
      m.cyl(0.13, 0.12, PORT.amber, {
        at: [side * 0.19, 0.22, -0.36],
        end: 0.09,
        sides: 9,
      });

      const wing = [
        [0.24, 0.42],
        [0.78, 0.34],
        [0.72, 0.52],
        [0.24, 0.84],
      ] as const;

      for (const way of [-1, 1]) {
        const seen = wing.map(
          ([x, y]) => [side * x, y, -0.38 + way * 0.025] satisfies Vec3
        );

        m.face(way * side > 0 ? seen : seen.toReversed(), look.spot);
      }
    }
  },
} satisfies Record<Crew, (made: Made) => void>;

/** One of the crew, in its suit. */
export const crewGeometry = (
  crew: Crew,
  look: Look,
  atlas: Atlas,
  isFine: boolean
) => {
  const m = createMesher(atlas.white);

  const made = {
    isFine,
    look,
    m,
    middle: buildOf(look).middle,
  } satisfies Made;

  suit(made);
  head(made);
  BODIES[crew](made);

  return m.build();
};

/** Somebody with no more to it than a shadow needs. */
export const shadeGeometry = (atlas: Atlas) => {
  const m = createMesher(atlas.white);

  m.ball(0.47, PORT.coal, { at: [0, 0.95, -0.03], rings: 5, sides: 8 });
  m.box([0.5, 0.54, 0.24], PORT.coal, { at: [0, 0.54, -0.32] });
  m.cyl(0.25, 0.62, PORT.coal, { at: [0, 0.33, 0], end: 0.22, sides: 7 });

  return m.build();
};

/** A sleeve with a glove at its end, and a joint between. */
export const armGeometry = (atlas: Atlas, isFine: boolean) => {
  const m = createMesher(atlas.white);
  const sides = isFine ? 7 : 4;

  m.bar([0, 0.04, 0], [0, -0.27, 0], 0.085, PORT.white, {
    sides,
    end: 0.075,
    tint: 1,
  });
  m.bar([0, -0.25, 0], [0, -0.3, 0], 0.086, PORT.steel, { sides });
  m.ball(0.088, GLOVE, {
    sides,
    at: [0, -0.375, 0.01],
    rings: isFine ? 5 : 3,
  });

  return m.build();
};

/** A leg of the suit with a moon boot under it. */
export const legGeometry = (atlas: Atlas, isFine: boolean) => {
  const m = createMesher(atlas.white);

  m.bar([0, 0.05, 0], [0, -0.13, 0], 0.108, PORT.white, {
    end: 0.1,
    sides: isFine ? 8 : 4,
    tint: 1,
  });
  m.box([0.2, 0.1, 0.27], GLOVE, {
    at: [0, -0.165, 0.035],
    bevel: isFine ? 0.035 : 0,
  });
  m.box([0.21, 0.035, 0.28], SOLE, { at: [0, -0.212, 0.035] });

  return m.build();
};
