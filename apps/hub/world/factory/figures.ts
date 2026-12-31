import type { Vec3 } from "@/world/engine/types";
import type { MaskId } from "@/world/factory/atlas";
import type { Crew } from "@/world/factory/choices";
import type { Look } from "@/world/factory/looks";
import { WORKS } from "@/world/factory/palette";
import type { Atlas } from "@/world/town/atlas";
import type { Build } from "@/world/town/figures";
import { shade } from "@/world/town/ink";
import { createMesher } from "@/world/town/mesher";
import type { Mesher } from "@/world/town/mesher";

const { PI } = Math;
const CHEST = { middle: 0.47, reach: [0.3, 0.25, 0.26] } as const;
const HEAD = 0.35;
const BOOT = 0x4a_38_2c;

const TILT = 0.5;

/** How large one of the crew is in its `look`. Its arms and its legs are of the colour of its overalls. */
export const buildOf = ({ overalls, size }: Look) =>
  ({
    chest: {
      middle: CHEST.middle,
      reach: [
        CHEST.reach[0] * size,
        CHEST.reach[1] * size,
        CHEST.reach[2] * size,
      ],
    },
    limb: overalls,
    middle: 0.98 + (size - 1) * 0.9,
    reach: [HEAD * size, HEAD * 0.97 * size, HEAD * size],
    tall: 1.34 * size,
  }) satisfies Build;

/** What is under the face of one of the crew. */
export const maskOf = (crew: Crew) =>
  (crew === "beard" ? "beard" : "plain") satisfies MaskId;

interface Made {
  readonly isFine: boolean;
  readonly look: Look;
  readonly m: Mesher;
  readonly middle: number;
}

const onHead = (
  { look: { size }, m, middle }: Made,
  tilt: number,
  make: () => void
) => {
  m.group({ size, at: [0, middle, 0], turn: [-tilt, 0, 0] }, make);
};

