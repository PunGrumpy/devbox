import { seedOf } from "@/world/engine/motion";
import type { Account, Vec2, Vec3 } from "@/world/engine/types";
import { FONTS } from "@/world/market/fonts";
import type { MarketKit } from "@/world/market/kit";
import { breathes, chases, isByDay, spins, wags } from "@/world/market/motions";
import { drinkInk, MARKET } from "@/world/market/palette";
import type { Tarp } from "@/world/market/palette";
import { FLOOR } from "@/world/market/site";
import { WORDS } from "@/world/market/words";
import { appInk } from "@/world/town/apps";
import { under } from "@/world/town/blocks";
import { mix, shade } from "@/world/town/ink";
import { chance } from "@/world/town/kit";
import type { Piece } from "@/world/town/kit";
import { SEAT } from "@/world/town/lots";
import type { Bench, Lot, Patch } from "@/world/town/plan";

const { PI } = Math;
const FRONT = 2.62;
const BACK = 2.02;
const JAR = { high: 0.56, radius: 0.175 };
const MOST_JARS = 6;
const SIGN = { high: 0.86, lift: 0.66 };

/** A lot with the cloth of its machine. */
export interface Covered extends Lot {
  readonly tarp: Tarp;
}

const jar = ({ m }: MarketKit, [x, y, z]: Vec3, account: Account) => {
  const { high, radius } = JAR;
  const ink = drinkInk(account.app);

  if (account.isSignedOut) {
    m.group({ at: [x, y + radius, z + 0.06], turn: [0, 0.5, PI / 2] }, () => {
      m.cyl(radius, high * 0.9, 0xb9_c6_d8, { glow: 0.05 });
      m.cyl(radius * 0.8, 0.02, 0x4d_58_73, { at: [0, high * 0.45, 0] });
    });

    return;
  }

  const level = account.left === null ? 0 : Math.max(0.03, account.left / 100);
  const full = (high - 0.02) * level;

  m.cyl(radius * 1.04, 0.05, 0xd8_dd_e8, { at: [x, y + 0.03, z] });

  if (level > 0) {
    m.cyl(radius, full, ink, {
      at: [x, y + 0.055 + full / 2, z],
      glow: 0.5,
      top: mix(ink, 0xff_ff_ff, 0.35),
    });
  }

  if (level < 0.98) {
    m.cyl(radius * 0.985, high * (1 - level), MARKET.glass, {
      at: [x, y + 0.045 + high * level + (high * (1 - level)) / 2, z],
      glow: 0.1,
    });
  }

  m.lathe(
    [
      [radius * 1.06, 0],
      [radius * 1.06, 0.05],
      [radius * 0.4, 0.1],
      [0.04, 0.1],
      [0.04, 0.15],
      [0, 0.15],
    ],
    10,
    0xc9_ce_d9,
    { at: [x, y + high + 0.04, z], isFlat: true, isOpen: true }
  );
  m.box([0.04, 0.05, 0.1], 0x3a_41_57, {
    at: [x, y + 0.11, z + radius + 0.03],
  });
};

const floorOf = (
  { blot, m }: MarketKit,
  { d, room, tarp, w, x, z }: Covered
) => {
  const middle = x + w / 2;
  const slat = 0xc9_95_60;
  const feet = Math.round(w / 1.1);
  const planks = Math.round(w / 0.56);
  const seed = Math.round(seedOf(room.name) * 100);

  blot([middle, z + d / 2], [w + 0.35, d + 0.35], 0.55);
  m.box([w, FLOOR, d], 0x4a_2f_22, {
    at: [middle, FLOOR / 2, z + d / 2],
    isOpen: true,
    top: shade(tarp.floor, 0.72),
  });
  m.box([w + 0.06, 0.06, 0.05], slat, { at: [middle, FLOOR - 0.03, z + d] });
  m.box([w + 0.06, 0.05, 0.04], shade(slat, 0.8), {
    at: [middle, 0.03, z + d],
  });

  for (const side of [x, x + w]) {
    m.box([0.05, 0.06, d], slat, { at: [side, FLOOR - 0.03, z + d / 2] });
  }

  for (let index = 0; index <= feet; index += 1) {
    m.box([0.16, 0.1, 0.05], shade(slat, 0.86), {
      at: [x + 0.1 + (index * (w - 0.2)) / feet, 0.09, z + d - 0.005],
    });
  }

  for (let index = 0; index < planks; index += 1) {
    const from = x + 0.05 + (index * (w - 0.1)) / planks;
    const to = from + (w - 0.1) / planks - 0.035;
    const y = FLOOR + 0.004;

    m.face(
      [
        [from, y, z + d - 0.05],
        [to, y, z + d - 0.05],
        [to, y, z + 0.05],
        [from, y, z + 0.05],
      ],
      shade(tarp.floor, 0.93 + chance(index + seed) * 0.14)
    );
  }
};

