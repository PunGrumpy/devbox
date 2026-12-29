import { ROOM } from "@/world/hq/floor";
import { shifted } from "@/world/hq/kit";
import type { HouseKit } from "@/world/hq/kit";
import { HOUSE } from "@/world/hq/palette";
import { WORDS } from "@/world/hq/words";
import { both, shade } from "@/world/town/ink";
import type { Piece } from "@/world/town/kit";

const { PI } = Math;
const COOL = 0xc8_f6_f0;

const frame = (kit: HouseKit) => {
  const { blot, m, pane } = kit;
  const { d, high, w } = ROOM;
  const [x, z] = [w / 2, d / 2];

  blot([0, 0], [w * 1.15, d * 1.2], 0.5);
  m.box([w + 0.16, 0.12, d + 0.16], HOUSE.frame, {
    at: [0, 0.05, 0],
    bevel: 0.03,
    top: both(0xe8_dc_c6, 0x86_a4_a4),
  });
  m.box([w + 0.2, 0.05, 0.05], HOUSE.aqua, {
    at: [0, 0.06, z + 0.09],
    glow: 1,
  });
  m.box([0.05, 0.05, d + 0.2], HOUSE.aqua, {
    at: [-x - 0.09, 0.06, 0],
    glow: 1,
  });

  for (const side of [-1, 1]) {
    for (const deep of [-1, 1]) {
      m.box([0.12, high, 0.12], HOUSE.frame, {
        at: [side * x, high / 2, deep * z],
        bevel: 0.025,
      });
    }

    m.box([w + 0.12, 0.16, 0.16], HOUSE.frame, {
      at: [0, high, side * z],
      bevel: 0.03,
    });
    m.box([0.16, 0.16, d + 0.12], HOUSE.frame, {
      at: [side * x, high, 0],
      bevel: 0.03,
    });
  }

  for (let bay = 0; bay < 4; bay += 1) {
    const wide = w / 4;
    const at = -x + (bay + 0.5) * wide;

    pane([wide - 0.06, high - 0.2], [at, high / 2 + 0.04, z]);
    pane([wide - 0.06, high - 0.2], [at, high / 2 + 0.04, -z]);

    if (bay > 0) {
      for (const side of [-1, 1]) {
        m.box([0.05, high, 0.07], HOUSE.frame, {
          at: [at - wide / 2, high / 2, side * z],
        });
      }
    }
  }

  for (const [from, to] of [
    [-z, -0.62],
    [0.72, z],
  ] as const) {
    pane(
      [to - from - 0.08, high - 0.2],
      [-x, high / 2 + 0.04, (from + to) / 2],
      [0, -PI / 2, 0]
    );
    m.box([0.07, high, 0.05], HOUSE.brass, {
      at: [-x, high / 2, from === -z ? to : from],
    });
  }

  m.box([0.1, high - 0.1, d], shade(HOUSE.oak, 0.92), {
    at: [x + 0.02, high / 2, 0],
  });

  for (let slat = 0; slat < 15; slat += 1) {
    m.box([0.05, high - 0.14, 0.11], HOUSE.oakPale, {
      at: [x - 0.05, high / 2, -z + 0.22 + slat * 0.205],
      bevel: 0.012,
    });
  }

  m.group({ at: [x - 0.1, 1.22, 0.1], turn: [0, -PI / 2, 0] }, () => {
    m.box([1.7, 0.96, 0.05], HOUSE.frame, { bevel: 0.02 });
    m.sign(1.6, 0.86, kit.atlas.picture("board"), {
      at: [0, 0, 0.03],
      glow: 0.55,
    });
  });
};

