import type { Vec3 } from "@/world/engine/types";
import type { PETS } from "@/world/launch/choices";
import type { PortKit } from "@/world/launch/kit";
import { PORT } from "@/world/launch/palette";
import { shade } from "@/world/town/ink";

export type PetId = (typeof PETS)[number]["id"];

const { PI } = Math;
const EYE = 0x2a_22_28;
const FUR = 0xc8_90_54;
const SHELL = 0xe0_8a_3c;

const eyes = ({ m }: PortKit, [x, y, z]: Vec3, apart: number) => {
  for (const side of [-1, 1]) {
    m.ball(0.026, EYE, { at: [x + side * apart, y, z], rings: 3, sides: 6 });
  }
};

/** Who lives on the launch site. */
export const buildPet = {
  crab: (kit) => {
    const { m } = kit;

    m.group({ turn: [0, 0.2, 0] }, () => {
      m.ball(1, SHELL, {
        at: [0, 0.17, 0],
        rings: 6,
        scale: [0.28, 0.14, 0.2],
        sides: 12,
      });

      for (const side of [-1, 1]) {
        m.bar([side * 0.09, 0.24, 0.13], [side * 0.1, 0.4, 0.16], 0.02, SHELL);
        m.ball(0.05, PORT.white, {
          at: [side * 0.1, 0.42, 0.16],
          rings: 4,
          sides: 7,
        });
        m.bar([side * 0.24, 0.17, 0.08], [side * 0.42, 0.26, 0.2], 0.04, SHELL);
        m.ball(1, shade(SHELL, 1.1), {
          at: [side * 0.45, 0.37, 0.24],
          rings: 5,
          scale: [0.12, 0.15, 0.07],
          sides: 9,
        });

        for (const at of [-0.12, 0, 0.12]) {
          m.bar(
            [side * 0.22, 0.14, at],
            [side * 0.42, 0.01, at * 1.6],
            0.026,
            shade(SHELL, 0.86)
          );
        }
      }

      eyes(kit, [0, 0.42, 0.205], 0.1);
    });
  },
  dog: (kit) => {
    const { m } = kit;

    m.group({ turn: [0, 0.1, 0] }, () => {
      m.lathe(
        [
          [0.2, 0],
          [0.23, 0.14],
          [0.17, 0.36],
          [0.12, 0.44],
        ],
        11,
        PORT.suit,
        { scale: [1, 1, 0.92] }
      );
      m.cyl(0.19, 0.06, PORT.orange, { at: [0, 0.28, 0], sides: 11 });
      m.ball(1, FUR, {
        at: [0, 0.6, 0.03],
        rings: 7,
        scale: [0.17, 0.16, 0.16],
        sides: 11,
      });
      m.ball(1, PORT.bone, {
        at: [0, 0.55, 0.17],
        rings: 4,
        scale: [0.08, 0.06, 0.09],
        sides: 8,
      });
      m.ball(0.032, EYE, { at: [0, 0.59, 0.26], rings: 3, sides: 6 });
      eyes(kit, [0, 0.65, 0.17], 0.07);

      for (const side of [-1, 1]) {
        m.cyl(0.07, 0.17, shade(FUR, 0.7), {
          at: [side * 0.12, 0.76, 0],
          end: 0.012,
          sides: 5,
          turn: [0, 0, side * -0.3],
        });
        m.ball(1, PORT.suit, {
          at: [side * 0.11, 0.05, 0.17],
          rings: 3,
          scale: [0.07, 0.055, 0.12],
          sides: 7,
        });
      }

      m.lathe(
        [
          [0.21, 0.44],
          [0.29, 0.54],
          [0.3, 0.66],
          [0.24, 0.82],
          [0.12, 0.92],
          [0, 0.95],
        ],
        14,
        PORT.glass,
        { clear: 0.8, glow: 0.1, isOpen: true }
      );
      m.lathe(
        [
          [0.19, 0.42],
          [0.24, 0.45],
          [0.2, 0.49],
        ],
        12,
        PORT.steel,
        { isOpen: true }
      );
      m.bar([0, 0.1, -0.2], [0.1, 0.34, -0.32], 0.045, PORT.suit);
    });
  },
  gull: (kit) => {
    const { m } = kit;

    m.group({ turn: [0, 0.5, 0] }, () => {
      m.ball(1, PORT.white, {
        at: [0, 0.32, 0],
        rings: 6,
        scale: [0.15, 0.15, 0.25],
        sides: 10,
      });
      m.ball(0.12, PORT.white, { at: [0, 0.53, 0.15], rings: 6, sides: 10 });
      m.cyl(0.04, 0.17, PORT.amber, {
        at: [0, 0.51, 0.31],
        end: 0.012,
        sides: 6,
        turn: [PI / 2 + 0.16, 0, 0],
      });
      eyes(kit, [0, 0.56, 0.235], 0.065);

      for (const side of [-1, 1]) {
        m.ball(1, 0x9c_a8_b4, {
          at: [side * 0.14, 0.34, -0.05],
          rings: 5,
          scale: [0.035, 0.11, 0.25],
          sides: 8,
        });
        m.bar([side * 0.05, 0.2, 0], [side * 0.05, 0, 0.02], 0.016, PORT.amber);
      }
    });
  },
} satisfies Record<Exclude<PetId, "none">, (kit: PortKit) => void>;
