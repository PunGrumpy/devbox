import type { Vec2, Vec3 } from "@/world/engine/types";
import {
  CIRCLE,
  GARDEN,
  GARDEN_RESTS,
  HAMMOCK,
  MAT,
  POOL,
} from "@/world/hq/floor";
import type { Floor, Site } from "@/world/hq/floor";
import { shifted } from "@/world/hq/kit";
import type { HouseKit } from "@/world/hq/kit";
import { floats } from "@/world/hq/motions";
import { HOUSE } from "@/world/hq/palette";
import { WORDS } from "@/world/hq/words";
import { both, mix, shade } from "@/world/town/ink";
import { chance } from "@/world/town/kit";
import type { Piece } from "@/world/town/kit";
import { hangAt } from "@/world/town/mesher";

const { PI } = Math;
const WARM = 0xff_c8_78;
const WATER = both(0x5c_dc_e0, 0x3c_c8_d4);

const palm = ({ blot, leaf, m }: HouseKit, [x, z]: Vec2, high: number) => {
  const top = [x + high * 0.14, high, z + 0.05] as const;

  blot([x, z], [1.6, 1.6], 0.5);
  m.lathe(
    [
      [0.34, 0],
      [0.46, 0.1],
      [0.5, 0.42],
      [0.46, 0.5],
    ],
    12,
    HOUSE.cream,
    { at: [x, 0, z], isFlat: true }
  );
  m.cyl(0.44, 0.02, HOUSE.coffee, { at: [x, 0.5, z], sides: 12 });

  for (let ring = 0; ring < 9; ring += 1) {
    const at = (part: number) =>
      [
        x + high * 0.14 * part ** 1.8,
        0.4 + (high - 0.4) * part,
        z + 0.05 * part,
      ] satisfies Vec3;

    m.bar(at(ring / 9), at((ring + 1) / 9), 0.125 - ring * 0.006, 0xb0_84_54, {
      end: 0.1 - ring * 0.006,
      sides: 8,
    });
  }

  for (let index = 0; index < 10; index += 1) {
    const angle = (index / 10) * PI * 2 + chance(index) * 0.3;
    const out = 0.85 + chance(index * 3) * 0.2;
    const [across, down] = [Math.sin(angle) * out, Math.cos(angle) * out];

    const middle = [
      top[0] + across * 0.75,
      top[1] + 0.28,
      top[2] + down * 0.75,
    ] as const;

    const ink = index % 2 === 0 ? HOUSE.leaf : HOUSE.leafDark;

    leaf(top, middle, 0.17, ink);
    leaf(
      middle,
      [top[0] + across * 1.55, top[1] - 0.28, top[2] + down * 1.55],
      0.15,
      shade(ink, 1.1)
    );
  }

  for (const [dx, dz] of [
    [0.13, 0.1],
    [-0.08, 0.14],
    [0.02, -0.12],
  ] as const) {
    m.ball(0.12, 0x9c_b8_4a, {
      at: [top[0] + dx, top[1] - 0.12, top[2] + dz],
      rings: 5,
      sides: 8,
    });
  }
};

