import type { Vec2, Vec3 } from "@/world/engine/types";
import type { MarketKit } from "@/world/market/kit";
import { breathes, weighs } from "@/world/market/motions";
import { MARKET, TARPS } from "@/world/market/palette";
import { DEEP, gateOf, ROAD, TIERS } from "@/world/market/site";
import { buildCat } from "@/world/market/stall";
import { WORDS } from "@/world/market/words";
import { under } from "@/world/town/blocks";
import { mix, shade } from "@/world/town/ink";
import { chance } from "@/world/town/kit";
import type { Piece } from "@/world/town/kit";
import type { Ground, Patch, Rack } from "@/world/town/plan";

const { PI } = Math;
const RAIL = 0x4b_58_7c;

const shelfOf = (
  { m }: MarketKit,
  { w, x, z }: Rack,
  tiers: readonly (readonly [number, number])[],
  { deep, ink, lip }: { deep: number; ink: number; lip: number }
) => {
  for (const [y, off] of tiers) {
    m.box([w, 0.06, deep], ink, { at: [x, y - 0.06, z + off], bevel: 0.015 });
    m.box([w, 0.08, 0.03], lip, {
      at: [x, y - 0.015, z + off + deep / 2],
    });
  }
};

/** The shelves of the Board: "work comes in". */
export const buildBoard = (kit: MarketKit, rack: Rack) => {
  const { atlas, blot, halo, lamp, m } = kit;
  const { d, w, x, z } = rack;
  const wide = Math.min(w - 0.1, 2.3);

  blot([x, z], [w + 0.2, d], 0.65);
  shelfOf(kit, rack, TIERS.board, {
    deep: 0.58,
    ink: MARKET.woodPale,
    lip: MARKET.wood,
  });
  m.box([w, 0.1, 1.05], MARKET.woodDark, {
    at: [x, 0.09, z + 0.1],
    bevel: 0.02,
  });

  for (const side of [-1, 1]) {
    const at = x + side * (w / 2 - 0.05);

    m.box([0.09, 1.95, 0.1], MARKET.wood, {
      at: [at, 0.98, z - 0.38],
      bevel: 0.015,
    });
    m.box([0.08, 0.6, 0.08], MARKET.wood, { at: [at, 0.32, z + 0.58] });
    m.box([0.07, 0.07, 1], MARKET.wood, { at: [at, 0.52, z + 0.1] });
  }

  m.box([w - 0.1, 0.82, 0.05], MARKET.woodDark, { at: [x, 0.95, z - 0.4] });

  const print = atlas.card("board", WORDS.board, {
    back: "#0f7f6b",
    high: 140,
    ink: "#fff3cf",
    line: "#ffcb3d",
    size: 100,
    wide: 420,
  });

  m.group({ at: [x, 1.86, z - 0.32], turn: [-0.12, 0, 0] }, () => {
    m.box([wide, wide * 0.373, 0.1], MARKET.amber, { bevel: 0.03 });
    m.sign(wide * 0.94, wide * 0.313, print, { at: [0, 0, 0.056], glow: 0.8 });
  });
  halo([x, 1.86, z - 0.2], 2.8, 0xff_d2_8a, 0.2);
  lamp([x, z + 0.5], 2.3, 0xff_c2_7a, 0.75);

  m.group({ at: [x + w / 2 + 0.28, 0, z + 0.35] }, () => {
    m.cyl(0.03, 1.1, MARKET.steelDark, { at: [0, 0.55, 0], sides: 5 });
    m.cyl(0.18, 0.04, MARKET.steelDark, { at: [0, 0.02, 0], sides: 8 });
    m.lathe(
      [
        [0.07, -0.18],
        [0.09, 0],
        [0.22, 0.2],
      ],
      10,
      0xe8_e6_df,
      {
        at: [0, 1.16, 0.02],
        isFlat: true,
        isOpen: true,
        turn: [PI / 2 - 0.2, 0, 0],
      }
    );
    m.cyl(0.075, 0.06, MARKET.ink, {
      at: [0, 1.2, -0.18],
      sides: 8,
      turn: [PI / 2 - 0.2, 0, 0],
    });
  });
};

