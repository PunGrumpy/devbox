import type { Vec3 } from "@/world/engine/types";
import { TABLE } from "@/world/kitchen/floor";
import type { House } from "@/world/kitchen/floor";
import { shifted } from "@/world/kitchen/kit";
import type { HouseKit } from "@/world/kitchen/kit";
import { HOUSE } from "@/world/kitchen/palette";
import { WORDS } from "@/world/kitchen/words";
import { shade } from "@/world/town/ink";
import type { Piece } from "@/world/town/kit";

const WICKER = 0xe4_b8_68;
const LAMPS = 1.9;
const HANG = 2.62;

const woven = ({ m }: HouseKit, [x, y, z]: Vec3, size: number, glow = 0) => {
  m.lathe(
    [
      [size, 0],
      [size * 0.96, size * 0.16],
      [size * 0.74, size * 0.46],
      [size * 0.4, size * 0.72],
      [size * 0.1, size * 0.84],
      [0, size * 0.86],
    ],
    16,
    WICKER,
    {
      glow,
      at: [x, y, z],
      isFlat: true,
      isOpen: true,
      paint: (up, round) => {
        const isDark = (Math.floor(up * 5) + Math.floor(round * 16)) % 2 === 0;

        return up < 0.2 ? HOUSE.blueDark : shade(WICKER, isDark ? 0.86 : 1.04);
      },
    }
  );
  m.cyl(size * 0.09, size * 0.16, HOUSE.teakDark, {
    at: [x, y + size * 0.9, z],
    sides: 7,
  });
};

const top = ({ blot, m }: HouseKit, d: number) => {
  const { high, w } = TABLE;

  blot([0, 0], [w + 1.1, d + 0.9], 0.44);
  m.box([w, 0.11, d], HOUSE.teak, {
    at: [0, high - 0.055, 0],
    bevel: 0.025,
    top: HOUSE.teakPale,
  });

  for (const x of [-w / 6, w / 6]) {
    m.box([0.025, 0.004, d - 0.1], HOUSE.teak, { at: [x, high + 0.002, 0] });
  }

  for (const side of [-1, 1]) {
    for (const end of [-1, 1]) {
      m.box([0.13, high - 0.1, 0.13], HOUSE.teakDark, {
        at: [side * (w / 2 - 0.14), (high - 0.1) / 2, end * (d / 2 - 0.2)],
      });
    }
  }

  m.box([0.1, 0.1, d - 0.5], HOUSE.teakDark, { at: [0, 0.2, 0] });
};

const lamp = (kit: HouseKit) => {
  const { halo, m } = kit;

  m.bar([0, HANG + 0.4, 0], [0, 3.3, 0], 0.03, HOUSE.char);
  woven(kit, [0, HANG, 0], 0.56, 0.5);
  m.ball(0.13, HOUSE.lit, {
    at: [0, HANG + 0.06, 0],
    rings: 5,
    shine: 1,
    sides: 9,
  });
  halo([0, HANG - 0.05, 0], 2.6, 0xff_cc_78, 0.55);
  kit.pool([0, 0], 2.4, 0.85);
};

const cover = (kit: HouseKit) => {
  const { m } = kit;

  m.cyl(0.36, 0.05, HOUSE.glaze, { at: [0, 0.03, 0], end: 0.44, sides: 16 });
  woven(kit, [0, 0.05, 0], 0.46);
};

/** How large a paid bill is, and how many hang on their board. */
export const SLIP = { most: 10, size: 0.27 } as const;

const BILLS = { across: 5, high: 0.52, pitch: 0.31 } as const;

const bills = ({ blot, m, written }: HouseKit) => {
  const wide = BILLS.across * BILLS.pitch + 0.16;

  blot([0, 0], [wide + 0.4, 0.7], 0.36);
  m.box([wide, 1.16, 0.08], HOUSE.teakDark, {
    at: [0, 0.6, 0],
    bevel: 0.025,
  });
  m.box([wide - 0.1, 0.38, 0.02], HOUSE.blueDeep, {
    at: [0, 0.94, 0.04],
  });
  m.box([wide - 0.1, 0.66, 0.02], HOUSE.teakPale, { at: [0, 0.38, 0.04] });
  written(WORDS.review, {
    at: [0, 0.94, 0.056],
    glow: 0.8,
    high: 0.44,
    ink: HOUSE.lit,
    most: 1.44,
  });
};

/** Where the bill of merged work `index` hangs, on the board before the long table. */
export const slipAt = ({ slips: { x, z } }: House, index: number) =>
  [
    x + ((index % BILLS.across) - 2) * BILLS.pitch,
    BILLS.high - Math.floor(index / BILLS.across) * 0.31,
    z + 0.056,
  ] satisfies Vec3;

const lampsOver = (d: number) => Math.max(2, Math.round(d / LAMPS));

/** The long table where dishes are tasted, with woven covers for lamps over it. */
export const tablePieces = ({ site, slips }: House) => {
  const { d, x, z } = site.table;
  const { high, w } = TABLE;
  const count = lampsOver(d);
  const back = z - d / 2;

  return [
    {
      d,
      w,
      build: (kit) => {
        shifted(kit, [x, 0, z], (own) => {
          top(own, d);
        });
        shifted(kit, [x, high, z - d / 2 + 0.44], cover);
      },
      key: "scale",
      x: x - w / 2,
      z: back,
    },
    {
      d,
      w,
      build: (kit) => {
        shifted(kit, [x, 0, z], ({ m }) => {
          m.box([0.14, 0.14, d], HOUSE.teak, { at: [0, 3.36, 0] });

          for (const end of [-1, 1]) {
            m.box([0.14, 3.4, 0.14], HOUSE.teakDark, {
              at: [0.86, 1.7, end * (d / 2 - 0.1)],
            });
            m.box([1, 0.12, 0.12], HOUSE.teakDark, {
              at: [0.44, 3.36, end * (d / 2 - 0.1)],
            });
          }
        });
      },
      key: "beam",
      x: x - w / 2,
      z: back,
    },
    ...Array.from({ length: count }, (_, at) => {
      const own = z + ((at + 0.5) / count - 0.5) * d;

      return {
        build: (kit) => {
          shifted(kit, [x, 0, own], lamp);
        },
        d: 1,
        key: `lamp:${at}`,
        w: 1,
        x: x - 0.5,
        z: own - 0.5,
      } satisfies Piece<HouseKit>;
    }),
    {
      build: (kit) => {
        shifted(kit, [slips.x, 0, slips.z], bills);
      },
      d: slips.d,
      key: "slips",
      w: slips.w,
      x: slips.x - slips.w / 2,
      z: slips.z - slips.d / 2,
    },
  ] satisfies readonly Piece<HouseKit>[];
};
