import type { Pack } from "@/world/boxes/choices";
import { WORKS } from "@/world/boxes/palette";
import type { Vec2, Vec3 } from "@/world/engine/types";
import type { Atlas } from "@/world/town/atlas";
import type { Build } from "@/world/town/figures";
import { mix, shade } from "@/world/town/ink";
import { createMesher } from "@/world/town/mesher";
import type { Mesher, Toned } from "@/world/town/mesher";

const { PI } = Math;
const LIMB = 0x3a_34_2e;
const FOOT = 0.2;

const boxed = ([x, y, z]: Vec3, more: Partial<Build> = {}) =>
  ({
    isFlat: true,
    limb: LIMB,
    middle: FOOT + y,
    reach: [x, y, z],
    tall: FOOT + y * 2 + 0.12,
    ...more,
  }) satisfies Build;

export const BUILDS = {
  gift: boxed([0.4, 0.38, 0.36], { tall: 1.24 }),
  juice: boxed([0.31, 0.48, 0.26], { tall: 1.3 }),
  milk: boxed([0.34, 0.42, 0.33], { tall: 1.36 }),
  noodles: boxed([0.38, 0.4, 0.33], { slope: 0.12, tall: 1.12 }),
  parcel: boxed([0.43, 0.38, 0.35], { tall: 1.14 }),
  popcorn: boxed([0.37, 0.42, 0.33], { slope: 0.12, tall: 1.28 }),
  shoes: boxed([0.5, 0.31, 0.35], { tall: 0.94 }),
} satisfies Record<Pack, Build>;

interface Made {
  readonly build: Build;
  readonly isFine: boolean;
  readonly m: Mesher;
}

const flap = (
  { m }: Made,
  at: Vec3,
  [wide, long]: Vec2,
  turn: Vec3,
  ink: number
) => {
  m.group({ at, turn }, () => {
    m.box([wide, long, 0.035], ink, {
      at: [0, long / 2, 0],
      top: WORKS.kraftPale,
    });
  });
};

const body = (
  { build: { middle, reach }, isFine, m }: Made,
  ink: number,
  top = ink
) => {
  const [x, y, z] = reach;

  m.box([x * 2, y * 2, z * 1.97], ink, {
    top,
    at: [0, middle, 0],
    bevel: isFine ? 0.045 : 0,
  });
};

const isPlain = (isFace: boolean, strip: number) =>
  strip % 2 === 0 || (isFace && strip < 6);

const tapered = (
  { build: { middle, reach, slope = 0 }, m }: Made,
  paint: (side: number, strip: number) => number,
  strips: number
) => {
  const [x, y, z] = reach;
  const by = Math.tan(slope) * y;

  for (let side = 0; side < 4; side += 1) {
    const isFront = side % 2 === 0;
    const wide = isFront ? x : z;
    const deep = (isFront ? z : x) * 0.985;

    m.group({ at: [0, middle, 0], turn: [0, (side * PI) / 2, 0] }, () => {
      for (let strip = 0; strip < strips; strip += 1) {
        const left = -1 + (strip * 2) / strips;
        const right = left + 2 / strips;

        m.face(
          [
            [left * (wide - by), -y, deep - by],
            [right * (wide - by), -y, deep - by],
            [right * (wide + by), y, deep + by],
            [left * (wide + by), y, deep + by],
          ],
          paint(side, strip)
        );
      }
    });
  }

  m.box([(x - by) * 2, 0.02, (z - by) * 2], WORKS.kraftDark, {
    at: [0, middle - y + 0.01, 0],
  });
};