const pool = (kit: HouseKit) => {
  const { blot, halo, lamp, m, mover } = kit;
  const { r, x, z } = POOL;

  blot([x, z], [r * 2.6, r * 2.6], 0.55);

  for (const [index, [high, size, ink]] of [
    [0.1, 0.13, HOUSE.aqua],
    [0.28, 0.12, HOUSE.cream],
    [0.44, 0.11, HOUSE.aqua],
  ].entries()) {
    const steps = 30;

    for (let step = 0; step < steps; step += 1) {
      const [one, other] = [
        (step / steps) * PI * 2,
        ((step + 1) / steps) * PI * 2,
      ];

      const out = r - index * 0.015;

      m.bar(
        [x + Math.sin(one) * out, high ?? 0, z + Math.cos(one) * out],
        [x + Math.sin(other) * out, high ?? 0, z + Math.cos(other) * out],
        size ?? 0.1,
        ink ?? HOUSE.aqua,
        { glow: 0.12, sides: 7 }
      );
    }
  }

  m.cyl(r - 0.05, 0.02, WATER, { at: [x, 0.36, z], glow: 0.55, sides: 30 });

  for (let index = 0; index < 7; index += 1) {
    const turn = chance(index * 3) * PI * 2;
    const out = 0.35 + chance(index * 5) * 0.8;

    m.box([0.34, 0.006, 0.035], HOUSE.white, {
      at: [x + Math.sin(turn) * out, 0.375, z + Math.cos(turn) * out],
      glow: 0.7,
      turn: [0, 0.4, 0],
    });
  }

  mover(floats(2.5, 1), [x - 0.35, 0.38, z - 0.62], () => {
    m.ball(1, HOUSE.yellow, {
      at: [0, 0.16, 0],
      rings: 7,
      scale: [0.26, 0.2, 0.34],
      sides: 14,
    });
    m.ball(0.19, HOUSE.yellow, { at: [0, 0.46, 0.16], rings: 8, sides: 14 });
    m.bar([0, 0.26, -0.24], [0, 0.4, -0.38], 0.09, HOUSE.yellow, { end: 0.02 });
    m.ball(1, 0xf0_86_1c, {
      at: [0, 0.43, 0.35],
      rings: 4,
      scale: [0.09, 0.04, 0.08],
      sides: 9,
    });

    for (const side of [-1, 1]) {
      m.ball(0.032, HOUSE.coal, {
        at: [side * 0.09, 0.52, 0.31],
        rings: 4,
        sides: 6,
      });
      m.ball(1, shade(HOUSE.yellow, 0.92), {
        at: [side * 0.24, 0.2, -0.04],
        rings: 4,
        scale: [0.05, 0.1, 0.18],
        sides: 8,
      });
    }
  });
  halo([x, 0.5, z], 3.6, 0x74_f0_f0, 0.32);
  lamp([x, z], 2.2, 0x84_e8_e8, 0.62);
};

const lounger = (
  { blot, m }: HouseKit,
  { x, yaw, z }: { x: number; yaw: number; z: number },
  ink: number
) => {
  blot([x, z], [1, 1.9], 0.45);
  m.group({ at: [x, 0, z], turn: [0, yaw, 0] }, () => {
    m.box([0.72, 0.07, 1.15], HOUSE.oakPale, {
      at: [0, 0.24, 0.16],
      bevel: 0.02,
    });
    m.group({ at: [0, 0.27, -0.42], turn: [0.62, 0, 0] }, () => {
      m.box([0.72, 0.07, 0.66], HOUSE.oakPale, {
        at: [0, 0, -0.3],
        bevel: 0.02,
      });
      m.box([0.62, 0.07, 0.62], ink, { at: [0, 0.06, -0.28], bevel: 0.03 });
      m.box([0.4, 0.1, 0.18], HOUSE.cream, {
        at: [0, 0.12, -0.46],
        bevel: 0.04,
      });
    });
    m.box([0.62, 0.07, 1.1], ink, { at: [0, 0.3, 0.16], bevel: 0.03 });

    for (let stripe = 0; stripe < 4; stripe += 1) {
      m.box([0.63, 0.005, 0.1], HOUSE.cream, {
        at: [0, 0.338, -0.22 + stripe * 0.28],
      });
    }

    for (const side of [-1, 1]) {
      m.box([0.06, 0.24, 0.06], HOUSE.oak, { at: [side * 0.3, 0.12, 0.62] });
      m.box([0.06, 0.24, 0.06], HOUSE.oak, { at: [side * 0.3, 0.12, -0.36] });
    }
  });
};

