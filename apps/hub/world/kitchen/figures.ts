import type { Vec2, Vec3 } from "@/world/engine/types";
import type { Crew } from "@/world/kitchen/choices";
import type { Look } from "@/world/kitchen/looks";
import { HOUSE } from "@/world/kitchen/palette";
import type { Atlas } from "@/world/town/atlas";
import type { Build } from "@/world/town/figures";
import { shade } from "@/world/town/ink";
import { createMesher } from "@/world/town/mesher";
import type { Mesher } from "@/world/town/mesher";

const { PI } = Math;
const CHEST = { middle: 0.44, reach: [0.29, 0.27, 0.23] } as const;
const SHIRT = 0xfc_fa_f4;
const STRAP = 0x40_7c_b4;

const HEADS = {
  chilli: { middle: 1, reach: [0.33, 0.43, 0.31] },
  corn: { middle: 1, reach: [0.32, 0.45, 0.31] },
  egg: { middle: 0.99, reach: [0.39, 0.44, 0.37] },
  garlic: { middle: 0.94, reach: [0.45, 0.37, 0.4] },
  lime: { middle: 0.95, reach: [0.42, 0.39, 0.39] },
  mushroom: { middle: 0.93, reach: [0.39, 0.37, 0.36] },
  shallot: { middle: 0.95, reach: [0.4, 0.38, 0.37] },
} as const satisfies Record<Crew, { middle: number; reach: Vec3 }>;

const sized = ([x, y, z]: Vec3, size: number) =>
  [x * size, y * size, z * size] satisfies Vec3;

/** How large one of the crew is in its `look`. Its arms and its legs are of the colour of its skin. */
export const buildOf = (crew: Crew, { size, skin }: Look) => {
  const { middle, reach } = HEADS[crew];

  return {
    chest: { middle: CHEST.middle, reach: sized(CHEST.reach, size) },
    limb: skin,
    middle: middle + (size - 1) * 0.9,
    reach: sized(reach, size),
    tall: 1.42 * size,
  } satisfies Build;
};

interface Made {
  readonly isFine: boolean;
  readonly look: Look;
  readonly m: Mesher;
  readonly middle: number;
  readonly reach: Vec3;
}

const clothes = ({ isFine, look, m }: Made) => {
  const { middle } = CHEST;
  const [x, y, z] = sized(CHEST.reach, look.size);
  const sides = isFine ? 11 : 8;

  m.ball(1, SHIRT, {
    at: [0, middle, 0],
    rings: isFine ? 6 : 5,
    scale: [x, y, z],
    sides,
  });
  m.lathe(
    [
      [1.1, 0.17],
      [1.13, 0.4],
      [1.05, 0.62],
      [0.8, 0.86],
    ],
    isFine ? 10 : 7,
    look.apron,
    {
      arc: 3.5,
      isOpen: true,
      scale: [x, 0.7, z],
      turn: [0, -1.75, 0],
    }
  );
  m.lathe(
    [
      [1.16, 0.4],
      [1.17, 0.47],
    ],
    isFine ? 11 : 8,
    shade(look.apron, 0.72),
    { isOpen: true, scale: [x, 0.7, z] }
  );

  for (const side of [-1, 1]) {
    m.box([0.13, 0.07, 0.03], shade(look.apron, 0.8), {
      at: [side * 0.08, 0.34, -z - 0.05],
      turn: [0, 0, side * -0.5],
    });
  }
};

const head = (
  { isFine, look, m, middle, reach }: Made,
  [sides, rings]: Vec2 = [16, 10]
) => {
  m.ball(1, look.skin, {
    at: [0, middle, 0],
    rings: isFine ? rings : 6,
    scale: reach,
    sides: isFine ? sides : 9,
  });
};

const leaf = (m: Mesher, ink: number, [x, y, z]: Vec3, turn: Vec3) => {
  m.group({ at: [x, y, z], turn }, () => {
    m.ball(1, ink, {
      at: [0, 0.13, 0],
      rings: 4,
      scale: [0.09, 0.16, 0.03],
      sides: 7,
    });
  });
};

