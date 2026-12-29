import type { Vec3 } from "@/world/engine/types";
import type { Staff } from "@/world/control/choices";
import { ROOM } from "@/world/control/palette";
import { shade } from "@/world/town/ink";
import type { Mesher } from "@/world/town/mesher";

export interface Made {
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

export const HEADS = {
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
    m.box([0.1, 0.02, 0.06], ROOM.leaf, {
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
