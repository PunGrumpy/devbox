import type { Vec3 } from "@/world/engine/types";
import type { PETS } from "@/world/hq/choices";
import type { HouseKit } from "@/world/hq/kit";
import { HOUSE } from "@/world/hq/palette";

export type PetId = (typeof PETS)[number]["id"];

const EYE = 0x2a_22_28;

const eyes = ({ m }: HouseKit, [x, y, z]: Vec3, apart: number) => {
  for (const side of [-1, 1]) {
    m.ball(0.024, EYE, { at: [x + side * apart, y, z], rings: 3, sides: 6 });
  }
};

/** Who lives at the headquarters. */
export const buildPet = {
  cat: (kit, [x, y, z]) => {
    const { m } = kit;
    const fur = 0xf4_ac_4c;

    m.group({ at: [x, y, z], turn: [0, 0.3, 0] }, () => {
      m.lathe(
        [
          [0.2, 0],
          [0.23, 0.12],
          [0.14, 0.36],
          [0.05, 0.44],
        ],
        11,
        fur,
        { scale: [1, 1, 0.9] }
      );
      m.lathe(
        [
          [0.1, 0.02],
          [0.12, 0.14],
          [0.05, 0.32],
        ],
        8,
        HOUSE.cream,
        { at: [0, 0, 0.1] }
      );
      m.ball(1, fur, {
        at: [0, 0.52, 0.04],
        rings: 7,
        scale: [0.2, 0.165, 0.17],
        sides: 12,
      });
      m.ball(1, HOUSE.cream, {
        at: [0, 0.47, 0.16],
        rings: 4,
        scale: [0.09, 0.06, 0.06],
        sides: 8,
      });
      eyes(kit, [0, 0.54, 0.2], 0.075);

      for (const side of [-1, 1]) {
        m.cyl(0.07, 0.13, fur, {
          at: [side * 0.12, 0.69, 0.03],
          end: 0.006,
          sides: 4,
          turn: [0, 0, side * -0.2],
        });
        m.ball(0.06, HOUSE.cream, {
          at: [side * 0.09, 0.03, 0.19],
          rings: 3,
          sides: 7,
        });
      }

      m.bar([0.18, 0.05, -0.1], [0.34, 0.1, 0.06], 0.04, fur);
      m.bar([0.34, 0.1, 0.06], [0.3, 0.2, 0.18], 0.034, HOUSE.cream);
    });
  },
  dog: (kit, [x, y, z]) => {
    const { m } = kit;
    const fur = 0xd8_9c_54;

    m.group({ at: [x, y, z], turn: [0, 0.4, 0] }, () => {
      m.ball(1, fur, {
        at: [0, 0.16, -0.02],
        rings: 6,
        scale: [0.24, 0.15, 0.3],
        sides: 11,
      });
      m.ball(1, fur, {
        at: [0, 0.38, 0.22],
        rings: 7,
        scale: [0.17, 0.16, 0.16],
        sides: 11,
      });
      m.ball(1, HOUSE.cream, {
        at: [0, 0.33, 0.36],
        rings: 4,
        scale: [0.08, 0.065, 0.1],
        sides: 8,
      });
      m.ball(0.032, EYE, { at: [0, 0.36, 0.46], rings: 3, sides: 6 });
      eyes(kit, [0, 0.42, 0.355], 0.075);

      for (const side of [-1, 1]) {
        m.cyl(0.075, 0.15, fur, {
          at: [side * 0.12, 0.54, 0.17],
          end: 0.01,
          sides: 4,
          turn: [0, 0, side * -0.3],
        });
        m.ball(1, HOUSE.cream, {
          at: [side * 0.12, 0.05, 0.26],
          rings: 3,
          scale: [0.06, 0.05, 0.1],
          sides: 7,
        });
      }

      m.cyl(0.175, 0.04, HOUSE.aqua, {
        at: [0, 0.27, 0.16],
        sides: 10,
        turn: [0.5, 0, 0],
      });
      m.bar([0, 0.24, -0.28], [0.06, 0.42, -0.3], 0.045, fur);
      m.bar([0.06, 0.42, -0.3], [0.1, 0.46, -0.18], 0.035, HOUSE.cream);
    });
  },
  lizard: (kit, [x, y, z]) => {
    const { m } = kit;
    const skin = 0x5c_6a_48;
    const spot = 0xe0_cc_74;

    m.group({ at: [x, y, z], turn: [0, 0.9, 0] }, () => {
      m.ball(1, skin, {
        at: [0, 0.13, 0],
        rings: 6,
        scale: [0.15, 0.1, 0.32],
        sides: 10,
      });
      m.ball(1, skin, {
        at: [0, 0.21, 0.4],
        rings: 5,
        scale: [0.09, 0.075, 0.15],
        sides: 9,
      });
      m.bar([0, 0.13, 0.24], [0, 0.2, 0.36], 0.075, skin, { sides: 7 });
      eyes(kit, [0, 0.26, 0.44], 0.06);
      m.bar([0, 0.12, -0.24], [-0.05, 0.06, -0.5], 0.075, skin, { end: 0.05 });
      m.bar([-0.05, 0.06, -0.48], [-0.34, 0.04, -0.62], 0.05, skin, {
        end: 0.012,
      });
      m.bar([0, 0.19, 0.54], [0.03, 0.18, 0.66], 0.01, 0x54_58_8c, {
        sides: 3,
      });

      for (let index = 0; index < 5; index += 1) {
        m.ball(0.026, spot, {
          at: [((index % 2) - 0.5) * 0.12, 0.215, -0.2 + index * 0.1],
          rings: 3,
          sides: 5,
        });
      }

      for (const side of [-1, 1]) {
        for (const at of [-0.16, 0.18]) {
          m.bar(
            [side * 0.1, 0.1, at],
            [side * 0.24, 0.02, at + 0.06],
            0.032,
            skin
          );
        }
      }
    });
  },
} satisfies Record<Exclude<PetId, "none">, (kit: HouseKit, at: Vec3) => void>;