const parasol = ({ blot, halo, lamp, m }: HouseKit, [x, z]: Vec2) => {
  const [high, wide] = [2.15, 1.35];
  const count = 12;

  blot([x, z], [2.6, 2.4], 0.4);
  m.cyl(0.3, 0.1, HOUSE.frame, { at: [x, 0.05, z], sides: 14 });
  m.bar([x, 0, z], [x, high + 0.4, z], 0.045, HOUSE.oakPale, { sides: 7 });
  m.ball(0.075, HOUSE.brass, { at: [x, high + 0.48, z], rings: 4, sides: 8 });

  for (let side = 0; side < count; side += 1) {
    const [one, other] = [
      (side / count) * PI * 2,
      ((side + 1) / count) * PI * 2,
    ];

    const half = (one + other) / 2;
    const ink = side % 2 === 0 ? HOUSE.marigold : HOUSE.cream;

    const at = (turn: number, out: number, up: number) =>
      [
        x + Math.sin(turn) * out,
        high + up,
        z + Math.cos(turn) * out,
      ] satisfies Vec3;

    const top = [x, high + 0.42, z] satisfies Vec3;

    for (const corners of [
      [at(one, wide * 0.6, 0.24), at(other, wide * 0.6, 0.24), top],
      [
        at(one, wide, 0),
        at(other, wide, 0),
        at(other, wide * 0.6, 0.24),
        at(one, wide * 0.6, 0.24),
      ],
      [
        at(one, wide + 0.01, -0.14),
        at(half, wide + 0.01, -0.2),
        at(other, wide + 0.01, -0.14),
        at(other, wide, 0),
        at(one, wide, 0),
      ],
    ] satisfies readonly (readonly Vec3[])[]) {
      m.face(corners, ink, { glow: 0.3 });
      m.face(corners.toReversed(), shade(ink, 0.72), { glow: 0.3 });
    }

    m.bar(at(one, wide, 0), top, 0.014, HOUSE.oak, { sides: 3 });
  }

  m.cyl(0.42, 0.04, HOUSE.oakPale, { at: [x, 0.52, z], sides: 16 });
  halo([x, high - 0.2, z + 0.1], 2.2, WARM, 0.42);
  lamp([x, z], 2.2, WARM, 0.75);
};

const hammock = ({ blot, m }: HouseKit) => {
  const { half, x, z } = HAMMOCK;
  const steps = 10;

  blot([x, z], [3.4, 1.3], 0.5);

  for (const side of [-1, 1]) {
    m.bar(
      [x + side * (half + 0.28), 0, z],
      [x + side * (half + 0.16), 1.32, z],
      0.06,
      HOUSE.oak,
      { sides: 7 }
    );
    m.bar(
      [x + side * (half + 0.72), 0, z],
      [x + side * (half + 0.17), 1.18, z],
      0.045,
      HOUSE.oak,
      { sides: 6 }
    );
    m.bar(
      [x + side * (half + 0.76), 0.05, z],
      [x + side * 0.4, 0.05, z],
      0.05,
      HOUSE.oakDark,
      { sides: 5 }
    );
    m.ball(0.075, HOUSE.brass, {
      at: [x + side * (half + 0.16), 1.36, z],
      rings: 4,
      sides: 8,
    });
  }

  const line = (part: number) =>
    hangAt([x - half * 0.86, 0.92, z], [x + half * 0.86, 0.92, z], 0.5, part);

  for (let step = 0; step < steps; step += 1) {
    const [one, other] = [line(step / steps), line((step + 1) / steps)];
    const wide = (part: number) => 0.24 + 0.24 * Math.sin(part * PI);
    const [near, far] = [wide(step / steps), wide((step + 1) / steps)];

    const ink =
      [HOUSE.aqua, HOUSE.cream, HOUSE.marigold, HOUSE.cream][step % 4] ??
      HOUSE.cream;

    const strip = (from: number, to: number, up: number, down: number) =>
      [
        [one[0], one[1] + up, z + to * near],
        [other[0], other[1] + up, z + to * far],
        [other[0], other[1] + down, z + from * far],
        [one[0], one[1] + down, z + from * near],
      ] satisfies readonly Vec3[];

    for (const corners of [strip(0, 1, 0.16, 0), strip(-1, 0, 0, 0.16)]) {
      m.face(corners, ink, { glow: 0.15 });
      m.face(corners.toReversed(), shade(ink, 0.8), { glow: 0.1 });
    }
  }

  for (const side of [-1, 1]) {
    const end = line(side < 0 ? 0 : 1);

    for (const across of [-0.22, 0, 0.22]) {
      m.bar(
        [end[0], end[1] + 0.05, z + across],
        [x + side * (half + 0.17), 1.22, z],
        0.012,
        HOUSE.cream,
        { sides: 3 }
      );
    }
  }
};

