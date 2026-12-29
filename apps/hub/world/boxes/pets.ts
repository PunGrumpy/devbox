import type { PETS } from "@/world/boxes/choices";
import type { BoxKit } from "@/world/boxes/kit";
import { bobs, breathes, looks, sways } from "@/world/boxes/motions";
import { WORKS } from "@/world/boxes/palette";
import { WORDS } from "@/world/boxes/words";
import type { Vec3 } from "@/world/engine/types";
import { shade } from "@/world/town/ink";

const { PI } = Math;

export type PetId = (typeof PETS)[number]["id"];

const FUR = 0x34_30_3a;

const buildCat = (kit: BoxKit, [x, y, z]: Vec3) => {
  const { blot, board, m, mover, written } = kit;
  const turn = -0.3;
  const [w, d, high] = [1.02, 0.78, 0.44];
  const ink = WORKS.kraft;

  blot([x, z], [w + 0.4, d + 0.4], 0.6, y);
  m.group({ at: [x, y, z], turn: [0, turn, 0] }, () => {
    m.box([w - 0.06, 0.1, d - 0.06], WORKS.kraftDeep, { at: [0, 0.06, 0] });

    for (const side of [-1, 1]) {
      board([w, high, 0.06], ink, { at: [0, high / 2, (side * d) / 2] });
      board([0.06, high, d], ink, { at: [(side * w) / 2, high / 2, 0] });
      board([0.05, 0.3, d - 0.06], shade(ink, 1.06), {
        at: [side * (w / 2 + 0.14), high - 0.04, 0],
        turn: [0, 0, side * -2.1],
      });
    }

    written(WORDS.notABed, {
      at: [0, high * 0.48, d / 2 + 0.033],
      back: ink,
      high: 0.26,
      ink: WORKS.ink,
      most: 0.94,
      wide: 420,
    });
  });
  mover(breathes(turn), [x, y + 0.2, z], () => {
    m.box([0.72, 0.38, 0.5], FUR, { at: [0.02, 0.16, -0.03], bevel: 0.12 });

    for (const at of [-0.28, -0.08]) {
      m.box([0.12, 0.1, 0.16], FUR, { at: [at, 0.3, 0.38], bevel: 0.03 });
    }
  });
  mover(looks(turn), [x - 0.1, y + 0.72, z + 0.12], () => {
    m.box([0.42, 0.34, 0.34], FUR, { bevel: 0.08 });

    for (const side of [-1, 1]) {
      m.lathe(
        [
          [0.09, 0],
          [0, 0.17],
        ],
        4,
        FUR,
        { at: [side * 0.13, 0.15, 0], isFlat: true, isOpen: true }
      );
      m.box([0.085, 0.1, 0.02], 0xf0_e4_6a, {
        at: [side * 0.1, 0.03, 0.166],
        shine: 0.4,
      });
      m.box([0.022, 0.09, 0.02], WORKS.ink, { at: [side * 0.1, 0.03, 0.17] });
    }

    m.box([0.06, 0.04, 0.03], 0xb8_9a_a0, { at: [0, -0.05, 0.17] });
  });
  mover(sways(turn), [x + 0.34, y + 0.4, z - 0.16], () => {
    m.bar([0, 0, 0], [0.12, 0.42, 0], 0.05, FUR, { sides: 6 });
    m.bar([0.12, 0.42, 0], [0.06, 0.74, 0], 0.045, FUR, {
      end: 0.03,
      sides: 6,
    });
  });
};

const buildDuck = ({ blot, m, mover }: BoxKit, at: Vec3) => {
  const yellow = 0xff_d0_36;

  blot([at[0], at[2]], [0.95, 0.75], 0.6, at[1]);
  mover(bobs(0.5), at, () => {
    m.ball(1, yellow, {
      at: [0, 0.3, 0],
      rings: 9,
      scale: [0.36, 0.3, 0.44],
      sides: 16,
    });
    m.lathe(
      [
        [0.16, 0],
        [0, 0.3],
      ],
      8,
      yellow,
      {
        at: [0, 0.4, -0.3],
        isOpen: true,
        scale: [1, 1, 0.6],
        turn: [-0.9, 0, 0],
      }
    );
    m.ball(0.26, yellow, { at: [0, 0.72, 0.2], rings: 8, sides: 14 });
    m.ball(1, 0xf0_90_24, {
      at: [0, 0.68, 0.46],
      rings: 5,
      scale: [0.13, 0.045, 0.12],
      sides: 10,
    });

    for (const side of [-1, 1]) {
      m.ball(0.04, WORKS.ink, {
        at: [side * 0.13, 0.78, 0.41],
        rings: 4,
        sides: 6,
      });
      m.ball(1, shade(yellow, 0.93), {
        at: [side * 0.33, 0.36, -0.04],
        rings: 6,
        scale: [0.08, 0.16, 0.24],
        sides: 9,
      });
    }
  });
};

const buildMouse = ({ blot, m, mover }: BoxKit, at: Vec3) => {
  const grey = 0xa8_ac_b8;
  const [x, y, z] = at;

  blot([x, z], [1, 0.6], 0.5, y);
  m.lathe(
    [
      [0.34, 0],
      [0.34, 0.24],
    ],
    3,
    0xf8_cc_4c,
    {
      at: [x + 0.46, y, z + 0.02],
      isFlat: true,
      turn: [0, 0.6, 0],
    }
  );
  mover(breathes(0.7), at, () => {
    m.ball(1, grey, {
      at: [0, 0.2, 0],
      rings: 8,
      scale: [0.2, 0.2, 0.29],
      sides: 12,
    });
    m.bar([0, 0.1, -0.26], [0.1, 0.05, -0.5], 0.022, 0xc8_b0_a8, { sides: 5 });
    m.bar([0.1, 0.05, -0.5], [0.02, 0.05, -0.74], 0.018, 0xc8_b0_a8, {
      sides: 5,
    });
  });
  mover(looks(0.7), [x + 0.14, y + 0.32, z + 0.16], () => {
    m.ball(1, grey, {
      at: [0, 0, 0.06],
      rings: 7,
      scale: [0.15, 0.14, 0.19],
      sides: 10,
    });
    m.ball(0.032, WORKS.ink, { at: [0, 0, 0.25], rings: 4, sides: 6 });

    for (const side of [-1, 1]) {
      m.cyl(0.11, 0.03, shade(grey, 0.92), {
        at: [side * 0.13, 0.14, 0],
        sides: 10,
        top: 0xe0_c4_b8,
        turn: [PI / 2, 0, 0],
      });
      m.ball(0.026, WORKS.ink, {
        at: [side * 0.075, 0.05, 0.19],
        rings: 3,
        sides: 5,
      });
    }
  });
};

/** Who has its place in the works, by who a person wants there. */
export const buildPet = {
  cat: buildCat,
  duck: buildDuck,
  mouse: buildMouse,
} satisfies Record<Exclude<PetId, "none">, (kit: BoxKit, at: Vec3) => void>;