/** The shelves where a pull request waits. */
export const buildShelves = (kit: MarketKit, rack: Rack) => {
  const { atlas, blot, halo, lamp, m } = kit;
  const { d, w, x, z } = rack;
  const wide = Math.min(w - 0.1, 2.6);

  blot([x, z + 0.1], [w, d], 0.65);
  shelfOf(kit, rack, TIERS.shelves, {
    deep: 0.52,
    ink: MARKET.shelf,
    lip: MARKET.teal,
  });

  for (const side of [-1, 1]) {
    const at = x + side * (w / 2);

    m.box([0.08, 2.1, 0.08], RAIL, { at: [at, 1.05, z - 0.64], bevel: 0.01 });
    m.box([0.08, 0.6, 0.08], RAIL, { at: [at, 0.3, z + 0.64] });
    m.box([0.06, 0.06, 1.66], RAIL, {
      at: [at, 1.08, z],
      turn: [Math.atan2(1.02, 1.28), 0, 0],
    });
  }

  m.box([w, 1.1, 0.04], 0x37_42_6a, { at: [x, 1.1, z - 0.68] });

  const print = atlas.card("check", WORDS.check, {
    back: "#1b2f6b",
    high: 130,
    ink: "#ffffff",
    line: "#9fd8ff",
    size: 88,
    wide: 520,
  });

  m.group({ at: [x, 2.28, z - 0.6], turn: [-0.12, 0, 0] }, () => {
    m.box([wide, wide * 0.27, 0.1], 0x7f_c4_ff, { bevel: 0.03 });
    m.sign(wide * 0.94, wide * 0.235, print, {
      at: [0, 0, 0.056],
      glow: 0.85,
    });
  });
  halo([x, 2.28, z - 0.5], 3.4, 0xa9_cf_ff, 0.2);
  lamp([x, z + 0.6], 2.3, 0xcf_d9_ff, 0.6);
};

/** The scale by the gate that everybody trusts. */
export const buildScale = (
  { atlas, blot, lamp, m, mover }: MarketKit,
  { x, z }: Patch
) => {
  blot([x, z], [1.3, 1.1], 0.65);
  lamp([x, z + 0.55], 1.9, 0xff_d9_a0, 0.7);
  m.box([1.1, 0.42, 0.96], MARKET.woodDark, {
    at: [x, 0.21, z],
    bevel: 0.03,
    top: MARKET.woodPale,
  });
  m.group({ at: [x, 0.42, z] }, () => {
    m.lathe(
      [
        [0.42, 0],
        [0.42, 0.06],
        [0.34, 0.12],
        [0.4, 0.5],
        [0.42, 0.78],
        [0.3, 0.96],
        [0.1, 0.98],
        [0.08, 1.1],
      ],
      12,
      0x1f_a5_8c,
      { scale: [1, 1, 0.72] }
    );
    m.cyl(0.4, 0.05, 0xf0_ed_e2, {
      at: [0, 0.52, 0.29],
      sides: 20,
      turn: [PI / 2, 0, 0],
    });
    m.sign(0.74, 0.74, atlas.dial(), { at: [0, 0.52, 0.322], glow: 0.3 });
    m.lathe(
      [
        [0.1, 1.08],
        [0.46, 1.14],
        [0.52, 1.24],
        [0.49, 1.24],
        [0.44, 1.17],
        [0, 1.15],
      ],
      14,
      0xb4_bf_d2,
      { isFlat: true, isOpen: true }
    );
  });
  mover(weighs, [x, 0.94, z + 0.34], () => {
    m.box([0.035, 0.3, 0.012], 0x1d_4f_a3, { at: [0, 0.12, 0] });
    m.cyl(0.035, 0.03, MARKET.ink, { sides: 8, turn: [PI / 2, 0, 0] });
  });
};

/** How high the slips of merged work hang, and how they fill the board. */
export const SLIP = { columns: 6, high: 0.27, rows: 4, top: 1.42, wide: 0.225 };

