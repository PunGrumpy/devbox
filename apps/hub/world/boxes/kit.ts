import type { BoxAtlas } from "@/world/boxes/atlas";
import { WORKS } from "@/world/boxes/palette";
import type { Vec2, Vec3 } from "@/world/engine/types";
import { inkAt, mix, shade } from "@/world/town/ink";
import type { Kit } from "@/world/town/kit";
import type { Toned } from "@/world/town/mesher";

const { PI } = Math;
const EDGE = 0.045;

const TREE = [
  [0.1, 0],
  [0.1, 0.16],
  [0.46, 0.16],
  [0.24, 0.44],
  [0.36, 0.44],
  [0.16, 0.72],
  [0.24, 0.72],
  [0, 1],
] as const satisfies readonly Vec2[];

interface Written {
  readonly at: Vec3;
  readonly back: number;
  readonly glow?: number;
  readonly high: number;
  readonly ink: number;
  readonly most: number;
  readonly pixels?: number;
  readonly turn?: Vec3;
  readonly wide?: number;
}

/** What Box works is built with: what every town has, and what one finds on a table where things are packed. */
export const createBoxKit = (kit: Kit, atlas: BoxAtlas, tone: Toned) => {
  const { blot, halo, lamp, m } = kit;

  const flatOf = (ink: number) => inkAt(tone(ink, {}), false);

  const board = (
    size: Vec3,
    ink: number,
    look: { readonly at: Vec3; readonly glow?: number; readonly turn?: Vec3 }
  ) => {
    m.box(size, ink, {
      ...look,
      bevel: Math.min(EDGE, Math.min(...size) * 0.42),
      top: mix(ink, WORKS.kraftPale, 0.6),
    });
  };

  const pencil = ([x, y, z]: Vec3, long: number, ink: number) => {
    m.lathe(
      [
        [0.09, 0],
        [0.09, 0.2],
        [0.105, 0.2],
        [0.105, 0.32],
        [0.09, 0.32],
        [0.09, long - 0.28],
        [0.032, long - 0.07],
        [0, long],
      ],
      6,
      ink,
      {
        at: [x, y, z],
        isFlat: true,
        isOpen: true,
        paint: (up) => {
          if (up < 0.15) {
            return 0xf0_c4_9a;
          }

          if (up < 0.5) {
            return WORKS.steel;
          }

          if (up > 0.9) {
            return WORKS.ink;
          }

          return up > 0.75 ? WORKS.kraftPale : ink;
        },
      }
    );
  };

  const bulb = (at: Vec3, size: number) => {
    m.ball(0.12 * size, WORKS.lamp, { at, glow: 1, rings: 4, sides: 8 });
    halo(at, 2.1 * size, WORKS.lamp, 0.5);
  };

  return {
    ...kit,
    atlas,
    board,
    bulb,
    flatOf,
    pencil,
    cupLamp: ([x, z]: Vec2, high: number, radius: number) => {
      blot([x, z], [0.8, 0.8], 0.5);
      m.cyl(0.32, 0.14, WORKS.kraftPale, { at: [x, 0.07, z], sides: 12 });
      pencil([x, 0.1, z], high - 0.2, WORKS.mint);
      m.lathe(
        [
          [0.38, 0],
          [0.27, 0.56],
        ],
        14,
        WORKS.paper,
        {
          at: [x, high - 0.3, z],
          glow: 0.75,
          paint: (up) => (up > 0.3 && up < 0.6 ? WORKS.blue : WORKS.paper),
        }
      );
      bulb([x, high - 0.28, z], 1);
      lamp([x, z + 0.1], radius, 0xff_cc_8a, 0.8);
    },
    deskLamp: ([x, y, z]: Vec3, [toX, toZ]: Vec2, radius: number) => {
      const head = [x + toX, y + 0.72, z + toZ] satisfies Vec3;
      const elbow = [x + toX * 0.2, y + 1.18, z + toZ * 0.2] satisfies Vec3;
      const wide = Math.hypot(toX, toZ) || 1;

      m.box([0.26, 0.3, 0.26], WORKS.ink, { at: [x, y, z], bevel: 0.03 });
      m.bar([x, y + 0.1, z], elbow, 0.035, WORKS.ink);
      m.bar(elbow, [head[0], head[1] + 0.2, head[2]], 0.035, WORKS.ink);
      m.lathe(
        [
          [0.44, 0],
          [0.41, 0.05],
          [0.17, 0.34],
          [0.1, 0.44],
          [0, 0.45],
        ],
        14,
        WORKS.yellow,
        {
          at: [head[0], head[1] - 0.16, head[2]],
          glow: 0.3,
          isOpen: true,
          turn: [(toZ / wide) * -0.2, 0, (toX / wide) * 0.2],
        }
      );
      bulb([head[0], head[1] - 0.14, head[2]], 1.05);
      lamp([head[0], head[2] + 0.2], radius, 0xff_cc_8c, 0.8);
    },
    print: (
      id: Parameters<BoxAtlas["print"]>[0],
      size: number,
      { at, back, ink, turn }: Pick<Written, "at" | "back" | "ink" | "turn">
    ) => {
      m.sign(size, size, atlas.print(id, flatOf(ink), flatOf(back)), {
        at,
        turn,
      });
    },
    taped: ([x, z]: Vec2, [toX, toZ]: Vec2, y: number, ink = WORKS.tape) => {
      const long = Math.hypot(toX - x, toZ - z);
      const count = Math.max(1, Math.round(long / 0.8));
      const turn = Math.atan2(toX - x, toZ - z);

      for (let index = 0; index < count; index += 1) {
        const part = (index + 0.5) / count;

        m.group(
          {
            at: [x + (toX - x) * part, y + 0.012, z + (toZ - z) * part],
            turn: [0, turn, 0],
          },
          () => {
            m.face(
              [
                [-0.055, 0, 0.24],
                [0.055, 0, 0.24],
                [0.055, 0, -0.24],
                [-0.055, 0, -0.24],
              ],
              ink
            );
          }
        );
      }
    },
    tree: ([x, y, z]: Vec3, high: number, ink: number) => {
      blot([x, z], [high * 0.5, high * 0.5], 0.5, y);

      for (const turn of [0.5, 0.5 + PI / 2]) {
        m.group({ at: [x, y, z], turn: [0, turn, 0] }, () => {
          for (const [index, [wide, up]] of TREE.entries()) {
            const [nextWide, nextUp] = TREE[index + 1] ?? [0, 1];

            const corners = [
              [-wide * high, up * high, 0.03],
              [wide * high, up * high, 0.03],
              [nextWide * high, nextUp * high, 0.03],
              [-nextWide * high, nextUp * high, 0.03],
            ] satisfies readonly Vec3[];

            if (nextUp > up) {
              m.face(corners, ink);
              m.face(
                corners.map(([a, b]) => [a, b, -0.03] as const).toReversed(),
                shade(ink, 0.82)
              );
            }
          }
        });
      }
    },
    written: (
      text: string,
      { at, back, glow, high, ink, most, pixels, turn, wide }: Written
    ) => {
      const print = atlas.words(text, {
        wide,
        high: pixels,
        back: flatOf(back),
        ink: flatOf(ink),
      });

      const tall = Math.min(high, most / print.ratio);

      m.sign(tall * print.ratio, tall, print, { at, glow, turn });

      return tall * print.ratio;
    },
  };
};

export type BoxKit = ReturnType<typeof createBoxKit>;