const roofOf = (
  { m }: MarketKit,
  { tarp, w, x }: Covered,
  { back, front }: { readonly back: number; readonly front: number }
) => {
  const middle = x + w / 2;
  const wall = shade(tarp.stripe, 0.68);
  const strips = Math.max(6, Math.round(w / 0.42));
  const wide = w + 0.32;
  const edge = front + 0.26;
  const top = FRONT + 0.07;

  const paint = (index: number) => (index % 2 === 0 ? tarp.stripe : tarp.plain);

  for (const side of [x + 0.08, x + w - 0.08]) {
    m.bar([side, 0, back], [side, BACK, back], 0.05, MARKET.steel, {
      sides: 6,
    });
    m.bar([side, 0, front], [side, FRONT, front], 0.05, MARKET.steel, {
      sides: 6,
    });
    m.bar([side, BACK, back], [side, FRONT, front], 0.035, MARKET.steel);
  }

  m.bar([x, FRONT, front], [x + w, FRONT, front], 0.045, MARKET.steel, {
    sides: 6,
  });
  m.box([w - 0.1, 1.85, 0.06], wall, {
    at: [middle, FLOOR + 0.95, back - 0.02],
  });

  for (let index = 0; index < Math.floor(w / 0.5); index += 1) {
    m.box([0.05, 1.85, 0.03], shade(wall, 0.85), {
      at: [x + 0.3 + index * 0.5, FLOOR + 0.95, back + 0.025],
    });
  }

  m.cloth(
    [strips, 4],
    (across, down) => [
      x - 0.16 + across * wide,
      BACK +
        0.07 +
        (FRONT - BACK) * down -
        0.16 *
          Math.sin(PI * down) *
          (0.5 + 0.5 * Math.abs(Math.sin(across * PI * Math.round(w / 2)))),
      back - 0.24 + down * (front - back + 0.5),
    ],
    paint
  );

  for (let index = 0; index < strips; index += 1) {
    const from = x - 0.16 + (index * wide) / strips;
    const to = from + wide / strips;
    const half = (from + to) / 2;

    m.face(
      [
        [from, top - 0.2, edge + 0.03],
        [half, top - 0.33, edge + 0.045],
        [to, top - 0.2, edge + 0.03],
        [to, top, edge],
        [from, top, edge],
      ],
      shade(paint(index), 0.96),
      { glow: 0.06 }
    );
    m.face(
      [
        [to, top - 0.2, edge + 0.025],
        [half, top - 0.33, edge + 0.04],
        [from, top - 0.2, edge + 0.025],
        [from, top, edge - 0.005],
        [to, top, edge - 0.005],
      ],
      shade(paint(index), 0.7)
    );
  }
};

const jarsOn = (
  kit: MarketKit,
  accounts: readonly Account[],
  [middle, y, z]: Vec3,
  wide: number
) => {
  const { atlas, m } = kit;
  const shown = accounts.slice(0, MOST_JARS);
  const more = accounts.length - shown.length;
  const count = shown.length + Number(more > 0);
  const step = Math.min(0.62, (wide - 1.1) / Math.max(1, count));
  const from = middle - 0.32 - ((count - 1) / 2) * step;

  for (const [index, account] of shown.entries()) {
    jar(kit, [from + index * step, y, z], account);
  }

  if (more > 0) {
    const print = atlas.card("more", `+${more}`, {
      back: "#fff1d6",
      font: FONTS.hand,
      high: 110,
      ink: "#1f2438",
      size: 74,
      wide: 130,
    });

    m.group(
      { at: [from + shown.length * step, y + 0.2, z], turn: [-0.2, 0, 0] },
      () => {
        m.box([0.44, 0.38, 0.03], MARKET.cream, { bevel: 0.01 });
        m.sign(0.41, 0.35, print, { at: [0, 0, 0.017], glow: 0.35 });
      }
    );
  }
};