const mat = (kit: HouseKit) => {
  const { blot, m } = kit;
  const { x, z } = MAT;

  blot([x, z], [2.4, 1.9], 0.25);
  m.group({ at: [x, 0, z], turn: [0, 0.14, 0] }, () => {
    m.box([2.1, 0.02, 1.6], HOUSE.teal, { at: [0, 0.012, 0] });

    for (let stripe = 0; stripe < 7; stripe += 1) {
      m.box(
        [0.1, 0.022, 1.6],
        stripe % 2 === 0 ? HOUSE.marigold : HOUSE.cream,
        {
          at: [-0.9 + stripe * 0.3, 0.0125, 0],
        }
      );
    }

    m.cyl(0.34, 0.05, HOUSE.oakPale, { at: [0, 0.16, -0.1], sides: 16 });
    m.cyl(0.24, 0.12, HOUSE.oak, { at: [0, 0.07, -0.1], sides: 12 });
    m.lathe(
      [
        [0.07, 0],
        [0.1, 0.06],
        [0.15, 0.2],
      ],
      11,
      0xb8_6c_3c,
      { at: [0.12, 0.185, -0.14] }
    );
    m.cyl(0.13, 0.02, HOUSE.leafPale, { at: [0.12, 0.375, -0.14], sides: 9 });
    m.bar([0.14, 0.34, -0.14], [0.26, 0.6, -0.2], 0.028, HOUSE.oakDark);

    for (const [px, pz, ink] of [
      [-0.16, -0.02, HOUSE.leaf],
      [-0.1, -0.24, HOUSE.marigold],
    ] as const) {
      m.cyl(0.1, 0.02, HOUSE.cream, { at: [px, 0.195, pz], sides: 11 });
      m.ball(1, ink, {
        at: [px, 0.215, pz],
        rings: 4,
        scale: [0.07, 0.035, 0.07],
        sides: 8,
      });
    }
  });
};

const planter = (
  { blot, m }: HouseKit,
  {
    long,
    turn = 0,
    x,
    z,
  }: { long: number; turn?: number; x: number; z: number },
  seed: number
) => {
  blot([x, z], turn === 0 ? [long * 1.1, 0.8] : [0.8, long * 1.1], 0.45);
  m.group({ at: [x, 0, z], turn: [0, turn, 0] }, () => {
    m.box([long, 0.42, 0.44], HOUSE.frame, { at: [0, 0.22, 0], bevel: 0.03 });
    m.box([long + 0.04, 0.06, 0.48], HOUSE.oak, {
      at: [0, 0.43, 0],
      bevel: 0.015,
    });

    for (let index = 0; index < Math.round(long * 4.4); index += 1) {
      const size = 0.13 + chance(index * 3 + seed) * 0.12;

      const ink =
        [HOUSE.leaf, HOUSE.leafDark, HOUSE.leafPale][(index + seed) % 3] ??
        HOUSE.leaf;

      const at = -long / 2 + 0.14 + (index * (long - 0.28)) / (long * 4.4 - 1);

      m.ball(size, ink, {
        at: [at, 0.46 + size * 0.6, (chance(index + seed) - 0.5) * 0.2],
        isFlat: true,
        rings: 4,
        sides: 7,
      });

      if ((index + seed) % 4 === 0) {
        m.ball(0.055, (index + seed) % 8 === 0 ? HOUSE.marigold : HOUSE.white, {
          at: [at + 0.05, 0.56 + size, 0.12],
          rings: 3,
          sides: 6,
        });
      }
    }
  });
};