/** The board where the slips of merged work hang: "sent". */
export const buildSlips = (
  { atlas, blot, halo, lamp, m }: MarketKit,
  { w, x, z }: Patch
) => {
  blot([x, z], [w, 0.5], 0.5);

  for (const side of [-1, 1]) {
    m.box([0.08, 1.95, 0.08], MARKET.wood, {
      at: [x + side * (w / 2 - 0.04), 0.98, z],
      bevel: 0.015,
    });
    m.box([0.08, 0.07, 0.5], MARKET.woodDark, {
      at: [x + side * (w / 2 - 0.04), 0.035, z],
    });
  }

  m.box([w - 0.1, 1.2, 0.05], 0xc8_9a_64, { at: [x, 1.02, z - 0.02] });
  m.box([w - 0.02, 0.05, 0.07], MARKET.woodDark, { at: [x, 0.41, z] });

  const print = atlas.card("sent", WORDS.sent, {
    back: "#ffcb3d",
    high: 96,
    ink: "#1b2f6b",
    size: 74,
    wide: 420,
  });

  m.group({ at: [x, 1.8, z + 0.01], turn: [-0.08, 0, 0] }, () => {
    m.box([w, 0.38, 0.08], MARKET.yellow, { bevel: 0.02 });
    m.sign(w - 0.06, (w - 0.06) / print.ratio, print, {
      at: [0, 0, 0.044],
      glow: 0.7,
    });
  });
  halo([x, 1.8, z + 0.1], 2, 0xff_d2_8a, 0.18);
  lamp([x, z + 0.45], 1.7, 0xff_cf_8a, 0.6);
};

const POLE = 5.1;

const insulator = ({ m }: MarketKit, at: Vec3) => {
  m.lathe(
    [
      [0.05, 0],
      [0.075, 0.05],
      [0.045, 0.09],
      [0.06, 0.15],
    ],
    7,
    0x7d_5a_36,
    { at, isFlat: true }
  );
};

const buildPole = (kit: MarketKit, w: number) => {
  const { m } = kit;
  const x = w - 0.55;
  const z = 0.34;
  const grey = MARKET.concrete;

  m.box([0.26, POLE, 0.26], grey, { at: [x, POLE / 2, z], bevel: 0.03 });

  for (let index = 0; index < 9; index += 1) {
    m.box([0.09, 0.14, 0.02], MARKET.ink, {
      at: [x, 1 + index * 0.44, z + 0.131],
    });
  }

  for (const y of [4.82, 4.4]) {
    m.box([1.8, 0.1, 0.1], shade(grey, 0.9), { at: [x, y, z + 0.14] });

    for (const side of [-0.8, -0.35, 0.35, 0.8]) {
      insulator(kit, [x + side, y + 0.05, z + 0.14]);
    }
  }

  m.cyl(0.32, 0.72, 0x8c_95_a8, { at: [x - 0.5, 3.62, z + 0.16], sides: 12 });

  for (let index = 0; index < 6; index += 1) {
    const turn = index - 2.5;

    m.box([0.03, 0.5, 0.1], 0x76_7f_92, {
      at: [
        x - 0.5 + Math.sin(turn) * 0.34,
        3.6,
        z + 0.16 + Math.cos(turn) * 0.34,
      ],
      turn: [0, turn, 0],
    });
  }

  for (let ring = 0; ring < 7; ring += 1) {
    const radius = 0.17 + chance(ring) * 0.17;
    const y = 2.86 + (ring % 3) * 0.05;

    const at = (step: number) => {
      const angle = (step / 9) * PI * 2;

      return [
        x + 0.05 + Math.cos(angle) * radius,
        y + Math.sin(angle) * radius * 1.15,
        z + 0.18 + ring * 0.022,
      ] satisfies Vec3;
    };

    for (let step = 0; step < 9; step += 1) {
      m.bar(at(step), at(step + 1), 0.017, MARKET.black, { sides: 3 });
    }
  }

  m.box([0.3, 0.36, 0.14], 0xd3_d0_c6, { at: [x, 2.05, z + 0.2], bevel: 0.02 });
};