const chaser = ({ m, mover }: MarketKit, at: Vec3) => {
  mover(chases, at, () => {
    m.cyl(0.012, 0.42, MARKET.steel, { at: [0, 0.21, 0], sides: 4 });
    m.box([0.07, 0.07, 0.07], 0x3b_41_60, { at: [0, 0.42, 0] });

    for (const side of [-1, 1]) {
      const ribbon = [
        [side * 0.2, 0.44, 0],
        [side * 0.32, 0.45, 0],
        [side * 0.36, 0.2, 0.08 * side],
        [side * 0.26, 0.17, 0.1 * side],
      ] satisfies readonly Vec3[];

      m.bar([0, 0.44, 0], [side * 0.3, 0.45, 0], 0.008, MARKET.steel, {
        sides: 3,
      });
      m.face(ribbon, 0xff_d2_3f, { glow: 0.2 });
      m.face(ribbon.toReversed(), 0xff_d2_3f, { glow: 0.2 });
    }
  });
};

const counterOf = (kit: MarketKit, lot: Covered, front: number) => {
  const { lamp, m } = kit;
  const { room, tarp, w, x, z } = lot;
  const middle = x + w / 2;
  const at = z + lot.counter - 0.77;
  const wide = w - 0.75;
  const top = FLOOR + 0.74;
  const lights = Math.ceil(w / 1.3);

  m.box([wide, 0.07, 0.72], MARKET.woodPale, {
    at: [middle, top, at],
    bevel: 0.02,
  });
  m.box([wide - 0.08, 0.62, 0.62], shade(tarp.stripe, 0.78), {
    at: [middle, FLOOR + 0.36, at],
    front: shade(tarp.stripe, 0.9),
  });

  for (let index = 0; index < Math.floor(wide / 0.4); index += 1) {
    m.box([0.05, 0.6, 0.02], tarp.plain, {
      at: [middle - wide / 2 + 0.24 + index * 0.4, FLOOR + 0.36, at + 0.32],
    });
  }

  for (const side of [-0.22, 0.22]) {
    m.box([Math.min(2.4, w * 0.4), 0.05, 0.05], MARKET.tube, {
      at: [middle + w * side, FRONT - 0.22, front - 0.12],
      glow: 1,
    });
  }

  for (let index = 0; index < lights; index += 1) {
    lamp([x + (index + 0.5) * (w / lights), z + 1.5], 2, 0xff_c6_8c, 0.36);
  }

  jarsOn(kit, room.accounts, [middle, top + 0.035, at + 0.04], wide);
};

const tillOf = (kit: MarketKit, [x, z]: Vec2) => {
  const { atlas, m } = kit;
  const top = FLOOR + 0.78;

  chaser(kit, [x, top, z + 0.02]);
  m.group({ at: [x - 0.32, top, z + 0.2], turn: [-0.15, 0, 0] }, () => {
    m.sign(0.3, 0.39, atlas.scan(), { at: [0, 0.2, 0.012], glow: 0.35 });
    m.box([0.33, 0.42, 0.02], MARKET.white, { at: [0, 0.2, 0] });
  });
};

const wallOf = ({ atlas, m }: MarketKit, { x }: Lot, back: number) => {
  const card = atlas.card("credit", WORDS.noCredit, {
    back: "#ffe34d",
    font: FONTS.hand,
    high: 150,
    ink: "#1f2438",
    size: 74,
    under: WORDS.noCreditWhy,
    wide: 230,
  });

  m.sign(0.66, 0.43, card, {
    at: [x + 0.72, 1.62, back + 0.05],
    glow: 0.35,
    turn: [0, 0, 0.05],
  });
};

