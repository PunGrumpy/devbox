import type { Vec3 } from "@/world/engine/types";
import { ROOM, TABLE } from "@/world/hq/floor";
import type { Floor } from "@/world/hq/floor";
import { shifted } from "@/world/hq/kit";
import type { HouseKit } from "@/world/hq/kit";
import { looks, reads } from "@/world/hq/motions";
import { HOUSE } from "@/world/hq/palette";
import { WORDS } from "@/world/hq/words";
import { both, shade } from "@/world/town/ink";
import type { Piece } from "@/world/town/kit";

const { PI } = Math;
const COOL = 0xc8_f6_f0;
const FEATHER = 0x8c_6a_4c;

const frame = (kit: HouseKit, w: number) => {
  const { blot, m, pane } = kit;
  const { d, high } = ROOM;
  const [x, z] = [w / 2, d / 2];
  const bays = Math.round(w / 1.1);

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

    m.box([w + 0.12, 0.13, 0.13], HOUSE.frame, {
      at: [0, high, side * z],
      bevel: 0.03,
    });
    m.box([0.13, 0.13, d + 0.12], HOUSE.frame, {
      at: [side * x, high, 0],
      bevel: 0.03,
    });
  }

  for (let bay = 0; bay < bays; bay += 1) {
    const wide = w / bays;
    const at = -x + (bay + 0.5) * wide;

    pane([wide - 0.06, high - 0.2], [at, high / 2 + 0.04, z]);
    pane([wide - 0.06, high - 0.2], [at, high / 2 + 0.04, -z]);

    if (bay > 0) {
      m.box([0.05, high, 0.07], HOUSE.frame, {
        at: [at - wide / 2, high / 2, -z],
      });
      m.box([0.035, high, 0.05], HOUSE.frame, {
        at: [at - wide / 2, high / 2, z],
      });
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

const table = ({ blot, halo, lamp, m }: HouseKit, w: number) => {
  const [x, wide, high] = [0.15, w - 1.2, TABLE.high];

  blot([x, 0], [wide * 1.1, 1.5], 0.45, 0.12);

  for (const side of [-1, 1]) {
    m.box([0.34, high - 0.2, 0.62], HOUSE.frame, {
      at: [x + side * (wide / 2 - 0.4), (high - 0.1) / 2 + 0.08, 0],
      bevel: 0.03,
    });
  }

  m.box([wide, 0.12, 1.12], HOUSE.steel, {
    at: [x, high - 0.08, 0],
    bevel: 0.03,
  });
  m.box([wide - 0.1, 0.05, 1.02], both(0xf2_ff_fc, 0xd8_ff_f8), {
    at: [x, high - 0.025, 0],
    shine: 0.95,
  });
  m.box([wide + 0.01, 0.03, 1.13], HOUSE.aqua, {
    at: [x, high - 0.09, 0],
    glow: 1,
  });

  for (const side of [-1, 1]) {
    const at = x + side * (wide / 2 - 0.3);

    m.bar([at, ROOM.high, -ROOM.d / 2], [at, ROOM.high, 0], 0.024, HOUSE.frame);
    m.bar([at, ROOM.high, 0], [at, 1.98, 0], 0.01, HOUSE.coal, { sides: 3 });
  }

  m.box([wide - 0.3, 0.05, 0.08], HOUSE.frame, {
    at: [x, 1.98, 0],
    bevel: 0.015,
  });
  m.box([wide - 0.4, 0.02, 0.05], 0xf0_ff_fa, { at: [x, 1.95, 0], shine: 1 });

  for (let at = x + wide / 2 - 0.5; at > x - wide / 2 + 1; at -= 0.85) {
    m.cyl(0.17, 0.07, HOUSE.oak, { at: [at, 0.6, 0.94], sides: 12 });
    m.bar([at, 0.12, 0.94], [at, 0.58, 0.94], 0.026, HOUSE.steel);
    m.cyl(0.15, 0.03, HOUSE.steel, { at: [at, 0.13, 0.94], sides: 12 });
  }

  halo([x, high + 0.1, 0.1], wide * 1.45, COOL, 0.42);

  for (let at = -wide / 2 + 0.3; at < wide / 2; at += 1.25) {
    lamp([x + at, 0], 2.1, COOL, 0.85);
  }
};

const owl = (
  { blot, m, mover }: HouseKit,
  [x, z]: readonly [number, number]
) => {
  blot([x, z], [0.8, 0.7], 0.5, 0.12);
  m.cyl(0.2, 0.08, HOUSE.oak, { at: [x, 0.62, z], sides: 12 });
  m.bar([x, 0.12, z], [x, 0.6, z], 0.03, HOUSE.steel);
  m.ball(1, FEATHER, {
    at: [x, 0.94, z],
    rings: 7,
    scale: [0.27, 0.32, 0.24],
    sides: 12,
  });
  m.ball(1, HOUSE.cream, {
    at: [x, 0.9, z + 0.09],
    rings: 6,
    scale: [0.2, 0.25, 0.18],
    sides: 10,
  });

  for (const side of [-1, 1]) {
    m.bar(
      [x + side * 0.24, 1.02, z],
      [x + side * 0.26, 0.9, z + 0.34],
      0.07,
      shade(FEATHER, 0.86)
    );
  }

  mover(looks(0.25), [x, 1.3, z + 0.03], () => {
    m.ball(1, FEATHER, {
      rings: 8,
      scale: [0.32, 0.27, 0.27],
      sides: 14,
    });

    for (const side of [-1, 1]) {
      m.cyl(0.07, 0.18, shade(FEATHER, 0.8), {
        at: [side * 0.2, 0.26, 0],
        end: 0.01,
        sides: 5,
        turn: [0, 0, side * -0.4],
      });
      m.cyl(0.125, 0.04, HOUSE.brass, {
        at: [side * 0.125, 0.03, 0.235],
        sides: 16,
        turn: [PI / 2, 0, 0],
      });
      m.cyl(0.105, 0.05, HOUSE.white, {
        at: [side * 0.125, 0.03, 0.235],
        sides: 16,
        turn: [PI / 2, 0, 0],
      });
      m.ball(0.048, HOUSE.coal, {
        at: [side * 0.115, 0.01, 0.262],
        rings: 4,
        sides: 8,
      });
    }

    m.cyl(0.05, 0.11, HOUSE.marigold, {
      at: [0, -0.07, 0.27],
      end: 0.005,
      sides: 5,
      turn: [PI * 0.82, 0, 0],
    });
  });
};

const lens = ({ m, mover }: HouseKit, [x, y, z]: Vec3) => {
  m.cyl(0.13, 0.05, HOUSE.frame, { at: [x, y + 0.025, z], sides: 12 });
  m.bar([x, y, z], [x, y + 0.5, z], 0.024, HOUSE.brass);
  mover(reads, [x, y + 0.5, z], () => {
    const sides = 16;

    m.bar([0, 0, 0], [0.05, 0.06, 0.3], 0.022, HOUSE.brass);

    for (let side = 0; side < sides; side += 1) {
      const [one, other] = [
        (side / sides) * PI * 2,
        ((side + 1) / sides) * PI * 2,
      ];

      m.bar(
        [0.05 + Math.cos(one) * 0.24, 0.06, 0.52 + Math.sin(one) * 0.24],
        [0.05 + Math.cos(other) * 0.24, 0.06, 0.52 + Math.sin(other) * 0.24],
        0.03,
        HOUSE.brass,
        { sides: 5 }
      );
    }
  });
};

const label = ({ m, written }: HouseKit) => {
  const { d, high } = ROOM;
  const at = [-0.5, high + 0.33, -d / 2 + 0.06] as const;

  m.box([2.7, 0.5, 0.1], HOUSE.frame, { at, bevel: 0.03 });
  m.box([2.62, 0.42, 0.11], both(0x2c_6c_70, 0x12_3c_44), { at, glow: 0.4 });
  written(WORDS.review, {
    at: [at[0], at[1], at[2] + 0.066],
    glow: 1,
    high: 0.42,
    ink: both(0xe8_ff_fa, 0x9c_ff_f2),
    isOneLine: true,
    most: 2.45,
  });
};

/** The glass room with the long lit table where a pull request waits to be looked over. */
export const reviewPiece = ({ site: { room } }: Floor) => {
  const { d, z } = ROOM;
  const { w, x } = room;
  const left = 0.15 - (w - 1.2) / 2;

  return {
    d,
    w,
    x,
    z,
    build: (kit) => {
      shifted(kit, [x + w / 2, 0, z + d / 2], (own) => {
        frame(own, w);
        table(own, w);
        lens(own, [left + 0.2, TABLE.high, -0.42]);
        owl(own, [left + 0.42, -0.92]);
        label(own);
      });
    },
    key: "scale",
  } satisfies Piece<HouseKit>;
};