const shrine = ({ blot, halo, lamp, m }: HouseKit, [x, z]: Vec2) => {
  const gold = both(0xf0_b8_44, 0xf4_c0_58);

  blot([x, z], [1.2, 1.1], 0.55);
  m.group({ at: [x, 0, z], turn: [0, -0.3, 0] }, () => {
    m.box([0.72, 0.1, 0.72], HOUSE.cream, { at: [0, 0.05, 0], bevel: 0.02 });
    m.lathe(
      [
        [0.2, 0.1],
        [0.13, 0.22],
        [0.11, 0.62],
        [0.2, 0.76],
        [0.4, 0.84],
      ],
      8,
      HOUSE.cream,
      { isFlat: true }
    );
    m.box([0.84, 0.07, 0.74], gold, { at: [0, 0.88, 0], bevel: 0.02 });
    m.box([0.46, 0.4, 0.36], HOUSE.cream, {
      at: [0, 1.1, -0.08],
      bevel: 0.015,
    });
    m.box([0.2, 0.26, 0.02], HOUSE.lit, { at: [0, 1.06, 0.11], shine: 0.8 });

    for (const side of [-1, 1]) {
      m.bar([side * 0.3, 0.92, 0.26], [side * 0.3, 1.3, 0.26], 0.024, gold);
    }

    for (const [index, [size, up]] of [
      [1, 1.32],
      [0.74, 1.46],
      [0.5, 1.6],
    ].entries()) {
      const [wide, high, deep] = [0.46 * (size ?? 1), 0.22, 0.4 * (size ?? 1)];
      const y = up ?? 0;

      for (const side of [-1, 1]) {
        const corners = [
          [side * wide, y, deep],
          [side * wide, y, -deep],
          [0, y + high, -deep],
          [0, y + high, deep],
        ] satisfies readonly Vec3[];

        m.face(
          side > 0 ? corners : corners.toReversed(),
          index % 2 === 0 ? HOUSE.teal : gold,
          { glow: 0.2 }
        );
      }

      m.face(
        [
          [-wide, y, deep],
          [wide, y, deep],
          [0, y + high, deep],
        ],
        gold,
        { glow: 0.3 }
      );
      m.bar(
        [0, y + high, deep],
        [0, y + high + 0.1, deep + 0.05],
        0.016,
        gold,
        { end: 0.004 }
      );
    }

    m.bar([0, 1.8, 0], [0, 2.12, 0], 0.03, gold, { end: 0.004 });

    for (let bead = 0; bead < 9; bead += 1) {
      const part = bead / 8;

      m.ball(0.034, bead % 3 === 0 ? HOUSE.white : HOUSE.marigold, {
        at: [-0.3 + part * 0.6, 1.24 - Math.sin(part * PI) * 0.2, 0.3],
        rings: 3,
        sides: 6,
      });
    }

    for (const [px, ink] of [
      [-0.22, 0x4c_b0_5c],
      [0.24, HOUSE.aqua],
    ] as const) {
      m.cyl(0.045, 0.13, ink, { at: [px, 0.985, 0.26], glow: 0.35, sides: 8 });
      m.bar([px, 1, 0.26], [px + 0.03, 1.15, 0.26], 0.008, HOUSE.cream, {
        sides: 3,
      });
    }
  });
  halo([x, 1.1, z + 0.3], 1.8, WARM, 0.5);
  lamp([x, z + 0.2], 1.5, WARM, 0.7);
};

const bench = ({ blot, m }: HouseKit) => {
  const [x, z, wide] = [1.55, 0.41, 1.9];

  blot([x, z], [wide * 1.1, 0.7], 0.5);

  for (let slat = 0; slat < 3; slat += 1) {
    m.box([wide, 0.05, 0.13], HOUSE.oakPale, {
      at: [x, 0.3, z - 0.12 + slat * 0.15],
      bevel: 0.012,
    });
  }

  for (const side of [-1, 1]) {
    m.box([0.08, 0.28, 0.4], HOUSE.frame, { at: [x + side * 0.74, 0.14, z] });
  }
};

const shoes = ({ m }: HouseKit) => {
  for (const [index, [x, z, turn]] of [
    [6.42, 0.37, 0.1],
    [6.78, 0.33, -0.15],
    [7.12, 0.41, 0.5],
    [6.6, 0.7, 0.05],
  ].entries()) {
    const ink =
      [HOUSE.cream, HOUSE.sky, HOUSE.marigold, HOUSE.teal][index] ??
      HOUSE.cream;

    for (const side of [-1, 1]) {
      m.group({ at: [x ?? 0, 0, z ?? 0], turn: [0, turn ?? 0, 0] }, () => {
        m.box([0.1, 0.03, 0.24], ink, {
          at: [side * 0.075, 0.018, side * 0.02],
          bevel: 0.01,
        });
        m.bar(
          [side * 0.075 - 0.045, 0.03, 0],
          [side * 0.075 + 0.045, 0.03, 0.04],
          0.012,
          shade(ink, 0.6)
        );
      });
    }
  }
};

