import type { Vec2 } from "@/world/engine/types";
import { BACK, PAVEMENT } from "@/world/hq/house";
import type { House } from "@/world/hq/house";
import type { HouseKit } from "@/world/hq/kit";
import { HOUSE } from "@/world/hq/palette";
import { shade } from "@/world/town/ink";
import { chance } from "@/world/town/kit";
import type { Piece } from "@/world/town/kit";

const { PI } = Math;
const WARM = 0xff_cc_84;
const LAWN = 1.9;

const palm = ({ blot, leaf, m }: HouseKit, [x, z]: Vec2, high: number) => {
  const top = [x + high * 0.1, high, z + 0.05] as const;

  blot([x, z], [1.2, 1.2], 0.45, 0.04);
  m.bar([x, 0, z], [x + high * 0.03, high * 0.5, z], 0.1, 0xb0_8a_5c, {
    end: 0.075,
    sides: 7,
  });
  m.bar([x + high * 0.03, high * 0.5, z], top, 0.075, 0xb0_8a_5c, {
    end: 0.055,
    sides: 7,
  });

  for (let index = 0; index < 9; index += 1) {
    const angle = (index / 9) * PI * 2 + chance(index) * 0.3;
    const out = 0.62 + chance(index * 3) * 0.16;
    const [across, along] = [Math.sin(angle) * out, Math.cos(angle) * out];

    const middle = [
      top[0] + across * 0.75,
      top[1] + 0.2,
      top[2] + along * 0.75,
    ] as const;

    const ink = index % 2 === 0 ? HOUSE.leaf : HOUSE.leafDark;

    leaf(top, middle, 0.13, ink);
    leaf(
      middle,
      [top[0] + across * 1.5, top[1] - 0.2, top[2] + along * 1.5],
      0.11,
      shade(ink, 1.1)
    );
  }

  m.ball(0.08, HOUSE.marigold, {
    at: [top[0] + 0.08, top[1] - 0.08, top[2] + 0.1],
    rings: 3,
    sides: 6,
  });
};

const bush = ({ m }: HouseKit, [x, z]: Vec2, size: number, seed: number) => {
  for (const [index, [off, front, large]] of [
    [0, 0, 1],
    [0.7, 0.2, 0.72],
    [-0.62, 0.3, 0.66],
  ].entries()) {
    m.ball(
      size * (large ?? 1),
      [HOUSE.leaf, HOUSE.leafDark, HOUSE.leafPale][(index + seed) % 3] ??
        HOUSE.leaf,
      {
        at: [
          x + (off ?? 0) * size,
          size * (large ?? 1) * 0.62,
          z + (front ?? 0) * size,
        ],
        isFlat: true,
        rings: 4,
        sides: 7,
      }
    );
  }
};

const post = ({ blot, halo, lamp, m }: HouseKit, [x, z]: Vec2) => {
  blot([x, z], [0.4, 0.4], 0.5);
  m.cyl(0.1, 0.1, HOUSE.slate, { at: [x, 0.05, z], sides: 8 });
  m.bar([x, 0, z], [x, 1.5, z], 0.028, HOUSE.slate);
  m.ball(0.17, HOUSE.lit, { at: [x, 1.62, z], rings: 5, shine: 0.7, sides: 9 });
  halo([x, 1.62, z], 1.9, WARM, 0.5);
  lamp([x, z], 2.5, WARM, 0.75);
};