const goodOf = ({ basket, m }: MarketKit, [from, back]: Vec2, kind: number) => {
  if (kind < 0.4) {
    basket([from, 1.45, back + 0.24], kind < 0.2 ? 0x35_a0_6b : 0x3d_7f_d6);
  } else if (kind < 0.75) {
    m.bar([from, 1.95, back + 0.2], [from, 1.6, back + 0.2], 0.01, MARKET.ink, {
      sides: 3,
    });
    m.ball(0.15, kind < 0.6 ? 0xff_b5_3f : 0x67_c1_b0, {
      at: [from, 1.48, back + 0.2],
      glow: 0.12,
      rings: 5,
      scale: [1, 1.2, 1],
      sides: 7,
    });
  }
};

const goodPieces = ({ room, w, x, z }: Lot, keyOf: (part: string) => string) =>
  Array.from({ length: Math.ceil((w - 2) / 0.75) }, (_, index) => {
    const from = x + 1.5 + index * 0.75;

    return {
      z,
      build: (kit) => {
        goodOf(kit, [from, z + 0.12], chance(index * 9 + seedOf(room.name)));
      },
      d: 1,
      key: keyOf(`good:${index}`),
      w: 1,
      x: from,
    } satisfies Piece<MarketKit>;
  });

const lunchOn = ({ m }: MarketKit, [x, y, z]: Vec3, kind: number) => {
  if (kind === 0) {
    m.lathe(
      [
        [0.05, 0],
        [0.09, 0],
        [0.09, 0.07],
        [0.05, 0.07],
      ],
      9,
      0xe9_cf_94,
      { at: [x, y + 0.04, z + 0.12], isFlat: true, isOpen: true }
    );
  } else if (kind === 1) {
    m.cyl(0.05, 0.13, 0xe8_f0_f5, {
      at: [x, y + 0.1, z - 0.12],
      end: 0.06,
      sides: 7,
      top: 0xff_9a_3f,
    });
    m.bar(
      [x, y + 0.12, z - 0.12],
      [x + 0.04, y + 0.27, z - 0.1],
      0.01,
      0x3f_a4_6a,
      { sides: 3 }
    );
  } else if (kind === 2) {
    m.box([0.15, 0.05, 0.2], 0xf4_ea_d2, {
      at: [x, y + 0.06, z + 0.05],
      turn: [0, 0.3, 0],
    });
  }
};

const benchOf = (kit: MarketKit, { host, w, x, z }: Bench, seed: number) => {
  const { atlas, blot, m } = kit;
  const ink = host === null ? 0x6b_73_90 : appInk(host);
  const top = FLOOR + 0.36;
  const folds = Math.max(2, Math.round(w / 0.24));
  const seats = Math.round((w + 0.1) / SEAT);

  blot([x, z], [w + 0.2, 0.8], 0.65, FLOOR);
  m.box([w, 0.07, 0.62], MARKET.woodPale, {
    at: [x, top, z],
    bevel: 0.02,
    top: 0xe2_b6_79,
  });

  for (let index = 0; index < folds; index += 1) {
    const from = x - w / 2 + (index * w) / folds;
    const to = from + w / folds;
    const half = (from + to) / 2;

    m.face(
      [
        [from, FLOOR + 0.1, z + 0.33],
        [half, FLOOR + 0.05, z + 0.37],
        [half, top - 0.02, z + 0.335],
        [from, top - 0.02, z + 0.32],
      ],
      shade(ink, 1.06)
    );
    m.face(
      [
        [half, FLOOR + 0.05, z + 0.37],
        [to, FLOOR + 0.1, z + 0.33],
        [to, top - 0.02, z + 0.32],
        [half, top - 0.02, z + 0.335],
      ],
      shade(ink, 0.86)
    );
  }

  for (const side of [-1, 1]) {
    m.box([0.02, 0.3, 0.6], shade(ink, 0.9), {
      at: [x + side * (w / 2 - 0.01), FLOOR + 0.2, z],
    });
  }

  if (host !== null) {
    m.group({ at: [x - w / 2 + 0.3, FLOOR + 0.2, z + 0.38] }, () => {
      m.box([0.34, 0.34, 0.03], MARKET.cream, { bevel: 0.02 });
      m.sign(0.3, 0.3, atlas.plate(host), { at: [0, 0, 0.017], glow: 0.35 });
    });
  }

  for (let index = 1; index < seats; index += 1) {
    lunchOn(
      kit,
      [x + (index - seats / 2) * SEAT - 0.13, top, z],
      Math.floor(chance(index * 3 + seed) * 4)
    );
  }
};

