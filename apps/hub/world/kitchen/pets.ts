import type { Vec3 } from "@/world/engine/types";
import type { PETS } from "@/world/kitchen/choices";
import type { HouseKit } from "@/world/kitchen/kit";
import { HOUSE } from "@/world/kitchen/palette";
import { shade } from "@/world/town/ink";
import type { Motion } from "@/world/town/kit";

export type PetId = (typeof PETS)[number]["id"];

const { PI } = Math;
const EYE = 0x2a_22_28;
const FUR = 0xd0_9c_5c;
const CAT = 0xe8_a8_4c;
const SKIN = 0x9c_c0_5c;

const eyes = ({ m }: HouseKit, [x, y, z]: Vec3, apart: number) => {
  for (const side of [-1, 1]) {
    m.ball(0.028, EYE, { at: [x + side * apart, y, z], rings: 3, sides: 6 });
  }
};

const wags = (({ idle }) => ({
  turn: [0, Math.sin(idle * 7) * (idle % 7 < 3 ? 0.5 : 0.1), 0],
})) satisfies Motion;

const breathes = (({ idle }) => ({
  size: [1, 1 + 0.03 * Math.sin(idle * 1.8), 1],
  turn: [0, 0, 0],
})) satisfies Motion;

/** Who lives in the restaurant. */
export const buildPet = {
  cat: (kit) => {
    const { m, mover, stool } = kit;

    stool([0, 0, 0], HOUSE.blue, 0.36);
    m.group({ at: [0, 0.36, 0], turn: [0, 0.3, 0] }, () => {
      m.lathe(
        [
          [0.19, 0],
          [0.21, 0.12],
          [0.14, 0.32],
          [0.1, 0.4],
        ],
        11,
        CAT
      );
      m.ball(1, CAT, {
        at: [0, 0.52, 0.03],
        rings: 7,
        scale: [0.18, 0.15, 0.15],
        sides: 11,
      });
      m.ball(1, HOUSE.bone, {
        at: [0, 0.47, 0.145],
        rings: 4,
        scale: [0.08, 0.05, 0.05],
        sides: 8,
      });
      m.ball(1, HOUSE.bone, {
        at: [0, 0.18, 0.12],
        rings: 4,
        scale: [0.12, 0.14, 0.1],
        sides: 8,
      });
      eyes(kit, [0, 0.55, 0.165], 0.075);

      for (const side of [-1, 1]) {
        m.cyl(0.065, 0.14, shade(CAT, 0.8), {
          at: [side * 0.11, 0.67, 0.02],
          end: 0.01,
          sides: 5,
          turn: [0, 0, side * -0.2],
        });
        m.ball(0.06, HOUSE.bone, {
          at: [side * 0.08, 0.03, 0.19],
          rings: 3,
          sides: 7,
        });
      }

      for (const y of [0.58, 0.62]) {
        m.box([0.1, 0.015, 0.05], shade(CAT, 0.66), {
          at: [0, y, 0.15 - (y - 0.58)],
        });
      }
    });
    mover(wags, [0, 0.42, -0.18], () => {
      m.bar([0, 0, 0], [0.2, -0.26, -0.12], 0.045, CAT);
      m.bar([0.2, -0.26, -0.12], [0.34, -0.2, -0.1], 0.045, shade(CAT, 0.7));
    });
  },
  dog: (kit) => {
    const { m, mover } = kit;

    m.group({ turn: [0, 0.2, 0] }, () => {
      mover(breathes, [0, 0, 0], () => {
        m.ball(1, FUR, {
          at: [-0.18, 0.18, 0],
          rings: 6,
          scale: [0.4, 0.18, 0.22],
          sides: 12,
        });
      });
      m.ball(1, shade(FUR, 0.94), {
        at: [-0.42, 0.17, 0.08],
        rings: 5,
        scale: [0.19, 0.16, 0.2],
        sides: 9,
      });
      m.ball(1, FUR, {
        at: [0.24, 0.32, 0.08],
        rings: 7,
        scale: [0.18, 0.17, 0.17],
        sides: 11,
      });
      m.ball(1, HOUSE.bone, {
        at: [0.28, 0.27, 0.24],
        rings: 5,
        scale: [0.1, 0.075, 0.12],
        sides: 9,
      });
      m.ball(0.036, EYE, { at: [0.29, 0.31, 0.35], rings: 3, sides: 7 });
      eyes(kit, [0.25, 0.38, 0.225], 0.08);
      m.ball(1, shade(FUR, 0.6), {
        at: [0.17, 0.4, 0.2],
        rings: 4,
        scale: [0.07, 0.07, 0.05],
        sides: 8,
      });

      for (const side of [-1, 1]) {
        m.cyl(0.075, 0.18, shade(FUR, 0.7), {
          at: [0.24 + side * 0.13, 0.5, 0.05],
          end: 0.012,
          sides: 5,
          turn: [0, 0, side * -0.34],
        });
        m.ball(1, HOUSE.bone, {
          at: [0.16 + side * 0.09, 0.05, 0.3],
          rings: 3,
          scale: [0.06, 0.05, 0.13],
          sides: 7,
        });
      }

      m.cyl(0.165, 0.05, HOUSE.blueDark, {
        at: [0.16, 0.24, 0.05],
        sides: 11,
        turn: [0.3, 0, -0.5],
      });
    });
    mover(wags, [-0.56, 0.2, 0.1], () => {
      m.bar([0, 0, 0], [-0.22, 0.12, -0.02], 0.05, FUR);
      m.bar([-0.22, 0.12, -0.02], [-0.26, 0.28, 0], 0.045, HOUSE.bone);
    });
  },
  gecko: (kit) => {
    const { m, mover } = kit;

    m.box([0.6, 0.1, 0.4], HOUSE.steelDark, { at: [0, 0.05, 0] });
    m.box([0.14, 0.9, 0.1], HOUSE.teakDark, { at: [0, 0.5, -0.04] });
    m.box([0.62, 0.66, 0.08], HOUSE.bluePale, {
      at: [0, 0.72, 0.04],
      bevel: 0.03,
    });
    m.group({ at: [0, 0.7, 0.1], turn: [0, 0, 0.3] }, () => {
      m.ball(1, SKIN, {
        at: [0, 0, 0],
        rings: 5,
        scale: [0.085, 0.17, 0.05],
        sides: 9,
      });
      m.ball(1, SKIN, {
        at: [0, 0.21, 0.02],
        rings: 5,
        scale: [0.09, 0.09, 0.06],
        sides: 9,
      });
      eyes(kit, [0, 0.24, 0.07], 0.06);

      for (const side of [-1, 1]) {
        for (const up of [-1, 1]) {
          m.bar(
            [side * 0.06, up * 0.1, 0],
            [side * 0.19, up * 0.1 + 0.06, 0.01],
            0.026,
            shade(SKIN, 0.86)
          );
          m.ball(0.036, SKIN, {
            at: [side * 0.2, up * 0.1 + 0.07, 0.01],
            rings: 3,
            sides: 6,
          });
        }
      }

      mover(
        ({ idle }) => ({ turn: [0, 0, Math.sin(idle * 2.4) * 0.3] }),
        [0, -0.15, 0],
        () => {
          m.bar([0, 0, 0], [0.04, -0.28, 0], 0.045, shade(SKIN, 0.9), {
            end: 0.01,
          });
        }
      );
    });
    m.cyl(0.11, 0.02, HOUSE.lit, {
      at: [0.2, 0.92, 0.09],
      shine: 0.8,
      sides: 10,
      turn: [PI / 2, 0, 0],
    });
  },
} satisfies Record<Exclude<PetId, "none">, (kit: HouseKit) => void>;