const cart = (kit: HouseKit, [x, z]: Vec2) => {
  const { blot, halo, lamp, m } = kit;

  blot([x, z], [1.3, 0.8], 0.55);
  m.box([1, 0.5, 0.5], HOUSE.teal, { at: [x, 0.5, z], bevel: 0.03 });
  m.box([1.1, 0.05, 0.6], HOUSE.oakPale, { at: [x, 0.77, z], bevel: 0.015 });
  m.box([0.86, 0.26, 0.02], HOUSE.cream, {
    at: [x, 0.5, z + 0.255],
    glow: 0.3,
  });

  for (const side of [-1, 1]) {
    m.cyl(0.2, 0.06, HOUSE.coal, {
      at: [x + side * 0.3, 0.2, z + 0.27],
      sides: 12,
      turn: [PI / 2, 0, 0],
    });
    m.cyl(0.08, 0.07, HOUSE.steel, {
      at: [x + side * 0.3, 0.2, z + 0.275],
      sides: 7,
      turn: [PI / 2, 0, 0],
    });
  }

  m.bar([x, 0.78, z - 0.12], [x, 1.86, z - 0.12], 0.024, HOUSE.steel);

  for (let side = 0; side < 10; side += 1) {
    const [from, to] = [(side / 10) * PI * 2, ((side + 1) / 10) * PI * 2];
    const ink = side % 2 === 0 ? HOUSE.marigold : HOUSE.cream;

    const corners = [
      [x + Math.sin(from) * 0.86, 1.6, z - 0.12 + Math.cos(from) * 0.86],
      [x + Math.sin(to) * 0.86, 1.6, z - 0.12 + Math.cos(to) * 0.86],
      [x, 1.98, z - 0.12],
    ] as const;

    m.face(corners, ink, { glow: 0.3 });
    m.face(corners.toReversed(), shade(ink, 0.7), { glow: 0.3 });
  }

  for (const [index, ink] of [HOUSE.coffee, 0xd8_8a_3a, 0x6a_a8_5a].entries()) {
    const at = x - 0.34 + index * 0.17;

    m.lathe(
      [
        [0.03, 0],
        [0.075, 0.05],
        [0.065, 0.17],
        [0.015, 0.22],
      ],
      7,
      ink,
      {
        at: [at, 0.8, z + 0.14],
        isFlat: true,
        paint: (up) => (up > 0.66 ? 0xe8_f0_f4 : ink),
      }
    );
    m.bar(
      [at, 0.94, z + 0.14],
      [at + 0.04, 1.14, z + 0.14],
      0.01,
      HOUSE.leafPale
    );
  }

  m.cyl(0.12, 0.26, HOUSE.steel, { at: [x + 0.3, 0.92, z], sides: 9 });
  m.ball(0.06, HOUSE.lit, {
    at: [x, 1.52, z - 0.1],
    rings: 4,
    shine: 0.8,
    sides: 7,
  });
  halo([x, 1.44, z + 0.1], 1.5, WARM, 0.55);
  lamp([x, z + 0.3], 1.8, WARM, 0.85);
};

/** What is green round the house, and what stands on the pavement before it. */
export const gardenPieces = (house: House) => {
  const { d, entrance, inner, scale, w } = house;
  const right = inner.x + inner.w;
  const from = BACK + 1.7;
  const long = d - 0.35 - from;
  const trees = Math.max(1, Math.round(long / 3.4));
  const front = d + PAVEMENT - 0.42;

  const stand =
    (entrance.x + entrance.w / 2 + scale.x - scale.w / 2) / 2 + 0.75;

  return [
    {
      build: ({ m }) => {
        m.box([LAWN, 0.07, long], shade(HOUSE.leafPale, 0.92), {
          at: [w - 0.12 - LAWN / 2, 0.035, from + long / 2],
          bevel: 0.02,
        });
      },
      d: long,
      key: "lawn",
      w: LAWN,
      x: w - 0.12 - LAWN,
      z: from,
    },
    {
      build: ({ m }) => {
        m.box([w - 0.5, 0.012, 0.2], shade(HOUSE.yellow, 0.86), {
          at: [w / 2, 0.008, d + 1.66],
        });
      },
      d: 0.2,
      key: "strip",
      w: w - 0.5,
      x: 0.25,
      z: d + 1.56,
    },
    ...Array.from({ length: trees }, (_, index) => {
      const z = from + ((index + 0.55) * long) / trees;
      const x = w - 0.78;

      return {
        build: (kit) => {
          palm(kit, [x, z], 2.1 + chance(index + 2) * 0.5);
          bush(kit, [x - 0.3, z + 0.62], 0.27, index);
        },
        d: 1,
        key: `tree:${index}`,
        w: 1,
        x: x - 0.5,
        z: z - 0.5,
      } satisfies Piece<HouseKit>;
    }),
    ...[inner.x + inner.w * 0.27, right - inner.w * 0.2].map(
      (x, index) =>
        ({
          build: (kit) => {
            post(kit, [x, front]);
          },
          d: 1,
          key: `post:${index}`,
          w: 1,
          x: x - 0.5,
          z: front - 0.5,
        }) satisfies Piece<HouseKit>
    ),
    {
      build: (kit) => {
        cart(kit, [stand, d + PAVEMENT - 0.5]);
      },
      d: 1,
      key: "cart",
      w: 1,
      x: stand - 0.5,
      z: d + PAVEMENT - 1,
    },
  ] satisfies readonly Piece<HouseKit>[];
};