const buildGate = (kit: MarketKit, w: number, sign: string | null) => {
  const { atlas, halo, m } = kit;
  const { high, wide, x, y, z } = gateOf(w);
  const print = atlas.gate(sign ?? WORDS.market, sign === null);

  for (const side of [-1, 1]) {
    const at = x + side * (wide / 2 - 0.35);

    for (const off of [-0.13, 0.13]) {
      m.bar([at + off, 0, z], [at + off, y + high / 2, z], 0.04, MARKET.steel);
    }

    for (let index = 0; index < 7; index += 1) {
      m.bar(
        [at - 0.13, 0.4 + index * 0.5, z],
        [at + 0.13, 0.65 + index * 0.5, z],
        0.02,
        MARKET.steel,
        { sides: 3 }
      );
    }
  }

  m.group({ at: [x, y, z + 0.06], turn: [-0.1, 0, 0] }, () => {
    const count = Math.round(wide / 0.33);

    m.box([wide + 0.22, high + 0.22, 0.16], MARKET.yellow, { bevel: 0.05 });
    m.sign(wide, high, print, { at: [0, 0, 0.086], shine: 0.4 });

    for (const side of [-1, 1]) {
      for (let index = 0; index <= count; index += 1) {
        m.ball(0.05, index % 2 === 0 ? 0xff_ff_ff : MARKET.bulb, {
          at: [
            -wide / 2 - 0.03 + (index * (wide + 0.06)) / count,
            side * (high / 2 + 0.045),
            0.1,
          ],
          glow: 1,
          rings: 3,
          sides: 5,
        });
      }

      for (let index = 1; index < 4; index += 1) {
        m.ball(0.05, MARKET.bulb, {
          at: [side * (wide / 2 + 0.045), -high / 2 + (index * high) / 4, 0.1],
          glow: 1,
          rings: 3,
          sides: 5,
        });
      }
    }
  });
  halo([x, y, z + 0.2], wide * 1.35, 0xff_c0_70, 0.2);
};

const LOOSE = { every: 0.8, pool: 0 };

const buildCables = ({ m }: MarketKit, w: number) => {
  for (let index = 0; index < 9; index += 1) {
    m.hang(
      [w - 0.55, 3 + index * 0.06, 0.14],
      [-0.1, 3.3 + chance(index) * 0.5, 0.04 + (index % 3) * 0.04],
      {
        ink: MARKET.black,
        radius: 0.014,
        sag: 0.42 + chance(index + 4) * 0.38,
        steps: 9,
      }
    );
  }
};

/** What hangs over the back of a market that is `w` wide. A `sign` that a person chose stands for its name. */
export const overhead = (w: number, sign: string | null) => {
  const { wide, x, y, z } = gateOf(w);
  const from = x - wide / 2;
  const to = x + wide / 2;

  return [
    {
      build: (kit) => {
        buildPole(kit, w);
      },
      d: 1,
      key: "pole",
      w: 1,
      x: w - 1,
      z: 0,
    },
    {
      w,
      build: (kit) => {
        buildCables(kit, w);
      },
      d: 1,
      key: "cables",
      x: 0,
      z: 0,
    },
    {
      build: ({ m, strung }) => {
        strung([from, y + 0.3, z], [0.1, 3.1, 0.4], { ...LOOSE, sag: 0.2 });
        m.bar([0.1, 0, 0.4], [0.1, 3.15, 0.4], 0.045, 0xb9_a4_5a, { sides: 6 });
      },
      d: 1,
      key: "wire:in",
      w: from,
      x: 0,
      z: 0,
    },
    {
      build: ({ strung }) => {
        strung([to, y + 0.3, z], [w - 0.55, 4.9, 0.34], {
          ...LOOSE,
          sag: 0.35,
        });
      },
      d: 1,
      key: "wire:out",
      w: w - 0.55 - to,
      x: to,
      z: 0,
    },
    {
      ...under("gate", { d: 1, w: wide, x, z }),
      build: (kit) => {
        buildGate(kit, w, sign);
      },
    },
  ] satisfies readonly Piece<MarketKit>[];
};

const layer = (
  { m }: MarketKit,
  { d, w, x, z }: Patch,
  [top, foot]: readonly [number, number],
  ink: number,
  out: number
) => {
  m.box([w + out * 2, top - foot, d + out * 2], ink, {
    at: [x, (top + foot) / 2, z],
    bevel: 0.035,
    isOpen: true,
  });
};

const CROSSED = 5;
const SENT = 2.7;
const PUDDLE = 2.4;

const sentFrom = ({ bay }: Ground) => bay.x - bay.w / 2 - 0.25 - SENT;