const PACKED = {
  gift: (made) => {
    const { build, m } = made;
    const { middle, reach } = build;
    const [x, y, z] = reach;
    const top = middle + y;
    const paper = 0x9a_dc_c0;
    const ribbon = 0xf8_c4_3c;

    body(made, paper);
    m.box([x * 2.14, 0.17, z * 2.12], shade(paper, 0.9), {
      at: [0, top + 0.03, 0],
      bevel: 0.025,
    });
    m.box([0.13, 0.186, z * 2.16], ribbon, { at: [0, top + 0.03, 0] });
    m.box([x * 2.18, 0.186, 0.13], ribbon, { at: [0, top + 0.03, 0] });

    for (const side of [-1, 1]) {
      m.group(
        { at: [side * 0.13, top + 0.2, 0], turn: [0, 0, side * -0.5] },
        () => {
          m.ball(1, ribbon, {
            rings: 5,
            scale: [0.15, 0.09, 0.08],
            sides: 8,
          });
        }
      );
    }

    m.ball(0.06, shade(ribbon, 0.86), {
      at: [0, top + 0.17, 0],
      rings: 4,
      sides: 6,
    });
  },
  juice: (made) => {
    const { build, m } = made;
    const { middle, reach } = build;
    const [x, y, z] = reach;
    const top = middle + y;

    body(made, 0xc4_e8_6a, 0xf2_f6_e4);
    m.box([x * 2.02, 0.2, z * 2], 0x4c_a8_58, {
      at: [0, top - 0.1, 0],
      bevel: 0.03,
      top: 0xf2_f6_e4,
    });
    m.bar(
      [0.1, top - 0.02, -0.02],
      [0.12, top + 0.28, -0.03],
      0.028,
      WORKS.paper
    );
    m.bar(
      [0.12, top + 0.28, -0.03],
      [0.27, top + 0.36, 0.02],
      0.028,
      0x3f_a4_e0
    );
  },
  milk: (made) => {
    const { build, m } = made;
    const { middle, reach } = build;
    const [x, y, z] = reach;
    const top = middle + y;
    const blue = 0x4a_9a_e8;

    body(made, WORKS.paper);

    const front = [
      [-x, top, z],
      [x, top, z],
      [x, top + 0.26, 0.03],
      [-x, top + 0.26, 0.03],
    ] satisfies readonly Vec3[];

    for (const turn of [0, PI]) {
      m.group({ turn: [0, turn, 0] }, () => {
        m.face(front, turn === 0 ? blue : shade(blue, 0.8));
        m.face(
          [
            [x, top, z],
            [x, top, -z],
            [x, top + 0.26, 0],
          ],
          0xe4_ea_f2
        );
      });
    }

    m.box([x * 2, 0.13, 0.06], 0xf4_f6_fa, { at: [0, top + 0.31, 0] });
    m.cyl(0.075, 0.07, WORKS.yellow, {
      at: [0.12, top + 0.15, z * 0.55],
      sides: 8,
      turn: [0.9, 0, 0],
    });
  },
  noodles: (made) => {
    const { build, isFine, m } = made;
    const { middle, reach } = build;
    const [x, y, z] = reach;
    const top = middle + y;

    tapered(made, () => WORKS.paper, 1);
    m.box([x * 2.02, 0.05, z * 2.02], 0xe8_c4_7c, { at: [0, top - 0.01, 0] });

    for (let index = 0; index < (isFine ? 9 : 5); index += 1) {
      m.ball(1, index % 2 === 0 ? 0xf4_c8_62 : 0xe2_ac_48, {
        at: [
          Math.sin(index * 2.4) * x * 0.62,
          top + 0.03,
          Math.cos(index * 2.4) * z * 0.6,
        ],
        rings: 4,
        scale: [0.15, 0.08, 0.13],
        sides: 7,
      });
    }

    for (const [side, lean] of [
      [0.1, 0.32],
      [0.2, 0.42],
    ] as const) {
      m.bar(
        [side, top, -0.08],
        [side + lean, top + 0.44, -0.2],
        0.018,
        0x8a_5a_34
      );
    }

    for (const side of [-1, 1]) {
      m.box([0.02, 0.3, z * 1.5], 0x2f_a0_98, {
        at: [side * (x + 0.012), middle + 0.02, 0],
        turn: [0, 0, side * -(build.slope ?? 0)],
      });
    }
  },
  parcel: (made) => {
    const { build, isFine, m } = made;
    const { middle, reach } = build;
    const [x, y, z] = reach;
    const top = middle + y;
    const ink = 0xe6_b0_70;

    body(made, ink, 0xc8_94_58);

    for (let index = 0; index < (isFine ? 9 : 5); index += 1) {
      m.ball(1, index % 2 === 0 ? WORKS.paper : WORKS.cream, {
        at: [
          Math.sin(index * 2.4) * x * 0.6,
          top + 0.01,
          Math.cos(index * 2.4) * z * 0.58,
        ],
        rings: 3,
        scale: [0.15, 0.07, 0.12],
        sides: 6,
      });
    }

    for (const side of [-1, 1]) {
      m.group(
        {
          at: [side * x * 0.97, top - 0.02, 0],
          turn: [0, 0, side * -1.15],
        },
        () => {
          m.box([0.035, 0.23, z * 1.84], mix(ink, WORKS.kraftPale, 0.3), {
            at: [0, 0.115, 0],
            top: WORKS.kraftPale,
          });
        }
      );
    }

    flap(made, [0, top - 0.02, -z * 0.94], [x * 1.9, 0.24], [-0.4, 0, 0], ink);
  },
  popcorn: (made) => {
    const { build, isFine, m } = made;
    const { middle, reach } = build;
    const [x, y, z] = reach;
    const top = middle + y;

    tapered(
      made,
      (side, strip) => (isPlain(side === 0, strip) ? WORKS.paper : 0x3f_82_d0),
      7
    );
    m.box([x * 1.9, 0.04, z * 1.9], 0xe8_c0_60, { at: [0, top - 0.02, 0] });

    for (let index = 0; index < (isFine ? 16 : 8); index += 1) {
      const out = Math.sqrt((index + 0.4) / 16);

      m.ball(
        0.1 + (index % 3) * 0.016,
        index % 3 === 0 ? 0xff_f0_c0 : 0xfa_d8_70,
        {
          at: [
            Math.sin(index * 2.4) * x * out * 0.95,
            top + 0.13 - out * 0.1,
            Math.cos(index * 2.4) * z * out * 0.95,
          ],
          rings: 4,
          sides: 6,
        }
      );
    }
  },
  shoes: (made) => {
    const { build, m } = made;
    const { middle, reach } = build;
    const [x, y, z] = reach;
    const top = middle + y;
    const lid = 0x7a_64_cc;

    body(made, 0xd4_cc_f4);
    m.box([x * 2.08, 0.16, z * 2.1], lid, {
      at: [0, top + 0.01, 0],
      bevel: 0.025,
      top: shade(lid, 1.12),
    });
    m.box([0.3, 0.012, 0.24], WORKS.paper, { at: [0.16, top + 0.095, 0] });
  },
} satisfies Record<Pack, (made: Made) => void>;