const STRAW = [0x8d_6b_c0, 0xe7_dc_c0, 0x3f_9b_77, 0xe7_dc_c0].map((ink) =>
  mix(ink, shade(ink, 0.8), 0.5)
);

const matOf = ({ m }: MarketKit, { d, w, x, z }: Patch) => {
  const count = Math.max(6, Math.round(w / 0.2));
  const y = FLOOR + 0.026;

  for (let index = 0; index < count; index += 1) {
    const from = x - w / 2 + (index * w) / count;
    const to = from + w / count;

    m.face(
      [
        [from, y, z + d / 2],
        [to, y, z + d / 2],
        [to, y, z - d / 2],
        [from, y, z - d / 2],
      ],
      STRAW[index % STRAW.length] ?? MARKET.cream
    );
  }

  for (const side of [-1, 1]) {
    m.box([w, 0.03, 0.06], 0x4a_3b_70, {
      at: [x, FLOOR + 0.016, z + side * (d / 2)],
    });
  }
};

const fanOf = ({ m, mover }: MarketKit, [x, y, z]: Vec3, turn: number) => {
  m.group({ at: [x, y, z], turn: [0, turn, 0] }, () => {
    m.cyl(0.2, 0.05, 0x3b_41_60, { at: [0, 0.03, 0] });
    m.cyl(0.025, 1.1, MARKET.steel, { at: [0, 0.58, 0], sides: 6 });
    m.group({ at: [0, 1.2, 0] }, () => {
      m.cyl(0.08, 0.2, 0x2f_8f_83, {
        at: [0, 0, -0.06],
        sides: 8,
        turn: [PI / 2, 0, 0],
      });

      m.lathe(
        [
          [0.292, -0.02],
          [0.326, 0],
          [0.292, 0.02],
        ],
        14,
        0xdf_e5_ef,
        { at: [0, 0, 0.1], isOpen: true, turn: [PI / 2, 0, 0] }
      );

      for (let index = 0; index < 8; index += 1) {
        const angle = (index / 8) * PI * 2;

        m.bar(
          [Math.cos(angle) * 0.31, Math.sin(angle) * 0.31, 0.1],
          [0, 0, 0.16],
          0.007,
          0xc3_cb_db,
          { sides: 3 }
        );
      }
    });
  });

  mover(
    spins(turn),
    [x + Math.sin(turn) * 0.09, y + 1.2, z + Math.cos(turn) * 0.09],
    () => {
      for (let index = 0; index < 3; index += 1) {
        m.group({ turn: [0, 0, (index / 3) * PI * 2] }, () => {
          const blade = [
            [-0.03, 0.03, 0.02],
            [0.05, 0.03, -0.02],
            [0.13, 0.24, -0.02],
            [-0.04, 0.27, 0.03],
          ] satisfies readonly Vec3[];

          m.face(blade, 0x7f_e0_d0);
          m.face(blade.toReversed(), 0x5b_bc_ae);
        });
      }
    }
  );
};

const morningOf = ({ blot, m, mover }: MarketKit, { d, w, x, z }: Lot) => {
  const at = [x + 1.72, 0, z + d + 0.42] satisfies Vec3;

  blot([at[0], at[2]], [1, 0.7], 0.35);
  mover(isByDay, at, () => {
    for (const [right, up, front, turn] of [
      [-0.2, 0.13, 0, 0.2],
      [0.24, 0.13, 0.06, -0.3],
      [0.02, 0.36, 0.02, 0.6],
    ] as const) {
      m.box([0.42, 0.25, 0.34], 0xe4_f3_fb, {
        at: [right, up, front],
        bevel: 0.09,
        turn: [0, turn, 0],
      });
      m.box([0.1, 0.07, 0.1], MARKET.bluePlastic, {
        at: [right, up + 0.15, front],
        bevel: 0.02,
        turn: [0, turn, 0],
      });
    }
  });
  mover(isByDay, [x + w - 1.05, 0, z + d + 0.5], () => {
    m.bar([0, 0.02, 0], [-0.15, 1.5, -0.44], 0.022, MARKET.woodPale);
    m.lathe(
      [
        [0.17, 0],
        [0.14, 0.12],
        [0.04, 0.36],
      ],
      7,
      0xc9_a1_4a,
      { at: [0.01, 0, -0.02], isFlat: true }
    );
  });
};