const sayings = (kit: HouseKit) => {
  const { m, written } = kit;

  for (const [text, x, z, turn] of [
    [WORDS.shoes, 3.98, 0.45, 0.1],
    [WORDS.herbs, 0.62, 1.9, 0.5],
  ] as const) {
    m.group({ at: [x, 0, z], turn: [0, turn, 0] }, () => {
      m.bar([0, 0, -0.04], [0, 0.52, -0.04], 0.022, HOUSE.oak);
      m.box([0.78, 0.26, 0.04], HOUSE.oakPale, {
        at: [0, 0.62, 0],
        bevel: 0.015,
      });
      written(text, {
        at: [0, 0.62, 0.026],
        high: 0.24,
        ink: HOUSE.coal,
        isOneLine: true,
        most: 0.7,
      });
    });
  }
};

const lanterns = ({ halo, lamp, m }: HouseKit) => {
  const [from, to] = [
    [0.75, 2.55, 4.45],
    [8.7, 2.45, 4.6],
  ] satisfies readonly Vec3[];

  if (from === undefined || to === undefined) {
    return;
  }

  lamp([1.55, 0.95], 2.3, WARM, 0.85);
  lamp([3.6, 1.5], 1.8, WARM, 0.5);
  m.bar([8.7, 0, 4.6], [8.7, 2.5, 4.6], 0.05, HOUSE.oak, { sides: 7 });
  m.hang(from, to, { ink: HOUSE.coal, radius: 0.012, sag: 0.42, steps: 14 });

  for (let index = 1; index < 7; index += 1) {
    const at = hangAt(from, to, 0.42, index / 7);

    const ink =
      [HOUSE.marigold, HOUSE.cream, HOUSE.aqua][index % 3] ?? HOUSE.cream;

    m.lathe(
      [
        [0.06, -0.34],
        [0.16, -0.27],
        [0.2, -0.17],
        [0.16, -0.07],
        [0.06, 0],
      ],
      11,
      ink,
      { at, glow: 0.95 }
    );
    m.cyl(0.07, 0.03, HOUSE.coal, {
      at: [at[0], at[1] + 0.005, at[2]],
      sides: 8,
    });
    halo([at[0], at[1] - 0.17, at[2]], 1.15, mix(ink, WARM, 0.5), 0.5);
    lamp([at[0], at[2] - 0.2], 1.4, WARM, 0.4);
  }
};

const rail = ({ m }: HouseKit, { d, w }: Site["garden"]) => {
  const x = 0;
  const until = d - 0.1;

  for (const [from, to] of [
    [
      [x + 0.1, 0.4],
      [x + 0.1, until],
    ],
    [
      [x + 0.1, until],
      [x + w - 0.1, until],
    ],
    [
      [x + w - 0.1, until],
      [x + w - 0.1, 0.4],
    ],
  ] as const) {
    const long = Math.hypot(to[0] - from[0], to[1] - from[1]);
    const count = Math.round(long / 1.1);

    const at = (part: number, y: number) =>
      [
        from[0] + (to[0] - from[0]) * part,
        y,
        from[1] + (to[1] - from[1]) * part,
      ] satisfies Vec3;

    for (let post = 0; post <= count; post += 1) {
      m.bar(at(post / count, 0), at(post / count, 0.52), 0.026, HOUSE.frame);
    }

    m.bar(at(0, 0.54), at(1, 0.54), 0.04, HOUSE.oakPale, { sides: 6 });
    m.bar(at(0, 0.34), at(1, 0.34), 0.01, HOUSE.steel, { sides: 3 });
    m.bar(at(0, 0.18), at(1, 0.18), 0.01, HOUSE.steel, { sides: 3 });
  }
};

const RUGS = [HOUSE.teal, HOUSE.oak, HOUSE.leafDark] as const;