const WEARS = {
  beard: (made) => {
    const { look, m } = made;

    onHead(made, 0, () => {
      m.ball(1, shade(look.wood, 0.56), {
        at: [0, -0.2, 0.13],
        rings: 5,
        scale: [0.27, 0.22, 0.24],
        sides: 9,
      });
    });
    onHead(made, TILT, () => {
      m.lathe(
        [
          [0.33, 0.14],
          [0.35, 0.18],
          [0.34, 0.24],
          [0.31, 0.25],
          [0.24, 0.35],
          [0, 0.42],
        ],
        14,
        look.extra,
        { paint: (up) => (up < 0.5 ? shade(look.extra, 0.78) : look.extra) }
      );
    });
  },
  cap: (made) => {
    const { look, m } = made;

    onHead(made, TILT, () => {
      m.ball(1, look.extra, {
        at: [0, 0.27, 0.01],
        rings: 6,
        scale: [0.41, 0.17, 0.42],
        sides: 14,
        turn: [0.16, 0, 0],
      });
      m.ball(1, shade(look.extra, 0.6), {
        at: [0, 0.2, 0.38],
        rings: 4,
        scale: [0.27, 0.035, 0.17],
        sides: 12,
        turn: [0.42, 0, 0],
      });
      m.ball(0.045, shade(look.extra, 0.76), {
        at: [0, 0.44, -0.02],
        rings: 3,
        sides: 6,
      });
    });
  },
  goggles: (made) => {
    const { look, m } = made;

    onHead(made, 0, () => {
      m.ball(1, shade(look.wood, 0.62), {
        at: [0, 0.12, -0.1],
        rings: 6,
        scale: [0.35, 0.29, 0.3],
        sides: 12,
      });
    });
    onHead(made, 0.72, () => {
      m.lathe(
        [
          [0.335, 0.1],
          [0.365, 0.14],
          [0.33, 0.19],
        ],
        16,
        0x5a_42_34,
        { isOpen: true }
      );

      for (const side of [-1, 1]) {
        m.group(
          { at: [side * 0.135, 0.17, 0.31], turn: [-0.42, side * 0.3, 0] },
          () => {
            m.cyl(0.12, 0.1, look.extra, {
              sides: 12,
              turn: [PI / 2, 0, 0],
            });
            m.cyl(0.088, 0.02, 0x64_c0_d4, {
              at: [0, 0, 0.052],
              glow: 0.3,
              sides: 12,
              turn: [PI / 2, 0, 0],
            });
          }
        );
      }
    });
  },
  hat: (made) => {
    const { look, m } = made;

    onHead(made, TILT, () => {
      m.lathe(
        [
          [0.42, 0.14],
          [0.41, 0.18],
          [0.33, 0.19],
          [0.32, 0.3],
          [0.23, 0.41],
          [0.1, 0.46],
          [0, 0.47],
        ],
        16,
        look.extra,
        { scale: [0.96, 1, 1.02] }
      );
      m.box([0.09, 0.07, 0.52], shade(look.extra, 0.92), {
        at: [0, 0.445, 0],
        bevel: 0.03,
      });
    });
  },
  muffs: (made) => {
    const { look, m } = made;

    onHead(made, 0, () => {
      m.ball(1, shade(look.wood, 0.6), {
        at: [0, 0.12, -0.1],
        rings: 6,
        scale: [0.35, 0.29, 0.31],
        sides: 12,
      });
      m.group({ turn: [-0.24, 0, 0] }, () => {
        m.lathe(
          [
            [0.4, -0.05],
            [0.45, -0.05],
            [0.45, 0.05],
            [0.4, 0.05],
          ],
          14,
          WORKS.coal,
          {
            arc: PI,
            isFlat: true,
            isOpen: true,
            turn: [0, PI / 2, PI / 2],
          }
        );
      });

      for (const side of [-1, 1]) {
        m.cyl(0.18, 0.14, look.extra, {
          at: [side * 0.38, 0, 0],
          end: 0.13,
          sides: 12,
          turn: [0, 0, side * (-PI / 2)],
        });
      }
    });
  },
  scarf: (made) => {
    const { look, m } = made;

    onHead(made, TILT, () => {
      m.lathe(
        [
          [0.335, 0.1],
          [0.36, 0.14],
          [0.32, 0.27],
          [0.18, 0.39],
          [0, 0.42],
        ],
        14,
        look.extra,
        {
          isFlat: true,
          paint: (up, round) =>
            (Math.floor(up * 4) + Math.floor(round * 14)) % 3 === 0
              ? WORKS.cream
              : look.extra,
        }
      );

      for (const side of [-1, 1]) {
        m.group(
          { at: [side * 0.1, 0.36, 0.22], turn: [0.2, 0, side * -0.8] },
          () => {
            m.ball(1, look.extra, {
              at: [0, 0.09, 0],
              rings: 4,
              scale: [0.085, 0.15, 0.05],
              sides: 7,
            });
          }
        );
      }

      m.ball(0.07, shade(look.extra, 0.82), {
        at: [0, 0.34, 0.24],
        rings: 4,
        sides: 7,
      });
    });
  },
  welder: (made) => {
    const { look, m } = made;

    onHead(made, 0, () => {
      m.ball(1, shade(look.wood, 0.5), {
        at: [0, 0.12, -0.1],
        rings: 5,
        scale: [0.35, 0.28, 0.31],
        sides: 11,
      });
    });
    onHead(made, 1.3, () => {
      m.lathe(
        [
          [0.36, -0.16],
          [0.4, 0.02],
          [0.4, 0.28],
          [0.33, 0.36],
        ],
        12,
        look.extra,
        {
          arc: PI * 1.1,
          isFlat: true,
          isOpen: true,
          turn: [0, -PI * 0.55, 0],
        }
      );
      m.box([0.34, 0.17, 0.03], WORKS.coal, { at: [0, 0.12, 0.395] });
      m.box([0.28, 0.1, 0.03], 0x54_b4_7c, {
        at: [0, 0.12, 0.405],
        glow: 0.6,
      });
    });

    for (const side of [-1, 1]) {
      m.cyl(0.07, 0.08, WORKS.steel, {
        at: [side * 0.36 * look.size, made.middle + 0.06, 0],
        sides: 8,
        turn: [0, 0, PI / 2],
      });
    }
  },
} satisfies Record<Crew, (made: Made) => void>;

