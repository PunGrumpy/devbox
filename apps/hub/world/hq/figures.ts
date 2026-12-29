import type { Vec2, Vec3 } from "@/world/engine/types";
import type { MaskId } from "@/world/hq/atlas";
import type { Staff } from "@/world/hq/choices";
import type { Look, WearId } from "@/world/hq/looks";
import { HOUSE } from "@/world/hq/palette";
import type { Atlas } from "@/world/town/atlas";
import type { Build } from "@/world/town/figures";
import { mix, shade } from "@/world/town/ink";
import { createMesher } from "@/world/town/mesher";
import type { Mesher } from "@/world/town/mesher";

const { PI } = Math;

const CHEST = { middle: 0.45, reach: [0.27, 0.25, 0.2] } as const;
const TROUSERS = 0x33_44_54;
const PAW = 0x5e_46_3a;

const HEADS_ARE = {
  capybara: [0.36, 0.31, 0.34],
  cat: [0.36, 0.32, 0.32],
  dog: [0.36, 0.32, 0.32],
  elephant: [0.37, 0.33, 0.32],
  fox: [0.36, 0.32, 0.32],
  owl: [0.38, 0.33, 0.31],
  rabbit: [0.33, 0.31, 0.31],
} satisfies Record<Staff, Vec3>;

const sized = ([x, y, z]: Vec3, size: number) =>
  [x * size, y * size, z * size] satisfies Vec3;

/** How large one of the staff is in its `look`. Its arms and its shoes are of the colour of its shirt. */
export const buildOf = (staff: Staff, { shirt, size }: Look) =>
  ({
    chest: { middle: CHEST.middle, reach: sized(CHEST.reach, size) },
    limb: shirt,
    middle: 0.92 + (size - 1) * 0.9,
    reach: sized(HEADS_ARE[staff], size),
    tall: 1.28 * size,
  }) satisfies Build;

export const MASK = {
  capybara: null,
  cat: "cat",
  dog: "dog",
  elephant: null,
  fox: "fox",
  owl: "beak",
  rabbit: "plain",
} satisfies Record<Staff, MaskId | null>;

interface Made {
  readonly fur: number;
  readonly isFine: boolean;
  readonly m: Mesher;
  readonly middle: number;
  readonly reach: Vec3;
}

const ear = (
  { m }: Made,
  ink: number,
  inner: number,
  { at, high, turn, wide }: { at: Vec3; high: number; turn: Vec3; wide: number }
) => {
  m.group({ at, turn }, () => {
    m.cyl(wide, high, ink, { at: [0, high / 2, 0], end: 0.006, sides: 5 });
    m.face(
      [
        [-wide * 0.5, 0.03, wide * 0.86],
        [wide * 0.5, 0.03, wide * 0.86],
        [0, high * 0.8, wide * 0.2],
      ],
      inner
    );
  });
};