const circle = ({ blot, halo, lamp, m }: HouseKit, index: number) => {
  const ink = RUGS[index % RUGS.length] ?? HOUSE.teal;

  blot([0, 0.05], [2.3, 1.6], 0.35);
  m.cyl(0.78, 0.02, shade(ink, 0.8), { at: [0, 0.012, 0.1], sides: 24 });
  m.cyl(0.7, 0.022, ink, { at: [0, 0.013, 0.1], sides: 24 });
  m.cyl(0.3, 0.05, HOUSE.oakPale, { at: [0, 0.24, 0.1], sides: 14 });
  m.cyl(0.05, 0.22, HOUSE.oakDark, { at: [0, 0.11, 0.1], sides: 8 });

  if (index % 3 === 1) {
    m.box([0.3, 0.02, 0.3], HOUSE.oakDark, {
      at: [0, 0.275, 0.1],
      turn: [0, 0.5, 0],
    });

    for (let piece = 0; piece < 7; piece += 1) {
      m.cyl(0.024, 0.05, piece % 2 === 0 ? HOUSE.cream : HOUSE.coal, {
        at: [
          (chance(piece * 3 + index) - 0.5) * 0.24,
          0.31,
          0.1 + (chance(piece * 5 + index) - 0.5) * 0.24,
        ],
        sides: 6,
      });
    }

    return;
  }

  m.lathe(
    [
      [0.07, 0],
      [0.11, 0.05],
      [0.1, 0.18],
      [0.05, 0.23],
    ],
    9,
    index % 3 === 0 ? HOUSE.marigold : HOUSE.cream,
    { at: [0.02, 0.265, 0.08], glow: 0.95 }
  );

  for (const [x, z] of [
    [-0.18, 0.18],
    [0.2, 0.2],
  ] as const) {
    m.cyl(0.04, 0.08, HOUSE.cream, {
      at: [x, 0.305, z],
      sides: 7,
      top: HOUSE.coffee,
    });
  }

  halo([0.02, 0.4, 0.1], 1.5, WARM, 0.4);
  lamp([0, 0.1], 1.5, WARM, 0.55);
};

const LOUNGERS = [HOUSE.aqua, HOUSE.marigold, HOUSE.teal] as const;

const always = (own: HouseKit) => {
  pool(own);
  hammock(own);
  mat(own);

  for (const [index, { x, yaw, z }] of GARDEN_RESTS.filter(
    ({ kind }) => kind === "lounger"
  ).entries()) {
    lounger(own, { x, yaw, z }, LOUNGERS[index] ?? HOUSE.aqua);
  }

  parasol(own, [8.42, 3.95]);
  palm(own, [0.62, 4.37], 2.75);
  planter(own, { long: 2.2, x: 2.6, z: 4.67 }, 2);
  planter(own, { long: 1.6, turn: PI / 2, x: 0.42, z: 1.3 }, 5);
  shrine(own, [8.6, 0.62]);
  bench(own);
  shoes(own);
  sayings(own);
  lanterns(own);
};

/** The garden on the roof before the floor, where those rest who have nothing to do. */
export const gardenPieces = ({ circles, site: { garden } }: Floor) =>
  [
    {
      build: (kit) => {
        shifted(kit, [0, GARDEN.y, garden.z], always);
      },
      d: GARDEN.d,
      key: "garden",
      w: GARDEN.w,
      x: 0,
      z: garden.z,
    },
    {
      build: (kit) => {
        shifted(kit, [0, GARDEN.y, garden.z], (own) => {
          rail(own, garden);
        });
      },
      d: garden.d,
      key: `rail:${garden.w.toFixed(1)}:${garden.d.toFixed(1)}`,
      w: garden.w,
      x: 0,
      z: garden.z,
    },
    ...circles.map(
      ([x, z], index) =>
        ({
          build: (kit) => {
            shifted(kit, [x, GARDEN.y, garden.z + z], (own) => {
              circle(own, index);
            });
          },
          d: CIRCLE.d,
          key: `circle:${index}`,
          w: CIRCLE.w,
          x: x - CIRCLE.w / 2,
          z: garden.z + z - CIRCLE.d / 2,
        }) satisfies Piece<HouseKit>
    ),
  ] satisfies readonly Piece<HouseKit>[];