const buildPaving = (kit: MarketKit, { d, w }: Ground) => {
  const { m, plant } = kit;
  const { bed, earth, lip, masonry } = MARKET;
  const kerbs = Math.round(w / 0.7);
  const paved = { d, w, x: w / 2, z: d / 2 } satisfies Patch;

  layer(kit, paved, [-0.002, -0.2], lip, 0.05);
  layer(kit, paved, [-0.2, DEEP + 0.16], bed, 0);
  layer(kit, paved, [DEEP + 0.16, DEEP], earth, 0.07);

  for (let row = 0; row < 3; row += 1) {
    for (let index = 0; index < Math.ceil((d - 0.3) / 0.52); index += 1) {
      const from = 0.12 + index * 0.52 + (row % 2) * 0.26;
      const to = Math.min(d - 0.05, from + 0.48);

      if (to - from > 0.1 && chance(index * 7 + row) > 0.12) {
        m.box(
          [0.03, 0.15, to - from],
          mix(bed, masonry, 0.45 + chance(index + row * 31) * 0.4),
          { at: [-0.012, -0.31 - row * 0.19, (from + to) / 2] }
        );
      }
    }
  }

  for (let index = 0; index < kerbs; index += 1) {
    m.box(
      [w / kerbs - 0.03, 0.44, 0.24],
      index % 2 === 0 ? MARKET.yellow : 0xf0_ec_e0,
      {
        at: [((index + 0.5) * w) / kerbs, ROAD + 0.2, d + 0.02],
        bevel: 0.05,
        isOpen: true,
      }
    );
  }

  plant([0.5, d - 0.42], 1.05);
};

const LINE = 0.09;

const stripe = (
  { m }: MarketKit,
  [x, z]: Vec2,
  [wide, deep]: Vec2,
  ink: number = MARKET.line
) => {
  const y = ROAD + 0.012;

  m.face(
    [
      [x, y, z + deep],
      [x + wide, y, z + deep],
      [x + wide, y, z],
      [x, y, z],
    ],
    ink
  );
};

const disc = (
  { m }: MarketKit,
  [x, z]: Vec2,
  { ink, radius, up }: { ink: number; radius: number; up: number }
) => {
  m.cyl(radius, 0.004, ink, {
    at: [x, ROAD + 0.012 + up, z],
    scale: [1, 1, 0.62],
    sides: 18,
    top: ink,
  });
};

const buildRoad = (kit: MarketKit, { d, road, w }: Ground) => {
  const { m } = kit;
  const { bed, earth, lip, masonry } = MARKET;
  const deep = road.z + road.d / 2;

  layer(kit, road, [ROAD - 0.002, ROAD - 0.2], lip, 0.05);
  layer(kit, road, [ROAD - 0.2, DEEP + 0.16], bed, 0);
  layer(kit, road, [DEEP + 0.16, DEEP], earth, 0.07);

  for (let index = 0; index < Math.ceil((w - 0.7) / 0.52); index += 1) {
    if (chance(index * 3) > 0.1) {
      m.box(
        [0.48, 0.15, 0.03],
        mix(bed, masonry, 0.4 + chance(index * 5) * 0.4),
        { at: [0.36 + index * 0.52, -0.66, deep + 0.012] }
      );
    }
  }

  for (let x = 0.4; x < w - 0.9; x += 1.5) {
    stripe(kit, [x, d + road.d - 0.3], [0.85, LINE], MARKET.crossing);
  }
};

const buildRamp = ({ m }: MarketKit, from: number, way: -1 | 1, z: number) => {
  for (const off of [-0.42, 0.42]) {
    m.group(
      {
        at: [from + way * 0.85, (ROAD + DEEP) / 2 + 0.02, z + off],
        turn: [0, 0, -way * Math.atan2(ROAD - DEEP, 1.7)],
      },
      () => {
        m.box([1.95, 0.07, 0.5], MARKET.woodPale, { bevel: 0.02 });
      }
    );
  }
};

const buildCrossing = (kit: MarketKit, { d, road }: Ground) => {
  const drain = [1.35, d + 1.2] as const;

  for (let index = 0; index < 5; index += 1) {
    stripe(
      kit,
      [2.6 + index * 0.46, d + 0.34],
      [0.26, road.d - 0.95],
      MARKET.crossing
    );
  }

  for (const [radius, part, up] of [
    [0.36, 0.35, 0],
    [0.29, 0.12, 0.003],
    [0.22, 0.35, 0.006],
  ] as const) {
    disc(kit, drain, { radius, up, ink: mix(MARKET.road, MARKET.ink, part) });
  }
};

