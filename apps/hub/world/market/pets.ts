import type { Vec3 } from "@/world/engine/types";
import type { PETS } from "@/world/market/choices";
import type { MarketKit } from "@/world/market/kit";
import { breathes, pecks, wags } from "@/world/market/motions";
import { MARKET } from "@/world/market/palette";

const { PI } = Math;

export type PetId = (typeof PETS)[number]["id"];

/** The cat of the market, asleep, with a tail that is not. */
export const buildCat = ({ m, mover }: MarketKit, at: Vec3, turn: number) => {
  const fur = 0xf2_f0_ea;
  const dark = 0x3a_35_40;

  mover(breathes(turn), at, () => {
    m.ball(1, fur, {
      at: [0, 0.13, 0],
      paint: (up, round) =>
        round > 0.55 && round < 0.85 && up > 0.4 ? dark : fur,
      scale: [0.36, 0.16, 0.23],
      sides: 14,
    });
    m.group({ at: [0.27, 0.17, 0.12] }, () => {
      m.ball(1, fur, {
        paint: (_, round) => (round > 0.4 && round < 0.8 ? dark : fur),
        rings: 7,
        scale: [0.15, 0.13, 0.14],
        sides: 10,
      });

      for (const side of [-1, 1]) {
        m.lathe(
          [
            [0.05, 0],
            [0, 0.09],
          ],
          4,
          side > 0 ? dark : fur,
          { at: [side * 0.08, 0.09, 0], isFlat: true, isOpen: true }
        );
        m.box([0.05, 0.012, 0.012], MARKET.dark, {
          at: [side * 0.055, 0.015, 0.137],
        });
      }

      m.ball(0.016, 0xc9_8d_5a, {
        at: [0, -0.02, 0.143],
        rings: 3,
        sides: 4,
      });
    });
  });

  mover(
    wags(turn),
    [
      at[0] - 0.34 * Math.cos(turn) + 0.05 * Math.sin(turn),
      at[1] + 0.07,
      at[2] + 0.34 * Math.sin(turn) + 0.05 * Math.cos(turn),
    ],
    () => {
      m.bar([0, 0, 0], [0.16, 0.02, 0.05], 0.036, dark, { sides: 6 });
      m.bar([0.16, 0.02, 0.05], [0.28, 0.03, 0.13], 0.032, dark, { sides: 6 });
      m.ball(0.034, fur, { at: [0.29, 0.03, 0.14], rings: 4, sides: 6 });
    }
  );
};

const buildDog = ({ blot, m, mover }: MarketKit, at: Vec3) => {
  const tan = 0xc9_8d_52;
  const shirt = 0x2f_a0_7f;

  blot([at[0], at[2]], [1, 0.7], 0.6, at[1]);
  mover(breathes(-0.5), at, () => {
    m.ball(1, tan, {
      at: [-0.02, 0.17, 0],
      scale: [0.5, 0.18, 0.24],
      sides: 14,
    });
    m.lathe(
      [
        [0.2, -0.2],
        [0.262, -0.1],
        [0.27, 0.06],
        [0.23, 0.2],
      ],
      12,
      shirt,
      {
        at: [0.06, 0.175, 0],
        isOpen: true,
        paint: (up) => (Math.floor(up * 7) % 2 === 0 ? 0xf0_ea_d9 : shirt),
        scale: [0.78, 1, 1],
        turn: [0, 0, -PI / 2],
      }
    );
    m.group({ at: [0.52, 0.13, 0.1], turn: [0, -0.35, 0] }, () => {
      m.ball(1, tan, { rings: 7, scale: [0.18, 0.13, 0.15], sides: 10 });
      m.ball(1, 0xe2_b9_8a, {
        at: [0.15, -0.03, 0.02],
        rings: 5,
        scale: [0.11, 0.065, 0.075],
        sides: 8,
      });
      m.ball(0.03, MARKET.dark, {
        at: [0.255, -0.005, 0.02],
        rings: 4,
        sides: 6,
      });

      for (const side of [-1, 1]) {
        m.lathe(
          [
            [0.055, 0],
            [0, 0.12],
          ],
          4,
          0x8a_5a_30,
          {
            at: [-0.05, 0.08, side * 0.1],
            isFlat: true,
            isOpen: true,
            turn: [side * 0.5, 0, 0.3],
          }
        );
      }

      m.box([0.05, 0.012, 0.012], MARKET.dark, {
        at: [0.09, 0.045, 0.133],
        turn: [0, 0.4, 0],
      });
    });

    for (const [x, z] of [
      [0.36, 0.26],
      [0.26, 0.31],
      [-0.34, 0.27],
      [-0.26, 0.33],
    ] as const) {
      m.bar([x, 0.07, z * 0.55], [x + 0.14, 0.045, z + 0.12], 0.045, tan, {
        sides: 6,
      });
    }

    m.bar([-0.46, 0.13, 0], [-0.68, 0.07, 0.12], 0.04, tan, { sides: 6 });
  });
};

