import type { Vec3 } from "@/world/engine/types";
import type { PETS } from "@/world/factory/choices";
import type { WorksKit } from "@/world/factory/kit";
import { WORKS } from "@/world/factory/palette";

export type PetId = (typeof PETS)[number]["id"];

const INK = 0x2a_22_28;

/** Who lives in the factory. */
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