const HEADS = {
  capybara: (made) => {
    const { fur, m, middle } = made;

    m.ball(1, shade(fur, 0.86), {
      at: [0, middle - 0.1, 0.17],
      rings: 6,
      scale: [0.24, 0.17, 0.22],
      sides: 10,
    });

    m.ball(1, 0x4a_30_20, {
      at: [0, middle - 0.02, 0.345],
      rings: 4,
      scale: [0.085, 0.045, 0.045],
      sides: 8,
    });

    for (const side of [-1, 1]) {
      m.ball(0.075, shade(fur, 0.72), {
        at: [side * 0.24, middle + 0.24, -0.06],
        rings: 4,
        sides: 7,
      });
    }

    m.ball(0.115, 0xf8_9c_1c, {
      at: [0.02, middle + 0.4, -0.02],
      rings: 6,
      sides: 9,
    });
    m.box([0.1, 0.02, 0.06], HOUSE.leaf, {
      at: [0.06, middle + 0.515, -0.02],
      turn: [0, 0.5, 0.3],
    });
  },
  cat: (made) => {
    const { m, middle } = made;
    const dark = 0x58_42_36;

    for (const side of [-1, 1]) {
      ear(made, dark, 0x8a_66_5c, {
        at: [side * 0.21, middle + 0.2, 0],
        high: 0.28,
        turn: [0, 0, side * -0.26],
        wide: 0.13,
      });
    }

    m.bar([0.1, 0.3, -0.16], [0.44, 0.42, -0.24], 0.045, dark);
    m.bar([0.44, 0.42, -0.24], [0.5, 0.74, -0.22], 0.045, dark, { end: 0.035 });
  },
  dog: (made) => {
    const { fur, m, middle } = made;
    const brown = 0x7c_4e_2c;

    for (const side of [-1, 1]) {
      m.group(
        {
          at: [side * 0.33, middle + 0.12, 0.02],
          turn: [0, 0, side * 0.24],
        },
        () => {
          m.ball(1, brown, {
            at: [0, -0.1, 0],
            rings: 6,
            scale: [0.075, 0.22, 0.13],
            sides: 8,
          });
        }
      );
    }

    m.ball(1, brown, {
      at: [0.16, middle + 0.24, 0.02],
      rings: 4,
      scale: [0.16, 0.085, 0.2],
      sides: 8,
    });
    m.bar([0, 0.34, -0.18], [0.16, 0.62, -0.32], 0.05, fur, { end: 0.03 });
  },
  elephant: (made) => {
    const { fur, m, middle } = made;

    for (const side of [-1, 1]) {
      m.group(
        {
          at: [side * 0.46, middle + 0.02, -0.04],
          turn: [0, side * -0.36, side * -0.12],
        },
        () => {
          m.ball(1, shade(fur, 0.9), {
            rings: 7,
            scale: [0.25, 0.31, 0.05],
            sides: 11,
          });
          m.ball(1, 0xd8_c4_c0, {
            at: [side * -0.01, -0.01, 0.022],
            rings: 6,
            scale: [0.18, 0.23, 0.045],
            sides: 10,
          });
        }
      );
    }

    m.bar([0, middle - 0.06, 0.28], [0, middle - 0.16, 0.42], 0.085, fur, {
      end: 0.075,
      sides: 8,
    });
    m.bar([0, middle - 0.16, 0.42], [0.03, middle - 0.36, 0.47], 0.075, fur, {
      end: 0.06,
      sides: 8,
    });
    m.bar([0.03, middle - 0.36, 0.47], [0.1, middle - 0.42, 0.56], 0.06, fur, {
      end: 0.05,
      sides: 8,
    });
    m.ball(0.078, fur, { at: [0, middle - 0.16, 0.42], rings: 4, sides: 8 });
  },
  fox: (made) => {
    const { fur, m, middle } = made;

    for (const side of [-1, 1]) {
      ear(made, fur, 0xfc_ea_d2, {
        at: [side * 0.22, middle + 0.19, 0],
        high: 0.36,
        turn: [0, 0, side * -0.3],
        wide: 0.145,
      });
    }

    m.group({ at: [0.2, 0.3, -0.18], turn: [0, 0, -0.95] }, () => {
      m.lathe(
        [
          [0.04, 0],
          [0.13, 0.18],
          [0.14, 0.32],
          [0.09, 0.46],
          [0, 0.6],
        ],
        9,
        fur,
        { paint: (up) => (up > 0.62 ? 0xff_f4_e2 : fur) }
      );
    });
  },
  owl: (made) => {
    const { fur, m, middle } = made;

    for (const side of [-1, 1]) {
      m.group(
        {
          at: [side * 0.24, middle + 0.2, 0.04],
          turn: [0, 0, side * -0.62],
        },
        () => {
          m.cyl(0.09, 0.26, shade(fur, 0.78), {
            at: [0, 0.12, 0],
            end: 0.004,
            sides: 4,
          });
        }
      );
      m.group(
        {
          at: [side * 0.27, 0.46, -0.06],
          turn: [0, 0, side * 0.3],
        },
        () => {
          m.ball(1, shade(fur, 0.8), {
            rings: 5,
            scale: [0.07, 0.24, 0.15],
            sides: 7,
          });
        }
      );
    }
  },
  rabbit: (made) => {
    const { fur, m, middle } = made;

    for (const side of [-1, 1]) {
      m.group(
        {
          at: [side * 0.13, middle + 0.22, -0.02],
          turn: [side > 0 ? 0.16 : -0.05, 0, side * -0.16],
        },
        () => {
          m.ball(1, fur, {
            at: [0, 0.27, 0],
            rings: 7,
            scale: [0.085, 0.3, 0.055],
            sides: 8,
          });
          m.ball(1, 0xe4_c4_b0, {
            at: [0, 0.27, 0.024],
            rings: 6,
            scale: [0.05, 0.22, 0.04],
            sides: 7,
          });
        }
      );
    }

    m.ball(0.1, 0xff_ff_ff, { at: [0.12, 0.28, -0.22], rings: 4, sides: 7 });
  },
} satisfies Record<Staff, (made: Made) => void>;

