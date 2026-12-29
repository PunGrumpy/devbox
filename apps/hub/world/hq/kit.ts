import type { Vec2, Vec3 } from "@/world/engine/types";
import type { HouseAtlas, PictureId } from "@/world/hq/atlas";
import { HOUSE } from "@/world/hq/palette";
import { mix, shade } from "@/world/town/ink";
import { chance } from "@/world/town/kit";
import type { Kit } from "@/world/town/kit";
import type { Glow } from "@/world/town/mesher";

const { PI } = Math;
const WARM = 0xff_c8_7a;
const CLEAR = 0.84;
const PANE = 1.5;

/** How many panes of glass a railing has from one point to another. */
export const panesOf = ([x, z]: Vec2, [toX, toZ]: Vec2) =>
  Math.max(1, Math.round(Math.hypot(toX - x, toZ - z) / PANE));

interface Written extends Glow {
  readonly at: Vec3;
  readonly deep?: number;
  readonly high: number;
  readonly ink: number;
  readonly isOneLine?: boolean;
  readonly most: number;
  readonly turn?: Vec3;
}

/** What the headquarters is built with: what every town has, and what one finds in an office. */
export const createHouseKit = (kit: Kit, atlas: HouseAtlas) => {
  const { blot, halo, lamp, m } = kit;

  const flat = (
    [wide, high]: Vec2,
    ink: number,
    { at, turn, ...look }: Glow & { readonly at: Vec3; readonly turn?: Vec3 },
    cell?: Parameters<typeof m.sign>[2]
  ) => {
    m.group({ at, turn }, () => {
      m.face(
        [
          [-wide / 2, -high / 2, 0],
          [wide / 2, -high / 2, 0],
          [wide / 2, high / 2, 0],
          [-wide / 2, high / 2, 0],
        ],
        ink,
        { ...look, cell }
      );
    });
  };

  const pane = (size: Vec2, at: Vec3, turn: Vec3 = [0, 0, 0]) => {
    flat(size, HOUSE.glass, { at, turn, clear: CLEAR, glow: 0.12 });
  };

  const leaf = (from: Vec3, to: Vec3, wide: number, ink: number) => {
    const [x, y, z] = from;
    const [X, Y, Z] = to;
    const long = Math.hypot(X - x, Z - z) || 1;
    const side = [((Z - z) / long) * wide, (-(X - x) / long) * wide] as const;

    const middle = [
      (x + X) / 2,
      (y + Y) / 2 + wide * 0.5,
      (z + Z) / 2,
    ] as const;

    const edge = (way: number) =>
      [
        middle[0] + side[0] * way,
        middle[1] - wide * 0.24,
        middle[2] + side[1] * way,
      ] satisfies Vec3;

    for (const [one, other, by] of [
      [edge(-1), middle, 1],
      [middle, edge(1), 0.86],
    ] as const) {
      const corners = [from, one, to, other] as const;

      m.face(corners, shade(ink, by));
      m.face(corners.toReversed(), shade(ink, by * 0.82));
    }
  };

  const pot = ([x, y, z]: Vec3, size: number, ink: number) => {
    m.cyl(size * 0.72, size, ink, {
      at: [x, y + size / 2, z],
      end: size,
      sides: 9,
      top: HOUSE.coffee,
    });
  };

  const plant = (
    [x, y, z]: Vec3,
    high: number,
    {
      ink = HOUSE.leaf,
      kind = 0,
      potInk = HOUSE.pot,
      seed = 0,
    }: {
      readonly ink?: number;
      readonly kind?: number;
      readonly potInk?: number;
      readonly seed?: number;
    } = {}
  ) => {
    const size = high * 0.2;
    const foot = y + size * 0.9;

    blot([x, z], [size * 3.4, size * 3.4], 0.5, y);
    pot([x, y, z], size, potInk);

    if (kind === 2) {
      for (const [index, [off, up, large]] of [
        [0, 0.62, 0.3],
        [0.16, 0.46, 0.22],
        [-0.17, 0.5, 0.24],
      ].entries()) {
        m.ball((large ?? 0) * high, shade(ink, 1 - index * 0.09), {
          at: [x + (off ?? 0) * high, y + (up ?? 0) * high, z + index * 0.04],
          isFlat: true,
          rings: 5,
          sides: 8,
        });
      }

      return;
    }

    const count = kind === 0 ? 8 : 6;

    for (let index = 0; index < count; index += 1) {
      const angle = seed * 5 + (index / count) * PI * 2 + chance(index + seed);
      const up = kind === 0 ? 0.55 + chance(index * 3 + seed) * 0.45 : 0.9;
      const out = kind === 0 ? 0.44 - up * 0.12 : 0.09;

      leaf(
        [x, foot, z],
        [
          x + Math.sin(angle) * out * high,
          y + up * high * (kind === 0 ? 1 : 0.8 + chance(index) * 0.3),
          z + Math.cos(angle) * out * high,
        ],
        high * (kind === 0 ? 0.13 : 0.055),
        index % 2 === 0 ? ink : mix(ink, HOUSE.leafPale, 0.35)
      );
    }
  };

  return {
    ...kit,
    atlas,
    flat,
    leaf,
    pane,
    plant,
    chair: ([x, y, z]: Vec3, ink: number, turn = 0) => {
      m.group({ at: [x, y, z], turn: [0, turn, 0] }, () => {
        m.box([0.42, 0.08, 0.4], ink, { at: [0, 0.36, 0], bevel: 0.03 });
        m.box([0.42, 0.44, 0.07], ink, {
          at: [0, 0.66, -0.19],
          bevel: 0.03,
          turn: [-0.12, 0, 0],
        });
        m.bar([0, 0.34, 0], [0, 0.08, 0], 0.03, HOUSE.steel);

        for (let foot = 0; foot < 4; foot += 1) {
          const angle = (foot * PI) / 2 + PI / 4;

          m.bar(
            [0, 0.1, 0],
            [Math.sin(angle) * 0.22, 0.03, Math.cos(angle) * 0.22],
            0.022,
            HOUSE.coal,
            { sides: 3 }
          );
        }
      });
    },
    pendant: (
      [x, y, z]: Vec3,
      ceiling: number,
      floor: number,
      { ink = HOUSE.coal, power = 0.8, radius = 2.4 } = {}
    ) => {
      m.bar([x, y + 0.16, z], [x, ceiling, z], 0.012, HOUSE.coal, { sides: 3 });
      m.lathe(
        [
          [0.24, 0],
          [0.2, 0.1],
          [0.07, 0.18],
          [0, 0.19],
        ],
        10,
        ink,
        { at: [x, y, z], glow: 0.16, isOpen: true }
      );
      m.ball(0.11, HOUSE.lit, {
        at: [x, y + 0.01, z],
        rings: 4,
        shine: 0.75,
        sides: 7,
      });
      halo([x, y - 0.02, z + 0.1], 1.5, WARM, 0.42);
      lamp([x, z + 0.1], radius, WARM, power, floor);
    },
    picture: (
      id: PictureId,
      size: Vec2,
      look: Glow & {
        readonly at: Vec3;
        readonly ink?: number;
        readonly turn?: Vec3;
      }
    ) => {
      flat(size, look.ink ?? 0xff_ff_ff, look, atlas.picture(id));
    },
    railing: ([x, z]: Vec2, [toX, toZ]: Vec2, y: number, high = 0.62) => {
      const long = Math.hypot(toX - x, toZ - z);
      const count = panesOf([x, z], [toX, toZ]);
      const turn = Math.atan2(-(toZ - z), toX - x);

      m.group({ at: [x, y, z], turn: [0, turn, 0] }, () => {
        for (let index = 0; index < count; index += 1) {
          const at = ((index + 0.5) * long) / count;

          flat([long / count - 0.07, high - 0.1], HOUSE.glass, {
            at: [at, high / 2 + 0.02, 0],
            clear: CLEAR,
            glow: 0.12,
          });
        }

        for (let index = 0; index <= count; index += 1) {
          m.box([0.045, high, 0.045], HOUSE.steel, {
            at: [(index * long) / count, high / 2, 0],
          });
        }

        m.box([long + 0.05, 0.05, 0.075], HOUSE.oakPale, {
          at: [long / 2, high, 0],
          bevel: 0.014,
        });
      });
    },
    written: (
      text: string,
      {
        at,
        deep = 0,
        high,
        ink,
        isOneLine,
        most,
        turn = [0, 0, 0],
        ...look
      }: Written
    ) => {
      const print = atlas.letters(text, isOneLine);
      const tall = Math.min(high, most / print.ratio);
      const size = [tall * print.ratio, tall] satisfies Vec2;

      m.group({ at, turn }, () => {
        const steps = deep > 0 ? 3 : 0;

        for (let step = steps; step > 0; step -= 1) {
          flat(
            size,
            shade(ink, 0.5),
            { at: [0, 0, (-deep * step) / steps], clear: 0, ...look },
            print
          );
        }

        flat(size, ink, { at: [0, 0, 0], clear: 0, ...look }, print);
      });

      return size[0];
    },
  };
};

export type HouseKit = ReturnType<typeof createHouseKit>;
