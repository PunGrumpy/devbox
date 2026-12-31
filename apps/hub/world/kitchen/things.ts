import type { Vec3 } from "@/world/engine/types";
import { DEEP, STREET, TILL } from "@/world/kitchen/floor";
import type { House } from "@/world/kitchen/floor";
import { shifted } from "@/world/kitchen/kit";
import type { HouseKit } from "@/world/kitchen/kit";
import { HOUSE } from "@/world/kitchen/palette";
import type { Motion, Piece } from "@/world/town/kit";

const { PI } = Math;

const swayAt = (idle: number) => 0.3 + 0.5 * Math.sin(idle * 0.7);

const sways = (({ idle }) => ({ turn: [0, swayAt(idle), 0] })) satisfies Motion;

const spins = (({ idle }) => ({
  turn: [0, swayAt(idle), idle * 15],
})) satisfies Motion;

const fan = ({ blot, m, mover }: HouseKit) => {
  blot([0, 0], [1, 1], 0.42);
  m.cyl(0.36, 0.09, HOUSE.blueDeep, { at: [0, 0.05, 0], end: 0.28, sides: 16 });
  m.cyl(0.045, 1.5, HOUSE.steel, { at: [0, 0.8, 0], sides: 7 });
  mover(sways, [0, 1.62, 0], () => {
    m.cyl(0.13, 0.32, HOUSE.blueDeep, {
      at: [0, 0, -0.1],
      sides: 10,
      turn: [PI / 2, 0, 0],
    });

    for (const [r, z] of [
      [0.52, 0.12],
      [0.36, 0.2],
    ] as const) {
      m.lathe(
        [
          [r - 0.035, -0.02],
          [r, 0],
          [r - 0.035, 0.02],
          [r - 0.07, 0],
        ],
        20,
        HOUSE.steel,
        { at: [0, 0, z], turn: [PI / 2, 0, 0] }
      );
    }

    for (let ray = 0; ray < 6; ray += 1) {
      const turn = (ray / 6) * PI * 2;

      m.bar(
        [0, 0, 0.23],
        [Math.sin(turn) * 0.5, Math.cos(turn) * 0.5, 0.12],
        0.02,
        HOUSE.steel,
        { sides: 4 }
      );
    }
  });
  mover(spins, [0, 1.62, 0], () => {
    for (let blade = 0; blade < 3; blade += 1) {
      m.group({ turn: [0, 0, (blade / 3) * PI * 2] }, () => {
        m.box([0.24, 0.4, 0.02], HOUSE.bluePale, {
          at: [0.05, 0.25, 0.1],
          bevel: 0.01,
          turn: [0, 0.4, 0],
        });
      });
    }

    m.ball(0.09, HOUSE.amber, { at: [0, 0, 0.16], rings: 5, sides: 9 });
  });
};

const ice = ({ blot, m }: HouseKit) => {
  blot([0, 0], [2, 1.4], 0.42);
  m.box([1.36, 0.62, 0.8], HOUSE.amber, { at: [0, 0.36, 0], bevel: 0.06 });
  m.box([1.38, 0.1, 0.82], HOUSE.bone, { at: [0, 0.62, 0], bevel: 0.03 });
  m.box([1.14, 0.06, 0.58], 0xd4_ec_f4, { at: [0, 0.67, 0] });

  for (const [x, z, turn] of [
    [-0.36, 0.08, 0.3],
    [-0.08, -0.12, 0.8],
    [0.18, 0.1, 0.1],
    [0.4, -0.08, 0.6],
  ] as const) {
    m.box([0.24, 0.18, 0.24], 0xe8_f8_fc, {
      at: [x, 0.74, z],
      bevel: 0.03,
      glow: 0.3,
      turn: [0.2, turn, 0.1],
    });
  }

  for (const [x, z, ink] of [
    [-0.5, -0.14, 0xf0_9c_44],
    [0.06, 0.18, 0x7c_b0_54],
    [0.46, 0.16, 0xf0_9c_44],
  ] as const) {
    m.cyl(0.075, 0.36, ink, { at: [x, 0.84, z], sides: 9, turn: [0, 0, 0.12] });
    m.cyl(0.04, 0.12, HOUSE.bone, { at: [x - 0.03, 1.06, z], sides: 7 });
  }
};