const overallsOf = ({ isFine, look, m }: Made) => {
  const { overalls, size, wood } = look;
  const sides = isFine ? 14 : 8;

  m.lathe(
    [
      [0.2, 0.17],
      [0.285, 0.24],
      [0.29, 0.36],
      [0.245, 0.54],
      [0.17, 0.68],
      [0, 0.72],
    ],
    sides,
    overalls,
    {
      paint: (up) => (up > 0.72 ? shade(wood, 0.94) : overalls),
      scale: [size, 1, size * 0.84],
    }
  );

  if (!isFine) {
    return;
  }

  m.box([0.25, 0.24, 0.05], shade(overalls, 0.66), {
    at: [0, 0.4, 0.215 * size],
    bevel: 0.02,
    turn: [-0.16, 0, 0],
  });

  for (const side of [-1, 1]) {
    m.bar(
      [side * 0.11, 0.5, 0.2 * size],
      [side * 0.13, 0.67, 0.08 * size],
      0.026,
      shade(overalls, 0.66),
      { sides: 4 }
    );
  }
};

/** One of the crew: a peg of turned wood in overalls, with what it is known by on its head. */
export const crewGeometry = (
  crew: Crew,
  look: Look,
  atlas: Atlas,
  isFine: boolean
) => {
  const m = createMesher(atlas.white);
  const { middle, reach } = buildOf(look);
  const made = { isFine, look, m, middle } satisfies Made;

  overallsOf(made);
  m.ball(1, look.wood, {
    at: [0, middle, 0],
    rings: isFine ? 9 : 5,
    scale: reach,
    sides: isFine ? 16 : 8,
  });
  WEARS[crew](made);

  return m.build();
};

/** Somebody with no more to it than a shadow needs. */
export const shadeGeometry = (atlas: Atlas) => {
  const m = createMesher(atlas.white);

  m.ball(1, WORKS.coal, {
    at: [0, 1.02, 0],
    rings: 5,
    scale: [0.4, 0.4, 0.4],
    sides: 8,
  });
  m.cyl(0.29, 0.62, WORKS.coal, { at: [0, 0.36, 0], end: 0.16, sides: 7 });

  return m.build();
};

/** A sleeve with a wooden hand out of it. */
export const armGeometry = (atlas: Atlas, isFine: boolean) => {
  const m = createMesher(atlas.white);
  const sides = isFine ? 6 : 4;
  const from: Vec3 = [0, 0.03, 0];

  m.bar(from, [0, -0.28, 0], 0.07, WORKS.white, { sides, end: 0.062, tint: 1 });
  m.ball(0.078, 0xe4_bc_88, {
    at: [0, -0.35, 0.01],
    rings: isFine ? 4 : 3,
    sides: isFine ? 7 : 5,
  });

  return m.build();
};

/** A leg of its overalls with a boot under it. */
export const legGeometry = (atlas: Atlas, isFine: boolean) => {
  const m = createMesher(atlas.white);

  m.bar([0, 0.05, 0], [0, -0.13, 0], 0.095, WORKS.white, {
    end: 0.088,
    sides: isFine ? 7 : 4,
    tint: 1,
  });
  m.box([0.17, 0.11, 0.26], BOOT, {
    at: [0, -0.17, 0.04],
    bevel: isFine ? 0.035 : 0,
  });

  return m.build();
};
