import type { Vec3 } from "@/world/engine/types";
import { DEEP, PAD, STEPS } from "@/world/hq/floor";
import type { Floor } from "@/world/hq/floor";
import { shifted } from "@/world/hq/kit";
import type { HouseKit } from "@/world/hq/kit";
import { blows } from "@/world/hq/motions";
import { HOUSE } from "@/world/hq/palette";
import { WORDS } from "@/world/hq/words";
import { both, shade } from "@/world/town/ink";
import type { Piece } from "@/world/town/kit";

const { PI } = Math;
const SIDES = 40;

const band = (
  { m }: HouseKit,
  [from, to]: readonly [number, number],
  ink: number,
  [start, end]: readonly [number, number] = [0, PI * 2],
  glow = 0
) => {
  const steps = Math.max(1, Math.round(((end - start) / (PI * 2)) * SIDES));

  for (let step = 0; step < steps; step += 1) {
    const [one, other] = [
      start + ((end - start) * step) / steps,
      start + ((end - start) * (step + 1)) / steps,
    ];

    m.face(
      [
        [Math.sin(one) * to, 0, Math.cos(one) * to],
        [Math.sin(other) * to, 0, Math.cos(other) * to],
        [Math.sin(other) * from, 0, Math.cos(other) * from],
        [Math.sin(one) * from, 0, Math.cos(one) * from],
      ],
      ink,
      { glow }
    );
  }
};

const deck = (kit: HouseKit) => {
  const { m } = kit;
  const { r } = PAD;

  m.lathe(
    [
      [r - 0.5, -0.62],
      [r - 0.08, -0.34],
      [r, -0.3],
      [r, -0.04],
      [r - 0.04, 0],
    ],
    SIDES,
    HOUSE.stone,
    { isFlat: true, paint: (up) => (up > 0.55 ? HOUSE.frame : HOUSE.stone) }
  );
  m.lathe(
    [
      [r + 0.015, -0.24],
      [r + 0.015, -0.12],
    ],
    SIDES,
    HOUSE.marigold,
    { glow: 0.7, isFlat: true, isOpen: true }
  );
  m.group({ at: [0, 0.006, 0] }, () => {
    band(kit, [0, r - 0.05], both(0x46_60_68, 0x2c_44_50));
  });
  m.group({ at: [0, 0.012, 0] }, () => {
    band(kit, [r - 0.32, r - 0.14], HOUSE.marigold, [0, PI * 2], 0.4);
    band(kit, [1.62, 1.74], HOUSE.cream, [0, PI * 2], 0.3);
  });
  m.group({ at: [0, 0.018, 0], turn: [0, -1.02, 0] }, () => {
    for (const side of [-1, 1]) {
      m.box([0.26, 0.01, 1.7], HOUSE.cream, {
        at: [side * 0.5, 0, 0],
        glow: 0.3,
      });
    }

    m.box([0.8, 0.01, 0.26], HOUSE.cream, { glow: 0.3 });
  });
};

const lights = ({ halo, lamp, m }: HouseKit) => {
  for (let index = 0; index < 14; index += 1) {
    const turn = ((index + 0.5) / 14) * PI * 2;

    if (Math.abs(turn - PI) > 0.4) {
      const at = [
        Math.sin(turn) * (PAD.r - 0.23),
        0.07,
        Math.cos(turn) * (PAD.r - 0.23),
      ] satisfies Vec3;

      m.cyl(0.085, 0.07, HOUSE.steel, { at: [at[0], 0.035, at[2]], sides: 8 });
      m.ball(0.07, index % 2 === 0 ? HOUSE.aqua : HOUSE.lit, {
        at,
        rings: 4,
        shine: 0.95,
        sides: 8,
      });
      halo(
        [at[0], 0.12, at[2]],
        0.95,
        index % 2 === 0 ? 0x8c_ff_f4 : 0xff_dc_8c,
        0.6
      );
    }
  }

  lamp([0, 0], 3.3, 0xff_e4_b4, 0.78);
};

const ninth = ({ letters }: HouseKit) => {
  letters(WORDS.floor, [-0.35, 0.02, 2.07], 0.62, HOUSE.cream);
};