const hoop = (
  m: Mesher,
  [x, y, z]: Vec3,
  [radius, wide]: Vec2,
  ink: number,
  sides = 10
) => {
  for (let side = 0; side < sides; side += 1) {
    const [one, other] = [
      (side / sides) * PI * 2,
      ((side + 1) / sides) * PI * 2,
    ];

    m.bar(
      [x + Math.cos(one) * radius, y + Math.sin(one) * radius, z],
      [x + Math.cos(other) * radius, y + Math.sin(other) * radius, z],
      wide,
      ink,
      { sides: 4 }
    );
  }
};

const over = ({ m, middle }: Made, make: () => void) => {
  m.group({ at: [0, middle, 0], turn: [-0.58, 0, 0] }, make);
};

const WEARS = {
  apron: ({ m }, { extra }) => {
    m.box([0.34, 0.36, 0.03], extra, {
      at: [0, 0.4, 0.2],
      bevel: 0.012,
      turn: [0.12, 0, 0],
    });
    m.box([0.2, 0.09, 0.02], shade(extra, 0.78), { at: [0, 0.31, 0.23] });
  },
  beanie: ({ m, middle, reach }, { extra }) => {
    m.lathe(
      [
        [reach[0] * 0.72, 0],
        [reach[0] * 0.7, 0.1],
        [reach[0] * 0.44, 0.2],
        [0, 0.24],
      ],
      12,
      extra,
      { at: [0, middle + reach[1] * 0.68, -0.03], turn: [-0.12, 0, 0] }
    );
    m.lathe(
      [
        [reach[0] * 0.78, -0.03],
        [reach[0] * 0.8, 0.05],
      ],
      12,
      shade(extra, 0.8),
      { at: [0, middle + reach[1] * 0.68, -0.03], turn: [-0.12, 0, 0] }
    );
    m.ball(0.07, HOUSE.white, {
      at: [0, middle + reach[1] * 0.68 + 0.27, -0.07],
      rings: 5,
      sides: 8,
    });
  },
  bow: ({ m, middle, reach }, { extra }) => {
    const y = middle + reach[1] * 0.94;

    for (const side of [-1, 1]) {
      m.ball(1, extra, {
        at: [0.12 + side * 0.075, y, 0.08],
        rings: 4,
        scale: [0.085, 0.06, 0.035],
        sides: 7,
        turn: [0, 0, side * 0.35],
      });
    }

    m.ball(0.035, shade(extra, 0.75), {
      at: [0.12, y, 0.1],
      rings: 4,
      sides: 6,
    });
  },
  bucket: ({ m, middle, reach }, { extra }) => {
    m.lathe(
      [
        [reach[0] * 0.98, -0.05],
        [reach[0] * 0.66, 0.05],
        [reach[0] * 0.6, 0.2],
        [0, 0.23],
      ],
      13,
      extra,
      { at: [0, middle + reach[1] * 0.74, 0] }
    );
    m.lathe(
      [
        [reach[0] * 0.67, 0.05],
        [reach[0] * 0.655, 0.1],
      ],
      13,
      shade(extra, 0.7),
      { at: [0, middle + reach[1] * 0.745, 0], isOpen: true }
    );
  },
  cap: ({ m, middle, reach }, { extra }) => {
    m.lathe(
      [
        [reach[0] * 0.76, 0],
        [reach[0] * 0.7, 0.1],
        [reach[0] * 0.38, 0.19],
        [0, 0.21],
      ],
      12,
      extra,
      { at: [0, middle + reach[1] * 0.7, -0.02] }
    );
    m.box([0.34, 0.03, 0.22], shade(extra, 0.82), {
      at: [0, middle + reach[1] * 0.72, reach[2] * 0.95],
      bevel: 0.012,
      turn: [0.16, 0, 0],
    });
  },
  flower: ({ m, middle, reach }, { extra }) => {
    for (let index = 0; index < 11; index += 1) {
      const turn = (index / 11) * PI * 2;

      m.ball(0.052, index % 2 === 0 ? extra : HOUSE.marigold, {
        at: [
          Math.sin(turn) * reach[0] * 0.72,
          middle + reach[1] * 0.74,
          Math.cos(turn) * reach[2] * 0.72,
        ],
        rings: 4,
        sides: 6,
      });
    }
  },
  glasses: (made) => {
    over(made, () => {
      const z = made.reach[2] * 1.07;

      for (const side of [-1, 1]) {
        hoop(made.m, [side * 0.132, 0.012, z], [0.098, 0.015], HOUSE.coal);
        made.m.bar(
          [side * 0.23, 0.01, z],
          [side * 0.34, 0.03, 0.02],
          0.012,
          HOUSE.coal,
          { sides: 3 }
        );
      }

      made.m.bar([-0.04, 0.02, z], [0.04, 0.02, z], 0.014, HOUSE.coal, {
        sides: 3,
      });
    });
  },
  headset: ({ m, middle, reach }, { extra }) => {
    for (let step = 0; step < 8; step += 1) {
      const [one, other] = [(step / 8) * PI, ((step + 1) / 8) * PI];
      const at = (turn: number) =>
        [
          Math.cos(turn) * reach[0] * 1.07,
          middle + 0.02 + Math.sin(turn) * reach[1] * 1.12,
          -0.02,
        ] satisfies Vec3;

      m.bar(at(one), at(other), 0.026, extra, { sides: 5 });
    }

    for (const side of [-1, 1]) {
      m.cyl(0.115, 0.08, extra, {
        at: [side * reach[0] * 1.05, middle + 0.02, 0],
        sides: 10,
        turn: [0, 0, PI / 2],
      });
      m.cyl(0.075, 0.09, HOUSE.marigold, {
        at: [side * reach[0] * 1.06, middle + 0.02, 0],
        glow: 0.6,
        sides: 9,
        turn: [0, 0, PI / 2],
      });
    }
  },
  hood: ({ m }, { extra, shirt }) => {
    m.ball(1, shade(shirt, 0.84), {
      at: [0, 0.64, -0.15],
      rings: 5,
      scale: [0.25, 0.13, 0.15],
      sides: 10,
    });

    for (const side of [-1, 1]) {
      m.bar([side * 0.08, 0.62, 0.17], [side * 0.09, 0.44, 0.22], 0.013, extra);
    }
  },
  scarf: ({ m }, { extra }) => {
    m.lathe(
      [
        [0.2, 0.56],
        [0.27, 0.6],
        [0.27, 0.67],
        [0.19, 0.71],
      ],
      12,
      extra,
      {
        paint: (_, round) =>
          Math.floor(round * 12) % 3 === 0 ? shade(extra, 0.76) : extra,
      }
    );
    m.box([0.11, 0.28, 0.04], extra, {
      at: [0.11, 0.47, 0.215],
      bevel: 0.012,
      turn: [0.1, 0, 0.1],
    });
    m.box([0.115, 0.05, 0.042], shade(extra, 0.76), {
      at: [0.125, 0.37, 0.222],
      turn: [0.1, 0, 0.1],
    });
  },
  shades: (made) => {
    over(made, () => {
      const z = made.reach[2] * 1.05;

      for (const side of [-1, 1]) {
        made.m.box([0.2, 0.13, 0.03], HOUSE.coal, {
          at: [side * 0.125, 0.02, z],
          bevel: 0.03,
          turn: [0, side * 0.3, 0],
        });
        made.m.box([0.06, 0.02, 0.005], HOUSE.white, {
          at: [side * 0.125 - 0.02, 0.05, z + 0.02],
          shine: 0.6,
          turn: [0, side * 0.3, 0.5],
        });
        made.m.bar(
          [side * 0.22, 0.02, z - 0.03],
          [side * 0.34, 0.03, 0],
          0.014,
          HOUSE.coal,
          { sides: 3 }
        );
      }
    });
  },
  straw: ({ m, middle, reach }, { extra }) => {
    m.lathe(
      [
        [reach[0] * 1.34, 0],
        [reach[0] * 0.8, 0.09],
        [reach[0] * 0.4, 0.2],
        [0.02, 0.29],
      ],
      16,
      extra,
      {
        at: [0, middle + reach[1] * 0.74, 0],
        isFlat: true,
        paint: (up) => (up > 0.3 && up < 0.6 ? shade(extra, 0.86) : extra),
      }
    );
    m.lathe(
      [
        [0.04, 0.03],
        [reach[0] * 1.32, -0.005],
      ],
      16,
      shade(extra, 0.6),
      { at: [0, middle + reach[1] * 0.74, 0], isOpen: true }
    );
  },
  stripes: () => {},
  tie: ({ m }, { extra }) => {
    m.box([0.075, 0.05, 0.03], shade(extra, 0.85), { at: [0, 0.625, 0.17] });
    m.box([0.085, 0.24, 0.02], extra, {
      at: [0, 0.48, 0.215],
      bevel: 0.006,
      turn: [-0.14, 0, 0],
    });
  },
} satisfies Record<WearId, (made: Made, look: Look) => void>;