const plant = ({ blot, m }: HouseKit) => {
  blot([0, 0], [0.9, 0.9], 0.4);
  m.cyl(0.24, 0.42, HOUSE.bluePale, {
    at: [0, 0.21, 0],
    end: 0.26,
    sides: 12,
    top: HOUSE.teakDark,
  });
  m.cyl(0.262, 0.1, HOUSE.blueDark, { at: [0, 0.22, 0], sides: 12 });

  for (let leaf = 0; leaf < 9; leaf += 1) {
    const turn = leaf * 2.4;
    const out = 0.12 + (leaf % 3) * 0.09;
    const up = 0.95 - (leaf % 3) * 0.2;

    m.group({ at: [0, 0.4, 0], turn: [0, turn, 0] }, () => {
      m.bar([0, 0, 0], [0, up * 0.7, out], 0.02, HOUSE.leafDark);
      m.ball(1, leaf % 2 === 0 ? HOUSE.leaf : HOUSE.leafDark, {
        at: [0, up * 0.78, out + 0.12],
        rings: 4,
        scale: [0.13, 0.03, 0.22],
        sides: 7,
        turn: [0.5, 0, 0],
      });
    });
  }
};

const saved = ({ blot, m, stool }: HouseKit) => {
  blot([0, 0], [0.8, 0.8], 0.4);
  stool([0, 0, 0], HOUSE.amber, 0.46);
  m.lathe(
    [
      [0.15, 0],
      [0.17, 0.24],
      [0.15, 0.24],
    ],
    11,
    HOUSE.blueDark,
    { at: [0, 0.46, 0], isOpen: true }
  );
  m.bar([0, 0.5, 0], [0.08, 1.2, 0.02], 0.026, HOUSE.teakDark);

  for (const turn of [0.4, 2.1, 3.7, 5.2]) {
    m.ball(1, HOUSE.leaf, {
      at: [0.08 + Math.sin(turn) * 0.1, 1.16, Math.cos(turn) * 0.1],
      rings: 4,
      scale: [0.09, 0.14, 0.09],
      sides: 7,
    });
  }
};

interface Thing {
  readonly at: Vec3;
  readonly build: (kit: HouseKit) => void;
  readonly d: number;
  readonly id: string;
  readonly w: number;
}

const thingsIn = ({ site }: House) => {
  const { main } = site;

  return [
    { at: [0.4, 0, main.d - 1.95], build: fan, d: 0.8, id: "fan", w: 0.8 },
    {
      at: [TILL.x + 0.5, 0, 4.3],
      build: ice,
      d: 0.9,
      id: "ice",
      w: 1.4,
    },
    {
      at: [main.w - 0.4, 0, main.d - 0.5],
      build: plant,
      d: 0.6,
      id: "plant",
      w: 0.6,
    },
  ] satisfies readonly Thing[];
};

/** What else stands about in the house, and what keeps the place of the motorbike free. */
export const thingPieces = (house: House) => {
  const { d, w, x, z } = house.bay;

  return [
    ...thingsIn(house).map(
      ({ at, build, d: deep, id, w: wide }) =>
        ({
          build: (kit) => {
            shifted(kit, at, build);
          },
          d: deep,
          key: `thing:${id}`,
          w: wide,
          x: at[0] - wide / 2,
          z: at[2] - deep / 2,
        }) satisfies Piece<HouseKit>
    ),
    {
      d,
      w,
      build: (kit) => {
        shifted(kit, [x - 2.05, DEEP, z - STREET.lane + 0.42], saved);
      },
      key: "bay",
      x: x - w / 2,
      z: z - d / 2,
    },
  ] satisfies readonly Piece<HouseKit>[];
};