const buildPuddle = (kit: MarketKit, x: number, d: number) => {
  disc(kit, [x, d + 1.5], { ink: MARKET.puddle, radius: 0.72, up: 0 });
  disc(kit, [x + 0.55, d + 1.62], {
    ink: MARKET.puddle,
    radius: 0.42,
    up: 0.001,
  });
  disc(kit, [x - 0.12, d + 1.42], {
    ink: MARKET.puddleLight,
    radius: 0.34,
    up: 0.004,
  });
};

const buildBay = (kit: MarketKit, { bay }: Ground) => {
  const from = bay.x - bay.w / 2;
  const to = bay.x + bay.w / 2;

  for (let index = 0; index * 0.46 < bay.w - 0.2; index += 1) {
    for (const z of [bay.z - 0.86, bay.z + 0.78]) {
      stripe(kit, [from + index * 0.46, z], [0.3, LINE]);
    }
  }

  for (let index = 0; index < 4; index += 1) {
    for (const x of [from - 0.09, to - 0.1]) {
      stripe(kit, [x, bay.z - 0.82 + index * 0.44], [LINE, 0.28]);
    }
  }
};

/** What the market stands on, and the road with all that is painted on it. */
export const street = (town: Ground) => {
  const { bay, d, road, w } = town;
  const left = sentFrom(town);
  const free = left - CROSSED;
  const puddle = CROSSED + free * 0.45;
  const along = { d: road.d, z: d };

  return [
    {
      d,
      w,
      build: (kit) => {
        buildPaving(kit, town);
      },
      key: "paving",
      x: 0,
      z: 0,
    },
    {
      ...along,
      build: (kit) => {
        buildRoad(kit, town);
      },
      key: "road",
      w,
      x: 0,
    },
    {
      ...along,
      build: (kit) => {
        buildRamp(kit, 0, -1, road.z);
      },
      key: "ramp:in",
      w: 1,
      x: -1,
    },
    {
      ...along,
      build: (kit) => {
        buildRamp(kit, w, 1, road.z);
      },
      key: "ramp:out",
      w: 1,
      x: w,
    },
    {
      ...along,
      build: (kit) => {
        buildCrossing(kit, town);
      },
      key: "crossing",
      w: CROSSED,
      x: 0,
    },
    {
      ...under("bay", bay),
      build: (kit) => {
        buildBay(kit, town);
      },
    },
    ...(free > 0
      ? [
          {
            ...along,
            build: (kit) => {
              kit.letters(
                WORDS.sent,
                [left + SENT / 2, ROAD + 0.014, road.z + 0.12],
                0.92,
                MARKET.line
              );
            },
            key: "sent",
            w: SENT,
            x: left,
          } satisfies Piece<MarketKit>,
        ]
      : []),
    ...(free > PUDDLE
      ? [
          {
            ...along,
            build: (kit) => {
              buildPuddle(kit, puddle, d);
            },
            key: "puddle",
            w: 1,
            x: puddle,
          } satisfies Piece<MarketKit>,
        ]
      : []),
  ] satisfies readonly Piece<MarketKit>[];
};