const HIGH = 2.35;

const postsOf = (
  { m, strung }: MarketKit,
  { d, w, x, z }: Lot,
  front: number
) => {
  const end = z + d - 0.16;

  for (const [side, inner] of [
    [x + 0.1, x + 0.08],
    [x + w - 0.1, x + w - 0.08],
  ] as const) {
    m.bar([side, 0, end], [side, HIGH, end], 0.045, 0xb9_a4_5a, { sides: 6 });

    for (let index = 1; index < 5; index += 1) {
      m.cyl(0.055, 0.03, 0x93_80_3f, {
        at: [side, index * 0.46, end],
        sides: 6,
      });
    }

    strung([inner, FRONT, front], [side, HIGH, end], { sag: 0.16 });
  }
};

const lightPieces = (
  { d, w, x, z }: Lot,
  front: number,
  keyOf: (part: string) => string
) => {
  const deep = z + d - 0.16 - front;
  const rows = Math.max(1, Math.round(deep / 2.6));

  return Array.from({ length: rows }, (_, row) => {
    const part = (row + 1) / (rows + 0.35);
    const at = front + deep * part;
    const y = FRONT + (HIGH - FRONT) * part;

    return {
      w,
      x,
      build: ({ strung }) => {
        strung([x + 0.09, y, at], [x + w - 0.09, y, at], {
          every: 0.95,
          sag: 0.24,
        });
      },
      d: 1,
      key: keyOf(`lights:${row}`),
      z: at,
    } satisfies Piece<MarketKit>;
  });
};

const buildRoof = (kit: MarketKit, lot: Covered) => {
  const { counter, w, x, z } = lot;
  const front = z + counter + 0.1;
  const back = z + 0.12;

  roofOf(kit, lot, { back, front });
  counterOf(kit, lot, front);
  wallOf(kit, lot, back);
  fanOf(kit, [x + w - 0.32, FLOOR, front + 0.45], -0.6);
};

const buildSign = (
  kit: MarketKit,
  { room, tarp, w }: Covered,
  [middle, front]: Vec2
) => {
  const { m, machineSign } = kit;

  machineSign(room.name, tarp, {
    at: [middle, FRONT + SIGN.lift, front + 0.1],
    high: SIGN.high,
    isLit: true,
    most: w - 0.2,
  });

  for (const side of [-0.9, 0.9]) {
    m.bar(
      [middle + side, FRONT, front],
      [middle + side, FRONT + 0.3, front + 0.04],
      0.03,
      MARKET.steel,
      { sides: 4 }
    );
  }
};

const buildFront = (kit: MarketKit, lot: Lot) => {
  const { cooler, letters, stools } = kit;
  const { at, d, room, w, x, z } = lot;
  const isEven = seedOf(room.name) < 0.5;

  cooler([x + 0.62, z + d + 0.36], isEven ? 0x25_99_7a : 0x2a_6f_cb, 0.12);
  stools(
    [x + w - 0.5, z + d + 0.34],
    isEven ? 3 : 4,
    isEven ? MARKET.bluePlastic : MARKET.greenPlastic
  );
  morningOf(kit, lot);
  letters(
    `${WORDS.lot} ${at + 1}`,
    [x + w / 2 + 0.3, 0.012, z + d + 0.42],
    0.6,
    MARKET.line
  );
};