const clothes = ({ isFine, m }: Made, { extra, shirt, size, wears }: Look) => {
  const { middle, reach } = CHEST;
  const [x, y, z] = sized(reach, size);
  const isStriped = wears.includes("stripes");

  m.ball(1, shirt, {
    at: [0, middle, 0],
    paint: (up) =>
      isStriped && Math.floor(up * 9) % 2 === 0
        ? mix(shirt, extra, 0.65)
        : shirt,
    rings: isFine ? 9 : 5,
    scale: [x, y, z],
    sides: isFine ? 12 : 7,
  });
  m.ball(1, TROUSERS, {
    at: [0, middle - y * 0.62, 0],
    rings: 4,
    scale: [x * 0.92, y * 0.5, z * 0.96],
    sides: isFine ? 9 : 6,
  });
};

const badge = ({ m }: Made) => {
  const { middle, reach } = CHEST;

  m.group({ at: [0, middle, 0] }, () => {
    m.box([0.2, 0.18, 0.02], HOUSE.coal, {
      at: [0, -reach[1] * 0.27, reach[2] * 0.96],
      bevel: 0.01,
      turn: [0.28, 0, 0],
    });
  });
};

/** One of the staff, in what it wears to work. */
export const staffGeometry = (
  staff: Staff,
  look: Look,
  atlas: Atlas,
  isFine: boolean
) => {
  const m = createMesher(atlas.white);
  const { middle, reach } = buildOf(staff, look);
  const { fur, wears } = look;
  const made = { fur, isFine, m, middle, reach } satisfies Made;

  clothes(made, look);

  if (!wears.includes("apron")) {
    badge(made);
  }

  m.ball(1, fur, {
    at: [0, middle, 0],
    rings: isFine ? 9 : 5,
    scale: reach,
    sides: isFine ? 16 : 8,
  });
  HEADS[staff](made);

  if (isFine) {
    for (const wear of wears) {
      WEARS[wear](made, look);
    }
  }

  return m.build();
};