const table = ({ blot, halo, lamp, m }: HouseKit) => {
  const [x, wide, high] = [0.15, 3.1, 0.86];

  blot([x, 0], [wide * 1.1, 1.5], 0.45, 0.12);

  for (const side of [-1, 1]) {
    m.box([0.34, high - 0.2, 0.62], HOUSE.frame, {
      at: [x + side * (wide / 2 - 0.4), (high - 0.1) / 2 + 0.08, 0],
      bevel: 0.03,
    });
  }

  m.box([wide, 0.12, 1.06], HOUSE.steel, {
    at: [x, high - 0.08, 0],
    bevel: 0.03,
  });
  m.box([wide - 0.1, 0.05, 0.96], both(0xf2_ff_fc, 0xd8_ff_f8), {
    at: [x, high - 0.025, 0],
    shine: 0.95,
  });
  m.box([wide + 0.01, 0.03, 1.07], HOUSE.aqua, {
    at: [x, high - 0.09, 0],
    glow: 1,
  });

  for (const side of [-1, 1]) {
    m.bar(
      [x + side * 1.2, ROOM.high, -ROOM.d / 2],
      [x + side * 1.2, ROOM.high, ROOM.d / 2],
      0.028,
      HOUSE.frame
    );
    m.bar(
      [x + side * 1.2, ROOM.high, 0],
      [x + side * 1.2, 1.78, 0],
      0.01,
      HOUSE.coal,
      { sides: 3 }
    );
  }

  m.box([2.9, 0.07, 0.12], HOUSE.frame, { at: [x, 1.76, 0], bevel: 0.015 });
  m.box([2.8, 0.02, 0.08], 0xf0_ff_fa, { at: [x, 1.72, 0], shine: 1 });

  for (let index = 0; index < 4; index += 1) {
    const at = x - 1.1 + index * 0.74;

    for (const side of [-1, 1]) {
      if (side === -1 || index % 2 === 1) {
        m.cyl(0.17, 0.07, HOUSE.oak, { at: [at, 0.6, side * 0.92], sides: 12 });
        m.bar(
          [at, 0.12, side * 0.92],
          [at, 0.58, side * 0.92],
          0.026,
          HOUSE.steel
        );
        m.cyl(0.15, 0.03, HOUSE.steel, {
          at: [at, 0.13, side * 0.92],
          sides: 12,
        });
      }
    }
  }

  m.group({ at: [x - 1.32, high, 0.05] }, () => {
    m.cyl(0.13, 0.04, HOUSE.frame, { at: [0, 0.02, -0.3], sides: 12 });
    m.bar([0, 0.02, -0.3], [0.02, 0.62, -0.3], 0.02, HOUSE.brass);
    m.bar([0.02, 0.62, -0.3], [0.06, 0.46, 0.1], 0.02, HOUSE.brass);

    for (let side = 0; side < 14; side += 1) {
      const [one, other] = [(side / 14) * PI * 2, ((side + 1) / 14) * PI * 2];

      m.bar(
        [0.06 + Math.cos(one) * 0.2, 0.46, 0.28 + Math.sin(one) * 0.2],
        [0.06 + Math.cos(other) * 0.2, 0.46, 0.28 + Math.sin(other) * 0.2],
        0.022,
        HOUSE.brass,
        { sides: 5 }
      );
    }
  });
  halo([x, high + 0.1, 0.1], 4.6, COOL, 0.42);
  halo([x, 1.7, 0.1], 3, COOL, 0.3);

  for (const at of [-1.3, 0, 1.3]) {
    lamp([x + at, 0], 2.1, COOL, 0.85);
  }
};

/** The glass room with the long lit table where a pull request waits to be looked over. */
export const reviewPiece = () => {
  const { d, high, w, x, z } = ROOM;

  return {
    d,
    w,
    x,
    z,
    build: (kit) => {
      shifted(kit, [x + w / 2, 0, z + d / 2], (own) => {
        const { m } = own;

        frame(own);
        table(own);
        m.box([2.5, 0.5, 0.1], HOUSE.frame, {
          at: [-0.7, high + 0.36, d / 2 - 0.02],
          bevel: 0.03,
        });
        m.box([2.42, 0.42, 0.11], both(0x2c_6c_70, 0x12_3c_44), {
          at: [-0.7, high + 0.36, d / 2 - 0.02],
          glow: 0.4,
        });
        own.written(WORDS.review, {
          at: [-0.7, high + 0.36, d / 2 + 0.045],
          glow: 1,
          high: 0.42,
          ink: both(0xe8_ff_fa, 0x9c_ff_f2),
          isOneLine: true,
          most: 2.25,
        });
      });
    },
    key: "review",
  } satisfies Piece<HouseKit>;
};
