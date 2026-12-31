import type { Vec3 } from "@/world/engine/types";
import type { PETS } from "@/world/factory/choices";
import type { WorksKit } from "@/world/factory/kit";
import { WORKS } from "@/world/factory/palette";

export type PetId = (typeof PETS)[number]["id"];

const INK = 0x2a_22_28;
const ALONG = [0, 0, Math.PI / 2] as const;

const vest = (
  m: WorksKit["m"],
  { at: [x, y, z], long, r }: { at: Vec3; long: number; r: number }
) => {
  m.cyl(r, long, WORKS.yellow, { at: [x, y, z], sides: 18, turn: ALONG });

  for (const side of [-1, 1]) {
    m.cyl(r + 0.004, 0.028, WORKS.white, {
      at: [x + side * long * 0.24, y, z],
      shine: 0.35,
      sides: 18,
      turn: ALONG,
    });
  }
};

/** Who lives in the factory: each sleeps, or keeps watch, where it is warm. */
export const buildPet = {
  cat: ({ m }, [x, y, z]) => {
    const fur = 0xf4_ea_da;
    const pale = 0xff_fa_f0;
    const patch = 0xe0_98_44;

    m.group({ at: [x, y, z], turn: [0, 0.5, 0] }, () => {
      m.ball(1, fur, {
        at: [0, 0.14, 0],
        rings: 7,
        scale: [0.36, 0.18, 0.27],
        sides: 14,
      });

      for (const [at, turn] of [
        [-0.12, 0.2],
        [0.02, 0],
        [0.16, -0.2],
      ] as const) {
        m.ball(1, turn === 0 ? 0x5c_50_48 : patch, {
          at: [at, 0.26, -0.03 - at * 0.3],
          rings: 4,
          scale: [0.1, 0.07, 0.13],
          sides: 8,
        });
      }

      m.ball(1, fur, {
        at: [0.26, 0.17, 0.17],
        rings: 7,
        scale: [0.17, 0.145, 0.15],
        sides: 12,
      });
      m.ball(1, pale, {
        at: [0.3, 0.13, 0.28],
        rings: 4,
        scale: [0.075, 0.05, 0.05],
        sides: 8,
      });

      for (const side of [-1, 1]) {
        m.cyl(0.06, 0.12, side < 0 ? patch : 0x5c_50_48, {
          at: [0.26 + side * 0.1, 0.32, 0.15],
          end: 0.006,
          sides: 4,
          turn: [0, 0, side * -0.2],
        });
        m.bar(
          [0.27 + side * 0.08, 0.19, 0.31],
          [0.27 + side * 0.035, 0.18, 0.325],
          0.01,
          INK,
          { sides: 3 }
        );
      }

      m.bar([-0.3, 0.07, 0.04], [-0.16, 0.06, 0.27], 0.055, fur, { sides: 7 });
      m.bar([-0.16, 0.06, 0.27], [0.1, 0.06, 0.31], 0.05, pale, {
        end: 0.04,
        sides: 7,
      });
    });
  },
  dog: ({ m }, [x, y, z]) => {
    const fur = 0xa8_64_38;
    const dark = 0x74_40_24;
    const tan = 0xe0_a8_6c;

    m.group({ at: [x, y, z], turn: [0, 0.5, 0] }, () => {
      m.ball(1, fur, {
        at: [-0.04, 0.17, 0],
        rings: 7,
        scale: [0.46, 0.14, 0.15],
        sides: 14,
      });
      vest(m, { at: [-0.04, 0.17, 0], long: 0.26, r: 0.158 });

      for (const side of [-1, 1]) {
        m.bar([0.28, 0.1, side * 0.09], [0.46, 0.03, side * 0.13], 0.04, tan, {
          sides: 6,
        });
        m.bar(
          [-0.36, 0.1, side * 0.09],
          [-0.26, 0.03, side * 0.17],
          0.04,
          tan,
          { sides: 6 }
        );
        m.ball(1, dark, {
          at: [0.38, 0.3, 0.06 + side * 0.13],
          rings: 5,
          scale: [0.075, 0.12, 0.035],
          sides: 8,
        });
        m.ball(0.02, INK, {
          at: [0.51, 0.38, 0.06 + side * 0.055],
          rings: 4,
          sides: 6,
        });
      }

      m.ball(1, fur, {
        at: [0.42, 0.34, 0.06],
        rings: 7,
        scale: [0.13, 0.12, 0.12],
        sides: 12,
      });
      m.bar([0.48, 0.32, 0.06], [0.66, 0.29, 0.06], 0.065, tan, {
        end: 0.045,
        sides: 8,
      });
      m.ball(0.035, INK, { at: [0.69, 0.31, 0.06], rings: 4, sides: 7 });
      m.bar([-0.48, 0.2, 0], [-0.66, 0.36, 0], 0.035, dark, {
        end: 0.012,
        sides: 6,
      });
    });
  },
  goose: ({ m }, [x, y, z]) => {
    const down = 0xfa_f8_f0;
    const bill = 0xf0_8c_2c;

    m.group({ at: [x, y, z], turn: [0, 0.35, 0] }, () => {
      m.ball(1, down, {
        at: [-0.04, 0.34, 0],
        rings: 8,
        scale: [0.3, 0.2, 0.2],
        sides: 14,
      });
      vest(m, { at: [0.03, 0.34, 0], long: 0.17, r: 0.211 });
      m.bar([-0.24, 0.38, 0], [-0.44, 0.5, 0], 0.11, down, {
        end: 0.02,
        sides: 7,
      });
      m.bar([0.16, 0.4, 0], [0.26, 0.86, 0], 0.075, down, {
        end: 0.055,
        sides: 9,
      });
      m.ball(1, down, {
        at: [0.29, 0.92, 0],
        rings: 6,
        scale: [0.105, 0.09, 0.085],
        sides: 10,
      });
      m.bar([0.36, 0.91, 0], [0.52, 0.88, 0], 0.045, bill, {
        end: 0.015,
        sides: 7,
      });

      for (const side of [-1, 1]) {
        m.ball(0.017, INK, {
          at: [0.34, 0.95, side * 0.072],
          rings: 4,
          sides: 6,
        });
        m.bar([0, 0.18, side * 0.08], [0.02, 0, side * 0.09], 0.02, bill, {
          sides: 5,
        });
        m.box([0.14, 0.02, 0.09], bill, { at: [0.06, 0.01, side * 0.09] });
      }
    });
  },
} satisfies Record<Exclude<PetId, "none">, (kit: WorksKit, at: Vec3) => void>;

/** The warm sack that the pet of the factory has for itself. */
export const warmSack = ({ blot, halo, m }: WorksKit) => {
  blot([0, 0], [1.6, 1.3], 0.4);
  m.box([1.1, 0.16, 0.86], WORKS.greenDark, { at: [0, 0.08, 0], bevel: 0.03 });

  for (let index = 0; index < 5; index += 1) {
    m.box([0.1, 0.02, 0.62], 0xff_b0_48, {
      at: [(index - 2) * 0.19, 0.165, 0],
      shine: 0.8,
    });
  }

  m.ball(1, WORKS.pinePale, {
    at: [0, 0.22, 0],
    rings: 5,
    scale: [0.48, 0.09, 0.38],
    sides: 12,
  });
  halo([0, 0.3, 0.3], 1.6, 0xff_b0_58, 0.3);
};