const labelOf = (
  { build: { middle, reach, slope = 0 }, m }: Made,
  [x, y, z]: Vec3 = reach
) => {
  m.group({ at: [0, middle, 0], turn: [slope, 0, 0] }, () => {
    m.box([x * 1.24, y * 0.72, 0.03], 0xff_ff_ff, {
      at: [0, -y * 0.47, z - 0.012],
      tint: 1,
    });
  });
};

/** One of the packs with its label, which takes the colour of the app it works in. */
export const packGeometry = (
  pack: Pack,
  atlas: Atlas,
  { isFine, toned }: { readonly isFine: boolean; readonly toned?: Toned }
) => {
  const m = createMesher(atlas.white, { toned });
  const made = { build: BUILDS[pack], isFine, m } satisfies Made;

  PACKED[pack](made);
  labelOf(made);

  return m.build();
};

export const armGeometry = (atlas: Atlas, isFine: boolean) => {
  const m = createMesher(atlas.white);

  m.bar([0, 0.03, 0], [0, -0.33, 0], 0.036, 0xff_ff_ff, {
    sides: isFine ? 6 : 4,
    tint: 1,
  });
  m.box([0.15, 0.15, 0.13], WORKS.cream, {
    at: [0, -0.38, 0],
    bevel: isFine ? 0.045 : 0,
  });

  return m.build();
};

export const legGeometry = (atlas: Atlas, isFine: boolean) => {
  const m = createMesher(atlas.white);

  m.bar([0, 0.02, 0], [0, -0.18, 0], 0.036, 0xff_ff_ff, {
    sides: isFine ? 6 : 4,
    tint: 1,
  });
  m.box([0.17, 0.09, 0.26], LIMB, {
    at: [0, -0.18, 0.05],
    bevel: isFine ? 0.03 : 0,
  });

  return m.build();
};