const FEATHERS = { dark: 0x4a_3a_2e, gold: 0xd8_9a_3c, pale: 0xf4_ec_dc };

const buildHen = ({ blot, m, mover }: MarketKit, at: Vec3) => {
  blot([at[0], at[2]], [0.62, 0.5], 0.6, at[1]);
  mover(breathes(-0.7), at, () => {
    for (const side of [-1, 1]) {
      m.bar([0, 0, side * 0.07], [0, 0.16, side * 0.07], 0.018, 0xe8_a0_2e);
      m.box([0.13, 0.02, 0.09], 0xe8_a0_2e, { at: [0.03, 0.01, side * 0.08] });
    }

    m.ball(1, 0, {
      at: [0, 0.33, 0],
      paint: (up, round) =>
        Math.sin(round * PI * 14) * Math.cos(up * 17) > 0.45
          ? FEATHERS.dark
          : FEATHERS.pale,
      scale: [0.31, 0.22, 0.21],
      sides: 14,
    });

    for (const [turn, long] of [
      [0.5, 0.3],
      [0.85, 0.34],
      [1.2, 0.28],
    ] as const) {
      m.bar(
        [-0.2, 0.4, 0],
        [-0.2 - Math.cos(turn) * long, 0.4 + Math.sin(turn) * long, 0],
        0.06,
        FEATHERS.dark,
        { end: 0.03 }
      );
    }

    for (const side of [-1, 1]) {
      m.ball(1, FEATHERS.gold, {
        at: [-0.03, 0.34, side * 0.17],
        rings: 5,
        scale: [0.2, 0.13, 0.07],
        sides: 8,
      });
    }
  });
  mover(pecks(-0.7), [at[0] + 0.14, 0.42, at[2] + 0.12], () => {
    m.bar([0, -0.04, 0], [0.06, 0.2, 0], 0.09, FEATHERS.pale, {
      end: 0.07,
      sides: 8,
    });
    m.ball(0.1, FEATHERS.pale, { at: [0.08, 0.23, 0], rings: 6, sides: 8 });
    m.lathe(
      [
        [0.035, 0],
        [0, 0.1],
      ],
      4,
      0xf0_a8_2c,
      { at: [0.16, 0.22, 0], isFlat: true, isOpen: true, turn: [0, 0, -PI / 2] }
    );

    for (const [x, high] of [
      [0.03, 0.05],
      [0.08, 0.07],
      [0.13, 0.05],
    ] as const) {
      m.ball(high, 0xf0_90_24, { at: [x, 0.33, 0], rings: 3, sides: 5 });
    }

    for (const side of [-1, 1]) {
      m.ball(0.018, MARKET.dark, {
        at: [0.13, 0.26, side * 0.072],
        rings: 3,
        sides: 4,
      });
    }
  });
};

/** Who sleeps in the way of the market, by who a person wants there. */
export const buildPet = {
  cat: (kit, at) => {
    const { blot } = kit;

    blot([at[0], at[2]], [0.9, 0.6], 0.6, at[1]);
    kit.m.group({}, () => {
      buildCat(kit, at, -0.4);
    });
  },
  dog: buildDog,
  hen: buildHen,
} satisfies Record<Exclude<PetId, "none">, (kit: MarketKit, at: Vec3) => void>;
