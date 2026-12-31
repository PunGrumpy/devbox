import type { Vec3 } from "@/world/engine/types";
import { DEEP, POLE, STREET, WALL } from "@/world/kitchen/floor";
import type { House, Site } from "@/world/kitchen/floor";
import { shifted } from "@/world/kitchen/kit";
import type { HouseKit } from "@/world/kitchen/kit";
import { HOUSE } from "@/world/kitchen/palette";
import { shade } from "@/world/town/ink";
import type { Piece } from "@/world/town/kit";

const { PI } = Math;
const FADE = 7;
const BITS = 6;
const DASH = 2.2;
const CABLE = 0x34_38_40;

const patch = (
  { m }: HouseKit,
  [from, until]: readonly [number, number],
  [back, front]: readonly [number, number],
  { clear, ink, y }: { clear?: number; ink: number; y: number }
) => {
  m.face(
    [
      [from, y, front],
      [until, y, front],
      [until, y, back],
      [from, y, back],
    ],
    ink,
    clear === undefined ? {} : { clear }
  );
};

const fading = (kit: HouseKit, way: number) => {
  const step = FADE / BITS;

  for (let bit = 0; bit < BITS; bit += 1) {
    const [near, far] = [bit * step * way, (bit + 1) * step * way];

    patch(kit, [Math.min(near, far), Math.max(near, far)], [0, STREET.d], {
      clear: (bit + 0.5) / BITS,
      ink: HOUSE.road,
      y: DEEP + 0.006,
    });
  }
};

const coil = ({ m }: HouseKit, [x, y, z]: Vec3, r: number, turn: number) => {
  m.lathe(
    [
      [r - 0.07, -0.06],
      [r, 0],
      [r - 0.07, 0.06],
      [r - 0.14, 0],
      [r - 0.07, -0.06],
    ],
    16,
    CABLE,
    { at: [x, y, z], isOpen: true, turn: [PI / 2, turn, 0] }
  );
};

const pole = (kit: HouseKit) => {
  const { blot, m } = kit;
  const { high } = POLE;

  blot([0, 0], [1.4, 1.2], 0.4, DEEP);
  m.box([0.3, high - DEEP, 0.24], HOUSE.curb, {
    at: [0, (high + DEEP) / 2, 0],
    bevel: 0.03,
  });

  for (let at = 0; at < 5; at += 1) {
    m.box([0.302, 0.2, 0.242], at % 2 === 0 ? HOUSE.amber : HOUSE.char, {
      at: [0, DEEP + 0.5 + at * 0.2, 0],
    });
  }

  for (const y of [high - 0.35, high - 1.05]) {
    m.box([1.5, 0.14, 0.14], HOUSE.teakDark, { at: [0, y, 0.14] });

    for (const x of [-0.6, 0.6]) {
      m.cyl(0.07, 0.18, HOUSE.glaze, { at: [x, y + 0.15, 0.14], sides: 7 });
    }
  }

  m.cyl(0.36, 0.9, HOUSE.steelDark, {
    at: [-0.5, high - 1.85, 0.1],
    sides: 12,
  });
  m.cyl(0.4, 0.08, HOUSE.steel, { at: [-0.5, high - 1.38, 0.1], sides: 12 });

  for (const [x, y, r, turn] of [
    [0.16, 3.35, 0.5, 0.1],
    [0.22, 3.2, 0.42, -0.25],
    [0.05, 3.3, 0.58, 0.3],
  ] as const) {
    coil(kit, [x, y, 0.26], r, turn);
  }

  for (const [x, y, sag, radius] of [
    [0.6, high - 0.12, 0.35, 0.05],
    [0.6, high - 0.82, 0.22, 0.05],
    [0.1, 4.3, -0.16, 0.06],
  ] as const) {
    m.hang([x, y, 0.14], [0.86, WALL.high + 0.3, -0.7], {
      radius,
      sag,
      ink: CABLE,
      steps: 8,
    });
  }
};

const dashesIn = ({ main: { w } }: Site) => Math.ceil(w / DASH);

/** The street before the house, which goes on out of the picture on both sides, with its pole and its wires. */
export const streetPieces = ({ site }: House) => {
  const { d, w } = site.main;
  const [left, right] = [-1.7, w + 1];

  return [
    {
      w,
      build: (kit) => {
        shifted(kit, [0, 0, d], (own) => {
          patch(own, [left, right], [0, STREET.d], {
            ink: HOUSE.road,
            y: DEEP + 0.006,
          });
          patch(own, [left, right], [0.24, 0.32], {
            ink: shade(HOUSE.road, 0.86),
            y: DEEP + 0.01,
          });
        });
      },
      d: STREET.d,
      key: "street",
      x: 0,
      z: d,
    },
    ...[-1, 1].map((way) => {
      const x = way < 0 ? left : right;

      return {
        build: (kit) => {
          shifted(kit, [x, 0, d], (own) => {
            fading(own, way);
          });
        },
        d: STREET.d,
        key: `street:${way}`,
        w: FADE,
        x: Math.min(x, x + way * FADE),
        z: d,
      } satisfies Piece<HouseKit>;
    }),
    ...Array.from({ length: dashesIn(site) }, (_, at) => {
      const x = (at + 0.5) * DASH;

      return {
        build: (kit) => {
          shifted(kit, [x, 0, d + STREET.d], (own) => {
            patch(own, [-0.55, 0.55], [-0.3, -0.18], {
              ink: HOUSE.bone,
              y: DEEP + 0.012,
            });
          });
        },
        d: 0.12,
        key: `dash:${at}`,
        w: 1.1,
        x: x - 0.55,
        z: d + STREET.d - 0.3,
      } satisfies Piece<HouseKit>;
    }),
    {
      build: (kit) => {
        shifted(kit, [POLE.x, 0, POLE.z], pole);
      },
      d: 0.3,
      key: "pole",
      w: 0.3,
      x: POLE.x - 0.15,
      z: POLE.z - 0.15,
    },
  ] satisfies readonly Piece<HouseKit>[];
};