const struts = ({ m }: HouseKit) => {
  const to = -PAD.front;

  for (const x of [-1.5, 0, 1.5]) {
    m.bar(
      [x * 0.86, -0.5, 0.9],
      [x, DEEP + 0.35 - PAD.y, to],
      0.07,
      HOUSE.steel,
      { sides: 6 }
    );
    m.bar([x * 0.9, -0.5, -0.8], [x, -0.75, to], 0.05, HOUSE.steel, {
      sides: 5,
    });
  }
};

const stairs = ({ m }: HouseKit) => {
  const middle = PAD.side - STEPS.pad;
  const start = -PAD.front;
  const until = -PAD.r + 0.25;

  for (let step = 0; step < 3; step += 1) {
    const part = step / 2;

    m.box([STEPS.wide, 0.1, (until - start) / 2.4], HOUSE.steel, {
      at: [
        middle,
        -PAD.y + 0.08 + part * (PAD.y - 0.08) - 0.05,
        start + 0.05 + part * (until - start),
      ],
      bevel: 0.015,
      front: HOUSE.marigold,
    });
  }

  for (const side of [-1, 1]) {
    const x = middle + side * (STEPS.wide / 2 + 0.05);

    m.bar(
      [x, -PAD.y, start - 0.05],
      [x, -PAD.y + 0.75, start - 0.05],
      0.03,
      HOUSE.marigold
    );
    m.bar(
      [x, -PAD.y + 0.75, start - 0.05],
      [x, 0.72, until + 0.1],
      0.03,
      HOUSE.marigold
    );
    m.bar([x, 0.72, until + 0.1], [x, 0, until + 0.1], 0.03, HOUSE.marigold);
  }
};

const beside = ({ blot, m, mover }: HouseKit) => {
  const [x, z] = [2.15, -1.05];

  blot([x, z], [0.5, 0.5], 0.5);
  m.cyl(0.13, 0.07, HOUSE.frame, { at: [x, 0.035, z], sides: 10 });
  m.bar([x, 0, z], [x, 2.35, z], 0.035, HOUSE.steel, { sides: 6 });
  m.ball(0.06, HOUSE.brass, { at: [x, 2.38, z], rings: 4, sides: 7 });
  mover(blows, [x, 2.2, z], () => {
    const long = 1.05;

    for (let part = 0; part < 5; part += 1) {
      const [near, far] = [part / 5, (part + 1) / 5];
      const ink = part % 2 === 0 ? HOUSE.marigold : HOUSE.cream;

      m.group({ at: [0.06, 0, 0], turn: [0, 0, -PI / 2] }, () => {
        m.lathe(
          [
            [0.2 - near * 0.09, near * long],
            [0.2 - far * 0.09, far * long],
          ],
          10,
          ink,
          { glow: 0.3, isOpen: true }
        );
        m.lathe(
          [
            [0.19 - far * 0.09, far * long],
            [0.19 - near * 0.09, near * long],
          ],
          10,
          shade(ink, 0.7),
          { isOpen: true }
        );
      });
    }
  });

  m.box([0.5, 0.44, 0.34], HOUSE.marigold, {
    at: [-2.1, 0.22, -1.15],
    bevel: 0.03,
    turn: [0, 0.6, 0],
  });
  m.box([0.52, 0.06, 0.36], HOUSE.frame, {
    at: [-2.1, 0.46, -1.15],
    bevel: 0.02,
    turn: [0, 0.6, 0],
  });
};

/** The landing pad on its own deck, out over the edge of the tower. */
export const padPiece = ({ site: { pad } }: Floor) =>
  ({
    build: (kit) => {
      shifted(kit, [pad.x, PAD.y, pad.z], (own) => {
        deck(own);
        lights(own);
        ninth(own);
        struts(own);
        stairs(own);
        beside(own);
      });
    },
    d: PAD.r * 2,
    key: "bay",
    w: PAD.r * 2,
    x: pad.x - PAD.r,
    z: pad.z - PAD.r,
  }) satisfies Piece<HouseKit>;

/** Where the tag of merged work `index` hangs, on the rail by the steps to the pad. */
export const slipAt = ({ bay: { x, z } }: Floor, index: number) =>
  [
    x + 1.02 + (index % 5) * 0.3,
    PAD.y + 0.62 - Math.floor(index / 5) * 0.3,
    z - PAD.front + 0.16,
  ] satisfies Vec3;
