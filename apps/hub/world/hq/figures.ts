import type { Vec3 } from "@/world/engine/types";
import type { MaskId } from "@/world/hq/atlas";
import type { Staff } from "@/world/hq/choices";
import { HOUSE } from "@/world/hq/palette";
import type { Atlas } from "@/world/town/atlas";
import type { Build } from "@/world/town/figures";
import { shade } from "@/world/town/ink";
import { createMesher } from "@/world/town/mesher";
import type { Mesher } from "@/world/town/mesher";

const CHEST = { middle: 0.45, reach: [0.27, 0.25, 0.2] } as const;
const TROUSERS = 0x3a_44_60;
const SHIRT = 0xfb_f7_ee;

const animal = (limb: number, more: Partial<Build> = {}) =>
  ({
    chest: CHEST,
    limb,
    middle: 0.92,
    reach: [0.36, 0.32, 0.32],
    tall: 1.28,
    ...more,
  }) satisfies Build;

export const BUILDS = {
  capybara: animal(0x9a_6a_3e, { reach: [0.36, 0.31, 0.34] }),
  cat: animal(0xf2_e2_c4),
  dog: animal(0xd8_a0_58),
  elephant: animal(0x92_a4_bc, { reach: [0.37, 0.33, 0.32] }),
  fox: animal(0xf0_86_24),
  owl: animal(0x8a_64_40, { reach: [0.38, 0.33, 0.31] }),
  rabbit: animal(0xf4_ee_e6, { reach: [0.33, 0.31, 0.31] }),
} satisfies Record<Staff, Build>;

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
    const dark = 0x5b_40_38;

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

const clothes = ({ isFine, m }: Made) => {
  const { middle, reach } = CHEST;
  const [x, y, z] = reach;

  m.ball(1, 0xff_ff_ff, {
    at: [0, middle, 0],
    rings: isFine ? 6 : 5,
    scale: reach,
    sides: isFine ? 10 : 7,
    tint: 1,
  });
  m.ball(1, TROUSERS, {
    at: [0, middle - y * 0.62, 0],
    rings: 4,
    scale: [x * 0.9, y * 0.5, z * 0.94],
    sides: isFine ? 8 : 6,
  });

  if (!isFine) {
    return;
  }

  for (const side of [-1, 1]) {
    m.group(
      {
        at: [side * 0.07, middle + y * 0.72, z * 0.72],
        turn: [-0.5, side * 0.3, side * 0.5],
      },
      () => {
        m.box([0.13, 0.055, 0.03], SHIRT, {});
      }
    );
    m.bar(
      [side * 0.12, middle + y * 0.74, z * 0.62],
      [side * 0.035, middle + 0.005, z * 1.08],
      0.014,
      HOUSE.yellow,
      { sides: 3 }
    );
  }
};

const badge = ({ m }: Made) => {
  const { middle, reach } = CHEST;

  m.group({ at: [0, middle, 0] }, () => {
    m.box([0.235, 0.215, 0.02], HOUSE.paper, {
      at: [0, -reach[1] * 0.27, reach[2] * 0.93],
      turn: [0.28, 0, 0],
    });
    m.box([0.2, 0.175, 0.02], HOUSE.coal, {
      at: [0, -reach[1] * 0.27 - 0.002, reach[2] * 0.93 + 0.006],
      turn: [0.28, 0, 0],
    });
  });
};

/** One of the staff, in what it wears to work: its shirt takes the colour of the app it works in. */
export const staffGeometry = (staff: Staff, atlas: Atlas, isFine: boolean) => {
  const m = createMesher(atlas.white);
  const { limb: fur, middle, reach } = BUILDS[staff];
  const made = { fur, isFine, m, middle, reach } satisfies Made;

  clothes(made);
  badge(made);
  m.ball(1, fur, {
    at: [0, middle, 0],
    rings: isFine ? 8 : 5,
    scale: reach,
    sides: isFine ? 14 : 8,
  });
  HEADS[staff](made);

  return m.build();
};

/** A sleeve with a paw out of it, which has the colour of whose it is. */
export const armGeometry = (atlas: Atlas, isFine: boolean) => {
  const m = createMesher(atlas.white);
  const sides = isFine ? 6 : 4;

  m.bar([0, 0.03, 0], [0, -0.24, 0], 0.062, SHIRT, { end: 0.056, sides });
  m.bar([0, -0.22, 0], [0, -0.37, 0], 0.046, 0xff_ff_ff, { sides, tint: 1 });
  m.ball(0.066, 0xff_ff_ff, {
    sides,
    at: [0, -0.4, 0.01],
    rings: isFine ? 4 : 3,
    tint: 1,
  });

  return m.build();
};

export const legGeometry = (atlas: Atlas, isFine: boolean) => {
  const m = createMesher(atlas.white);

  m.bar([0, 0.04, 0], [0, -0.17, 0], 0.082, TROUSERS, {
    end: 0.076,
    sides: isFine ? 6 : 4,
  });
  m.box([0.14, 0.075, 0.23], 0xff_ff_ff, {
    at: [0, -0.19, 0.045],
    bevel: isFine ? 0.03 : 0,
    tint: 1,
  });

  return m.build();
};