/** The cat of the market, asleep, with a tail that is not. */
export const buildCat = ({ m, mover }: MarketKit, at: Vec3, turn: number) => {
  const fur = 0xf2_f0_ea;
  const dark = 0x3a_35_40;

  mover(breathes(turn), at, () => {
    m.ball(1, fur, {
      at: [0, 0.13, 0],
      paint: (up, round) =>
        round > 0.55 && round < 0.85 && up > 0.4 ? dark : fur,
      scale: [0.36, 0.16, 0.23],
      sides: 14,
    });
    m.group({ at: [0.27, 0.17, 0.12] }, () => {
      m.ball(1, fur, {
        paint: (_, round) => (round > 0.4 && round < 0.8 ? dark : fur),
        rings: 7,
        scale: [0.15, 0.13, 0.14],
        sides: 10,
      });

      for (const side of [-1, 1]) {
        m.lathe(
          [
            [0.05, 0],
            [0, 0.09],
          ],
          4,
          side > 0 ? dark : fur,
          { at: [side * 0.08, 0.09, 0], isFlat: true, isOpen: true }
        );
        m.box([0.05, 0.012, 0.012], MARKET.dark, {
          at: [side * 0.055, 0.015, 0.137],
        });
      }

      m.ball(0.016, 0xc9_8d_5a, {
        at: [0, -0.02, 0.143],
        rings: 3,
        sides: 4,
      });
    });
  });

  mover(
    wags(turn),
    [
      at[0] - 0.34 * Math.cos(turn) + 0.05 * Math.sin(turn),
      at[1] + 0.07,
      at[2] + 0.34 * Math.sin(turn) + 0.05 * Math.cos(turn),
    ],
    () => {
      m.bar([0, 0, 0], [0.16, 0.02, 0.05], 0.036, dark, { sides: 6 });
      m.bar([0.16, 0.02, 0.05], [0.28, 0.03, 0.13], 0.032, dark, { sides: 6 });
      m.ball(0.034, fur, { at: [0.29, 0.03, 0.14], rings: 4, sides: 6 });
    }
  );
};

const buildShut = (kit: MarketKit, lot: Covered) => {
  const { atlas, blot, m, machineSign, stoolUpsideDown } = kit;
  const x = lot.x + lot.w / 2;
  const z = lot.z + lot.d / 2 + 0.1;
  const cloth = MARKET.canvas;
  const cord = 0xd9_c7_9a;

  blot([x, z], [2.9, 2], 0.7);
  m.box([2.5, 1.05, 1.55], cloth, {
    at: [x, 0.56, z],
    bevel: 0.16,
    top: shade(cloth, 1.12),
  });
  m.box([2.62, 0.2, 1.67], shade(cloth, 0.8), {
    at: [x, 0.1, z],
    bevel: 0.06,
  });

  for (const off of [-0.75, 0.05, 0.8]) {
    m.box([0.045, 1.1, 1.6], cord, {
      at: [x + off, 0.57, z],
      turn: [0, 0.05 * off, 0],
    });
  }

  m.box([2.55, 0.045, 1.6], cord, { at: [x, 0.66, z] });
  stoolUpsideDown([x - 0.8, 1.55, z - 0.3], MARKET.bluePlastic);
  stoolUpsideDown([x - 0.25, 1.55, z - 0.42], MARKET.greenPlastic);

  const print = atlas.card("shut", WORDS.shut, {
    back: "#d9d2bf",
    font: FONTS.hand,
    high: 130,
    ink: "#3a3a44",
    line: "#3a3a44",
    size: 74,
    wide: 300,
  });

  m.group({ at: [x + 0.1, 0.62, z + 0.83], turn: [-0.05, 0, -0.05] }, () => {
    m.box([0.98, 0.45, 0.03], 0xd9_d2_bf);
    m.sign(0.94, 0.41, print, { at: [0, 0, 0.018] });
  });

  for (const side of [-0.98, 0.98]) {
    m.bar(
      [x + side, 0, z - 0.86],
      [x + side, 1.62, z - 0.86],
      0.035,
      MARKET.steelDark
    );
  }

  machineSign(lot.room.name, lot.tarp, {
    at: [x, 1.82, z - 0.84],
    high: 0.52,
    isLit: false,
    most: 2.5,
  });
  buildCat(kit, [x + 0.62, 1.12, z + 0.1], -0.5);
};