const HEADGEAR = {
  band: ({ isFine, look, m, middle, reach }) => {
    const [x, y, z] = reach;

    m.lathe(
      [
        [0.83, 0.59],
        [0.72, 0.74],
        [0.64, 0.74],
      ],
      isFine ? 16 : 9,
      look.apron,
      {
        at: [0, middle, 0],
        isOpen: true,
        scale: [x * 1.04, y, z * 1.03],
        turn: [-0.16, 0, 0],
      }
    );

    for (const side of [-1, 1]) {
      m.box([0.17, 0.08, 0.03], shade(look.apron, 0.86), {
        at: [side * 0.09, middle + y * 0.5, -z * 0.92],
        turn: [0, 0, side * 0.6],
      });
    }
  },
  cap: ({ isFine, look, m, middle, reach }) => {
    const [x, y, z] = reach;

    m.lathe(
      [
        [0.95, 0.44],
        [0.9, 0.74],
        [0.6, 1.08],
        [0, 1.16],
      ],
      isFine ? 14 : 8,
      look.apron,
      {
        at: [0, middle, -0.02],
        scale: [x * 1.04, y, z * 1.04],
        turn: [-0.2, 0, 0],
      }
    );
  },
  wrap: ({ isFine, look, m, middle, reach }) => {
    const [x, y, z] = reach;

    m.lathe(
      [
        [0.88, 0.53],
        [0.93, 0.67],
        [0.8, 0.94],
        [0.3, 1.14],
        [0, 1.16],
      ],
      isFine ? 14 : 8,
      HOUSE.bone,
      {
        at: [0, middle, -0.02],
        paint: (up) => (up < 0.25 ? look.apron : HOUSE.bone),
        scale: [x * 1.05, y, z * 1.05],
        turn: [-0.2, 0, 0],
      }
    );
  },
} satisfies Record<Exclude<Look["hat"], "none">, (made: Made) => void>;

const HEADED = {
  chilli: (made) => {
    const { look, m, middle, reach } = made;
    const top = middle + reach[1];

    head(made);
    m.lathe(
      [
        [0.25, 0],
        [0.21, 0.1],
        [0.1, 0.17],
        [0.05, 0.28],
      ],
      9,
      look.top,
      { at: [0, top - 0.12, -0.04], turn: [-0.14, 0, 0] }
    );
    m.bar([0, top + 0.12, -0.02], [0.12, top + 0.32, -0.04], 0.05, look.top, {
      end: 0.035,
    });
  },
  corn: (made) => {
    const { isFine, look, m, middle, reach } = made;
    const [x, y, z] = reach;
    const rows = isFine ? 9 : 5;
    const sides = isFine ? 14 : 8;

    m.lathe(
      Array.from({ length: rows + 1 }, (_, row) => {
        const angle = (row / rows - 0.5) * PI;

        return [
          row === 0 || row === rows ? 0 : Math.cos(angle),
          Math.sin(angle),
        ] as const;
      }),
      sides,
      look.skin,
      {
        at: [0, middle, 0],
        isFlat: true,
        isOpen: true,
        paint: (up, round) =>
          shade(
            look.skin,
            (Math.floor(up * rows) + Math.floor(round * sides)) % 2 === 0
              ? 1.04
              : 0.92
          ),
        scale: reach,
      }
    );

    for (const turn of [-2.2, -1.2, 1.2, 2.2, PI]) {
      m.group({ at: [0, 0.6, -0.03], turn: [0, turn, 0] }, () => {
        m.ball(1, Math.abs(turn) > 2 ? look.top : shade(look.top, 1.14), {
          at: [0, 0.22, z * 0.98],
          rings: 5,
          scale: [0.17, y * 0.72, 0.045],
          sides: 7,
          turn: [0.2, 0, 0],
        });
      });
    }

    for (const [at, turn] of [
      [-0.06, 0.4],
      [0, 0],
      [0.06, -0.4],
    ] as const) {
      m.bar(
        [at * 0.6, middle + y - 0.04, 0],
        [at - turn * 0.24 * x, middle + y + 0.24, -0.04],
        0.022,
        0xc8_a0_58
      );
    }
  },
  egg: (made) => {
    head(made);
  },
  garlic: (made) => {
    const { isFine, look, m, middle, reach } = made;
    const [x, y, z] = reach;
    const cloves = isFine ? 7 : 5;

    head(made, [13, 8]);

    for (let at = 0; at < cloves; at += 1) {
      const turn = ((at + 0.5) / cloves) * PI * 2 + PI;
      const [across, front] = [Math.sin(turn), Math.cos(turn)];

      if (front < 0.62) {
        m.ball(1, at % 2 === 0 ? look.skin : shade(look.skin, 0.95), {
          at: [across * x * 0.42, middle - 0.02, front * z * 0.42],
          rings: isFine ? 6 : 4,
          scale: [x * 0.68, y * 1.02, z * 0.68],
          sides: isFine ? 7 : 6,
        });
      }
    }

    m.lathe(
      [
        [0.3, 0],
        [0.17, 0.11],
        [0.09, 0.24],
        [0.075, 0.42],
        [0.09, 0.44],
      ],
      isFine ? 10 : 6,
      look.top,
      { at: [0, middle + y * 0.8, -0.03], turn: [-0.1, 0, 0.12] }
    );
  },
  lime: (made) => {
    const { look, m, middle, reach } = made;
    const top = middle + reach[1];

    head(made);
    m.cyl(0.08, 0.06, look.top, { at: [0, top, -0.02], sides: 7 });
    m.bar([0, top, -0.02], [0.02, top + 0.14, -0.03], 0.03, 0x7c_5c_3c);
    leaf(m, look.top, [0.03, top + 0.06, -0.02], [0, 0.3, -1.1]);
    leaf(m, shade(look.top, 1.2), [0, top + 0.07, -0.02], [0, -0.3, 0.9]);
  },
  mushroom: (made) => {
    const { isFine, look, m, middle, reach } = made;
    const [, y, z] = reach;

    head(made, [14, 9]);
    m.group(
      { at: [0, middle + y * 0.62, -z * 0.42], turn: [-0.42, 0, 0] },
      () => {
        m.lathe(
          [
            [0.26, -0.05],
            [0.44, -0.07],
            [0.52, 0],
            [0.51, 0.1],
            [0.41, 0.25],
            [0.22, 0.34],
            [0, 0.37],
          ],
          isFine ? 16 : 11,
          look.top,
          { paint: (up) => (up < 0.16 ? shade(look.skin, 0.88) : look.top) }
        );

        for (const [round, up, size] of [
          [0.36, 0.22, 0.095],
          [-0.62, 0.15, 0.075],
          [1.5, 0.19, 0.08],
          [-2, 0.21, 0.1],
          [2.7, 0.16, 0.08],
        ] as const) {
          const out = up > 0.2 ? 0.41 : 0.465;

          m.ball(1, shade(look.top, 1.24), {
            at: [Math.sin(round) * out, up, Math.cos(round) * out],
            rings: 3,
            scale: [size, size * 0.7, size],
            sides: 6,
          });
        }
      }
    );
  },
  shallot: (made) => {
    const { isFine, look, m, middle, reach } = made;
    const [x, y, z] = reach;

    head(made);
    m.lathe(
      [
        [0.84, 0.5],
        [0.6, 0.86],
        [0.3, 1.14],
        [0.14, 1.42],
      ],
      isFine ? 14 : 8,
      look.top,
      {
        at: [0, middle, -0.02],
        isFlat: true,
        paint: (_, round) =>
          Math.floor(round * 14) % 2 === 0 ? look.top : shade(look.top, 1.12),
        scale: [x, y, z],
        turn: [-0.08, 0, 0],
      }
    );

    for (const [turn, tilt] of [
      [0.3, 0.3],
      [2.4, 0.35],
      [4.4, 0.4],
    ] as const) {
      leaf(m, 0x84_b0_50, [0, middle + y * 1.36, -0.05], [tilt, turn, 0]);
    }
  },
} satisfies Record<Crew, (made: Made) => void>;