/** Someone always sleeps in the way. */
export const buildDog = ({ blot, m, mover }: MarketKit, at: Vec3) => {
  const tan = 0xc9_8d_52;
  const shirt = 0x2f_a0_7f;

  blot([at[0], at[2]], [1, 0.7], 0.6);
  mover(breathes(-0.5), at, () => {
    m.ball(1, tan, {
      at: [-0.02, 0.17, 0],
      scale: [0.5, 0.18, 0.24],
      sides: 14,
    });
    m.lathe(
      [
        [0.2, -0.2],
        [0.262, -0.1],
        [0.27, 0.06],
        [0.23, 0.2],
      ],
      12,
      shirt,
      {
        at: [0.06, 0.175, 0],
        isOpen: true,
        paint: (up) => (Math.floor(up * 7) % 2 === 0 ? 0xf0_ea_d9 : shirt),
        scale: [0.78, 1, 1],
        turn: [0, 0, -PI / 2],
      }
    );
    m.group({ at: [0.52, 0.13, 0.1], turn: [0, -0.35, 0] }, () => {
      m.ball(1, tan, { rings: 7, scale: [0.18, 0.13, 0.15], sides: 10 });
      m.ball(1, 0xe2_b9_8a, {
        at: [0.15, -0.03, 0.02],
        rings: 5,
        scale: [0.11, 0.065, 0.075],
        sides: 8,
      });
      m.ball(0.03, MARKET.dark, {
        at: [0.255, -0.005, 0.02],
        rings: 4,
        sides: 6,
      });

      for (const side of [-1, 1]) {
        m.lathe(
          [
            [0.055, 0],
            [0, 0.12],
          ],
          4,
          0x8a_5a_30,
          {
            at: [-0.05, 0.08, side * 0.1],
            isFlat: true,
            isOpen: true,
            turn: [side * 0.5, 0, 0.3],
          }
        );
      }

      m.box([0.05, 0.012, 0.012], MARKET.dark, {
        at: [0.09, 0.045, 0.133],
        turn: [0, 0.4, 0],
      });
    });

    for (const [x, z] of [
      [0.36, 0.26],
      [0.26, 0.31],
      [-0.34, 0.27],
      [-0.26, 0.33],
    ] as const) {
      m.bar([x, 0.07, z * 0.55], [x + 0.14, 0.045, z + 0.12], 0.045, tan, {
        sides: 6,
      });
    }

    m.bar([-0.46, 0.13, 0], [-0.68, 0.07, 0.12], 0.04, tan, { sides: 6 });
  });
};

/** Three lots that wait for a machine, the middle one lit, for a market nobody has a stall in yet. */
export const buildFree = (kit: MarketKit, w: number) => {
  const { atlas, cooler, halo, letters, m, stools, strung } = kit;
  const wide = Math.min(3.4, (w - 2.2) / 3);
  const z = 1;

  for (let index = 0; index < 3; index += 1) {
    const x = (w - wide * 3 - 1.1) / 2 + index * (wide + 0.55);
    const right = x + wide;

    for (const at of [x, right]) {
      m.bar([at, 0, z], [at, 2.1, z], 0.045, MARKET.steel, { sides: 6 });
      m.bar([at, 0, z + 3], [at, 2.5, z + 3], 0.045, MARKET.steel, {
        sides: 6,
      });
      m.bar([at, 2.1, z], [at, 2.5, z + 3], 0.03, MARKET.steel);
    }

    m.bar([x, 2.5, z + 3], [right, 2.5, z + 3], 0.04, MARKET.steel);
    m.bar([x, 2.1, z], [right, 2.1, z], 0.04, MARKET.steel);
    letters(
      `${WORDS.lot} ${index + 1}`,
      [x + 0.7, 0.012, z + 3.4],
      0.6,
      MARKET.line
    );

    if (index !== 1) {
      continue;
    }

    m.cloth(
      [8, 4],
      (across, down) => [
        x - 0.1 + across * (wide + 0.2),
        2.16 + 0.42 * down - 0.12 * Math.sin(PI * down),
        z - 0.1 + down * 1.6,
      ],
      (strip) => (strip % 2 === 0 ? TARPS.blue.stripe : TARPS.blue.plain)
    );
    strung([x, 2.5, z + 3], [right, 2.5, z + 3], {
      every: 0.6,
      pool: 1.6,
      sag: 0.2,
    });
    cooler([x + 0.7, z + 1.2], 0x2a_6f_cb, 0.1);
    stools([right - 0.7, z + 1.1], 4, MARKET.greenPlastic);
    buildCat(kit, [x + 0.7, 0.55, z + 1.2], 0.1);

    const print = atlas.card("free", WORDS.free, {
      back: "#ffcb3d",
      high: 150,
      ink: "#1f2438",
      line: "#1f2438",
      size: 108,
      wide: 260,
    });

    m.group({ at: [x + wide / 2, 2.98, z + 1.5], turn: [-0.12, 0, 0] }, () => {
      m.box([1.6, 0.96, 0.1], MARKET.white, { bevel: 0.03 });
      m.sign(1.48, 0.85, print, { at: [0, 0, 0.056], glow: 0.9 });
    });
    halo([x + wide / 2, 2.98, z + 1.6], 3, 0xff_d2_8a, 0.3);
  }
};