const buildBare = (
  { atlas, blot, m, machineSign }: MarketKit,
  lot: Covered
) => {
  const x = lot.x + lot.w / 2;
  const z = lot.z + lot.d / 2;

  m.group({ at: [x - 0.5, 0, z - 0.35], turn: [0, 0.2, 0] }, () => {
    m.box([1.3, 0.05, 0.08], MARKET.steelDark, { at: [0, 0.04, 0] });
    m.box([1.3, 0.72, 0.06], 0x8b_93_aa, {
      at: [0, 0.4, 0],
      bevel: 0.02,
      turn: [-0.18, 0, 0],
    });
  });
  blot([x - 0.5, z - 0.3], [1.5, 0.5], 0.5);

  for (const side of [-0.75, 0.75]) {
    m.bar(
      [x + side, 0, z - 0.6],
      [x + side, 1.5, z - 0.6],
      0.035,
      MARKET.steelDark
    );
  }

  machineSign(lot.room.name, lot.tarp, {
    at: [x, 1.55, z - 0.58],
    high: 0.52,
    isLit: false,
    most: 2.5,
  });

  const print = atlas.card("empty", WORDS.emptyLot, {
    back: "#d9d2bf",
    font: FONTS.hand,
    high: 110,
    ink: "#3a3a44",
    size: 62,
    wide: 260,
  });

  m.group({ at: [x + 0.55, 0.3, z + 0.35], turn: [-0.25, -0.15, 0] }, () => {
    m.box([0.78, 0.36, 0.03], 0xd9_d2_bf);
    m.sign(0.74, 0.31, print, { at: [0, 0, 0.018] });
    m.box([0.05, 0.36, 0.3], MARKET.woodDark, { at: [0, -0.06, -0.14] });
  });
};

const benchPieces = (
  { benches, room }: Lot,
  keyOf: (part: string) => string
) => {
  const had = new Map<string | null, number>();

  return benches.map((bench) => {
    const { host, w, x, z } = bench;
    const own = had.get(host) ?? 0;

    had.set(host, own + 1);

    return {
      ...under(keyOf(`bench:${host ?? ""}:${own}`), { d: 1, w, x, z }),
      build: (kit) => {
        benchOf(kit, bench, own * 11 + seedOf(room.name));
      },
    } satisfies Piece<MarketKit>;
  });
};

/** The lot of one machine, in the pieces that keep their shape while the lot gets larger or smaller. */
export const lotPieces = (lot: Covered) => {
  const { counter, d, mat, room, standing, w, x, z } = lot;
  const front = z + counter + 0.1;
  const keyOf = (part: string) => `lot:${room.name}/${part}`;

  if (standing !== "open") {
    return [
      {
        d,
        w,
        x,
        z,
        build: (kit) => {
          if (standing === "off") {
            buildShut(kit, lot);
          } else {
            buildBare(kit, lot);
          }
        },
        key: keyOf(standing),
      },
    ] satisfies readonly Piece<MarketKit>[];
  }

  return [
    {
      d,
      w,
      x,
      z,
      build: (kit) => {
        floorOf(kit, lot);
      },
      key: keyOf("floor"),
    },
    {
      w,
      x,
      z,
      build: (kit) => {
        buildRoof(kit, lot);
      },
      d: counter,
      key: keyOf("roof"),
    },
    {
      w,
      x,
      build: (kit) => {
        postsOf(kit, lot, front);
      },
      d: d - counter,
      key: keyOf("posts"),
      z: z + counter,
    },
    {
      build: (kit) => {
        buildSign(kit, lot, [x + w / 2, front]);
      },
      d: 1,
      key: keyOf("sign"),
      w: 1,
      x: x + w / 2,
      z: front,
    },
    {
      build: (kit) => {
        tillOf(kit, [x + w - 0.675, z + counter - 0.77]);
      },
      d: 1,
      key: keyOf("till"),
      w: 1,
      x: x + w - 1,
      z: z + counter - 1,
    },
    ...goodPieces(lot, keyOf),
    ...lightPieces(lot, front, keyOf),
    ...benchPieces(lot, keyOf),
    ...(mat === null
      ? []
      : [
          {
            ...under(keyOf("mat"), mat),
            build: (kit) => {
              matOf(kit, mat);
            },
          } satisfies Piece<MarketKit>,
        ]),
    {
      w,
      x,
      build: (kit) => {
        buildFront(kit, lot);
      },
      d: 1,
      key: keyOf("front"),
      z: z + d,
    },
  ] satisfies readonly Piece<MarketKit>[];
};