/** One of the crew, in its shirt and its apron. */
export const crewGeometry = (
  crew: Crew,
  look: Look,
  atlas: Atlas,
  isFine: boolean
) => {
  const m = createMesher(atlas.white);
  const { middle, reach } = buildOf(crew, look);
  const made = { isFine, look, m, middle, reach } satisfies Made;

  clothes(made);
  HEADED[crew](made);

  if (look.hat !== "none") {
    HEADGEAR[look.hat](made);
  }

  return m.build();
};

/** Somebody with no more to it than a shadow needs. */
export const shadeGeometry = (atlas: Atlas) => {
  const m = createMesher(atlas.white);

  m.ball(0.44, HOUSE.coal, { at: [0, 0.99, 0], rings: 5, sides: 8 });
  m.cyl(0.27, 0.62, HOUSE.coal, { at: [0, 0.35, 0], end: 0.22, sides: 7 });

  return m.build();
};

/** A bare arm out of a short white sleeve. */
export const armGeometry = (atlas: Atlas, isFine: boolean) => {
  const m = createMesher(atlas.white);
  const sides = isFine ? 7 : 4;

  m.bar([0, 0.05, 0], [0, -0.14, 0], 0.1, SHIRT, { end: 0.115, sides });
  m.bar([0, -0.1, 0], [0, -0.32, 0], 0.066, HOUSE.white, { sides, tint: 1 });
  m.ball(0.088, HOUSE.white, {
    sides,
    at: [0, -0.37, 0.01],
    rings: isFine ? 5 : 3,
    tint: 1,
  });

  return m.build();
};

/** A bare leg in a rubber sandal, which everybody has at home. */
export const legGeometry = (atlas: Atlas, isFine: boolean) => {
  const m = createMesher(atlas.white);

  m.bar([0, 0.07, 0], [0, -0.04, 0], 0.125, HOUSE.blueDeep, {
    end: 0.13,
    sides: isFine ? 8 : 4,
  });
  m.bar([0, -0.02, 0], [0, -0.18, 0], 0.075, HOUSE.white, {
    sides: isFine ? 7 : 4,
    tint: 1,
  });
  m.ball(1, HOUSE.white, {
    at: [0, -0.165, 0.05],
    rings: isFine ? 4 : 3,
    scale: [0.09, 0.05, 0.14],
    sides: isFine ? 8 : 5,
    tint: 1,
  });
  m.box([0.2, 0.035, 0.3], HOUSE.bone, { at: [0, -0.212, 0.04] });
  m.box([0.19, 0.04, 0.05], STRAP, { at: [0, -0.12, 0.09] });

  return m.build();
};