/** A sleeve with a paw out of it. The sleeve has the colour of the shirt of whoever has it on. */
export const armGeometry = (atlas: Atlas, isFine: boolean) => {
  const m = createMesher(atlas.white);
  const sides = isFine ? 6 : 4;

  m.bar([0, 0.03, 0], [0, -0.27, 0], 0.066, HOUSE.white, {
    end: 0.06,
    sides,
    tint: 1,
  });
  m.bar([0, -0.25, 0], [0, -0.37, 0], 0.046, PAW, { sides });
  m.ball(0.068, PAW, {
    sides,
    at: [0, -0.4, 0.01],
    rings: isFine ? 4 : 3,
  });

  return m.build();
};

/** A leg of dark trousers with a shoe under it, which has the colour of the shirt. */
export const legGeometry = (atlas: Atlas, isFine: boolean) => {
  const m = createMesher(atlas.white);

  m.bar([0, 0.04, 0], [0, -0.17, 0], 0.085, TROUSERS, {
    end: 0.078,
    sides: isFine ? 6 : 4,
  });
  m.box([0.15, 0.075, 0.24], HOUSE.white, {
    at: [0, -0.185, 0.045],
    bevel: isFine ? 0.03 : 0,
    tint: 1,
  });
  m.box([0.155, 0.03, 0.245], HOUSE.cream, { at: [0, -0.215, 0.045] });

  return m.build();
};
