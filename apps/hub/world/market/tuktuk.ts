import type { Now, Vec2, Vec3 } from "@/world/engine/types";
import type { MarketAtlas } from "@/world/market/atlas";
import { FONTS } from "@/world/market/fonts";
import { MARKET } from "@/world/market/palette";
import { ROAD } from "@/world/market/site";
import { WORDS } from "@/world/market/words";
import { shade } from "@/world/town/ink";
import { createMesher } from "@/world/town/mesher";
import type { Mesher } from "@/world/town/mesher";
import type { Town } from "@/world/town/plan";
import type { Ridden, Ride } from "@/world/town/trade";

const { PI } = Math;
const BLUE = 0x1f_63_d6;
const CHROME = 0xdf_e5_ef;
const UNDER = 0xb9_8b_22;
const WHITE = 0xff_ff_ff;
const ROOF = { long: 2.45, wide: 1.34 };
const SIDES = [-1, 1] as const;

const sideOf = (m: Mesher, side: number) => {
  m.box([1.52, 0.07, 0.02], MARKET.yellow, { at: [-0.68, 0.7, side * 0.655] });
  m.box([1.52, 0.035, 0.02], WHITE, { at: [-0.68, 0.61, side * 0.655] });
  m.box([0.84, 0.05, 0.2], CHROME, {
    at: [0.45, 0.4, side * 0.56],
    bevel: 0.015,
  });
  m.box([1.5, 0.03, 0.02], 0x37_e0_c0, {
    at: [-0.68, 0.4, side * 0.655],
    glow: 1,
  });

  m.group({ at: [-0.92, 0.3, side * 0.64] }, () => {
    for (let index = 0; index < 6; index += 1) {
      const from = (index / 6) * PI;
      const to = ((index + 1) / 6) * PI;

      m.face(
        [
          [Math.cos(from) * 0.38, Math.sin(from) * 0.38, 0.11],
          [Math.cos(from) * 0.38, Math.sin(from) * 0.38, -0.11],
          [Math.cos(to) * 0.38, Math.sin(to) * 0.38, -0.11],
          [Math.cos(to) * 0.38, Math.sin(to) * 0.38, 0.11],
        ],
        MARKET.yellow
      );
    }
  });

  m.bar([-1.36, 0.98, side * 0.6], [-0.05, 0.98, side * 0.6], 0.028, CHROME, {
    sides: 6,
  });

  for (const x of [-1.36, -0.7, -0.05]) {
    m.bar([x, 0.78, side * 0.6], [x, 0.98, side * 0.6], 0.024, CHROME);
  }

  m.bar([-1.36, 0.8, side * 0.59], [-1.33, 1.76, side * 0.58], 0.03, CHROME, {
    sides: 6,
  });
  m.bar([-0.05, 0.98, side * 0.6], [-0.03, 1.8, side * 0.58], 0.026, CHROME, {
    sides: 6,
  });
  m.bar([1.05, 0.98, side * 0.44], [0.8, 1.76, side * 0.54], 0.03, CHROME, {
    sides: 6,
  });
  m.bar([1.08, 1.15, side * 0.42], [1.22, 1.3, side * 0.74], 0.014, CHROME, {
    sides: 4,
  });
  m.ball(0.085, MARKET.dark, {
    at: [1.22, 1.33, side * 0.76],
    rings: 5,
    scale: [0.35, 1, 0.8],
    sides: 8,
  });
};

const noseOf = (m: Mesher) => {
  m.lathe(
    [
      [0.3, -0.4],
      [0.42, -0.18],
      [0.42, 0.08],
      [0.3, 0.3],
      [0, 0.34],
    ],
    12,
    BLUE,
    {
      at: [1.02, 0.76, 0],
      isOpen: true,
      paint: (up) => (up < 0.62 ? BLUE : shade(BLUE, 1.15)),
      scale: [0.86, 1, 1.08],
    }
  );
  m.box([0.05, 0.05, 0.9], MARKET.yellow, { at: [1.24, 0.94, 0] });
  m.cyl(0.17, 0.12, CHROME, {
    at: [1.4, 0.82, 0],
    sides: 12,
    turn: [0, 0, -PI / 2],
  });
  m.ball(0.15, 0xff_f3_c9, {
    at: [1.45, 0.82, 0],
    glow: 1,
    rings: 6,
    scale: [0.45, 1, 1],
    sides: 10,
  });

  const glass = [
    [1.12, 1.08, 0.42],
    [1.12, 1.08, -0.42],
    [0.86, 1.68, -0.5],
    [0.86, 1.68, 0.5],
  ] satisfies readonly Vec3[];

  m.face(glass, 0x9f_c4_e8, { glow: 0.16 });
  m.group({ at: [-0.005, 0, 0] }, () => {
    m.face(glass.toReversed(), 0x6c_8f_b8, { glow: 0.1 });
  });

  for (let index = 0; index < 9; index += 1) {
    const angle = PI + (index / 8) * PI;

    m.ball(0.036, index % 4 === 0 ? WHITE : MARKET.marigold, {
      at: [1.16, 1.12 + Math.sin(angle) * 0.16, Math.cos(angle) * 0.14],
      rings: 3,
      sides: 5,
    });
  }

  m.bar([1.05, 0.95, 0], [1.26, 0.3, 0], 0.045, CHROME, { sides: 6 });
  m.box([0.4, 0.05, 0.22], MARKET.yellow, {
    at: [1.27, 0.6, 0],
    bevel: 0.02,
    turn: [0, 0, -0.1],
  });
  m.bar([0.82, 1.06, -0.32], [0.82, 1.06, 0.32], 0.025, MARKET.dark);
};

const backOf = (m: Mesher, atlas: MarketAtlas) => {
  const saying = atlas.card("no-returns", WORDS.noReturns, {
    back: "#ffcb3d",
    font: FONTS.brush,
    high: 130,
    ink: "#1b2f6b",
    size: 78,
    wide: 460,
  });

  const plate = atlas.card("plate", WORDS.plate, {
    back: "#ffffff",
    high: 100,
    ink: "#1f2438",
    line: "#1f2438",
    size: 50,
    under: WORDS.city,
    wide: 200,
  });

  m.box([0.05, 0.5, 1.16], BLUE, { at: [-1.42, 0.84, 0], bevel: 0.02 });
  m.group({ at: [-1.45, 0.92, 0], turn: [0, -PI / 2, 0] }, () => {
    m.sign(1.08, 0.305, saying, { at: [0, 0, 0.006], glow: 0.5 });
    m.sign(0.36, 0.18, plate, { at: [0, -0.29, 0.02], glow: 0.35 });

    for (const side of SIDES) {
      m.ball(0.055, 0xff_a5_3a, {
        at: [side * 0.46, -0.24, 0.02],
        glow: 1,
        rings: 4,
        sides: 6,
      });
    }
  });
};

const roofAt = (along: number, across: number) => {
  const off = (across - 0.5) * 2;

  return [
    -1.5 + along * ROOF.long,
    1.8 + 0.2 * (1 - off * off) + 0.05 * Math.sin(along * PI),
    (-off * ROOF.wide) / 2,
  ] satisfies Vec3;
};

const fringe = (m: Mesher, points: readonly Vec3[], ink: number) => {
  m.face(points, ink, { glow: 0.12 });
  m.face(points.toReversed(), UNDER);
};

const roofOf = (m: Mesher, atlas: MarketAtlas) => {
  const { long, wide } = ROOF;

  m.cloth(
    [7, 6],
    (along, across) => roofAt(along, 1 - across),
    (strip) => (strip % 2 === 0 ? BLUE : MARKET.yellow)
  );
  m.group({ at: [0, -0.02, 0] }, () => {
    m.cloth([4, 3], roofAt, () => 0x18_40_7f);
  });

  for (const side of SIDES) {
    for (let index = 0; index < 12; index += 1) {
      const from = -1.5 + (index * long) / 12;
      const to = from + long / 12;
      const z = (side * wide) / 2;

      const points = [
        [from, 1.8, z],
        [from, 1.7, z + side * 0.02],
        [(from + to) / 2, 1.64, z + side * 0.03],
        [to, 1.7, z + side * 0.02],
        [to, 1.8, z],
      ] satisfies readonly Vec3[];

      fringe(
        m,
        side > 0 ? points : points.toReversed(),
        index % 2 === 0 ? MARKET.yellow : WHITE
      );
    }
  }

  for (const x of [-1.5, 0.95]) {
    for (let index = 0; index < 6; index += 1) {
      const from = -wide / 2 + (index * wide) / 6;
      const to = from + wide / 6;
      const high = (z: number) => 1.8 + 0.2 * (1 - (z / (wide / 2)) ** 2);

      const points = [
        [x, high(from), from],
        [x, 1.7, from],
        [x, 1.64, (from + to) / 2],
        [x, 1.7, to],
        [x, high(to), to],
      ] satisfies readonly Vec3[];

      fringe(
        m,
        x < 0 ? points : points.toReversed(),
        index % 2 === 0 ? WHITE : MARKET.yellow
      );
    }
  }

  const taxi = atlas.card("taxi", WORDS.taxi, {
    back: "#ffcb3d",
    high: 80,
    ink: "#1f2438",
    size: 54,
    wide: 200,
  });

  m.box([0.16, 0.2, 0.5], MARKET.yellow, {
    at: [0.78, 2.12, 0],
    bevel: 0.03,
    glow: 0.7,
  });

  for (const side of SIDES) {
    m.sign(0.46, 0.18, taxi, {
      at: [0.78 + side * 0.09, 2.12, 0],
      glow: 0.9,
      turn: [0, (side * PI) / 2, 0],
    });
  }
};

const driverOf = (m: Mesher) => {
  m.group({ at: [0.36, 0.64, 0] }, () => {
    m.ball(1, 0xb9_d8_73, {
      at: [0, 0.4, 0],
      paint: (up) => (up > 0.5 ? 0xb9_d8_73 : 0x94_bd_55),
      rings: 9,
      scale: [0.34, 0.38, 0.35],
      sides: 14,
    });
    m.lathe(
      [
        [0.3, 0.12],
        [0.36, 0.24],
        [0.355, 0.36],
      ],
      12,
      0x3a_6f_b5,
      { isOpen: true }
    );
    m.box([0.06, 0.12, 0.6], MARKET.black, {
      at: [0.28, 0.5, 0],
      bevel: 0.03,
    });
    m.lathe(
      [
        [0.4, 0.68],
        [0.36, 0.7],
        [0.2, 0.72],
        [0.17, 0.82],
        [0, 0.84],
      ],
      12,
      0xe2_c2_84,
      { isOpen: true }
    );
    m.lathe(
      [
        [0, 0.66],
        [0.39, 0.675],
      ],
      12,
      0xb8_96_5c,
      { isFlat: true, isOpen: true }
    );

    for (const side of SIDES) {
      m.bar(
        [0.05, 0.38, side * 0.33],
        [0.44, 0.44, side * 0.28],
        0.055,
        0x94_bd_55,
        { sides: 6 }
      );
    }
  });
};

const wheelOf = (m: Mesher) => {
  m.group({ turn: [PI / 2, 0, 0] }, () => {
    m.lathe(
      [
        [0.2, -0.075],
        [0.27, -0.06],
        [0.27, 0.06],
        [0.2, 0.075],
      ],
      14,
      0x20_22_2e,
      { isOpen: true }
    );
    m.cyl(0.2, 0.13, 0xe8_ec_f4);
  });

  for (let index = 0; index < 5; index += 1) {
    const angle = (index / 5) * PI * 2;

    for (const side of SIDES) {
      m.box([0.05, 0.13, 0.012], 0x7d_87_9e, {
        at: [Math.cos(angle) * 0.1, Math.sin(angle) * 0.1, side * 0.07],
        turn: [0, 0, angle - PI / 2],
      });
    }
  }
};

const WHEEL = 0.27;

const WHEELS = [
  [1.27, WHEEL, 0],
  [-0.92, WHEEL, 0.66],
  [-0.92, WHEEL, -0.66],
] as const satisfies readonly Vec3[];

const tukTukOf = (atlas: MarketAtlas) => {
  const m = createMesher(atlas.white);

  m.box([2.7, 0.12, 1.16], MARKET.dark, { at: [-0.05, 0.36, 0], bevel: 0.03 });
  m.box([1.5, 0.42, 1.3], BLUE, {
    at: [-0.68, 0.6, 0],
    bevel: 0.06,
    top: shade(BLUE, 0.7),
  });
  m.box([0.5, 0.16, 0.86], 0x4a_3f_96, { at: [0.36, 0.58, 0], bevel: 0.05 });

  for (const side of SIDES) {
    sideOf(m, side);
  }

  noseOf(m);
  backOf(m, atlas);
  roofOf(m, atlas);
  driverOf(m);

  for (const index of WHEELS.keys()) {
    m.part(index + 1, () => {
      wheelOf(m);
    });
  }

  return m.build();
};

const ROW = 3;
const LAYER = 6;

const loadAt = (index: number) =>
  [
    -1.14 + (index % ROW) * 0.42,
    0.8 + Math.floor((index % (LAYER * 2)) / LAYER) * 0.27,
    index % LAYER < ROW ? 0.26 : -0.24,
  ] satisfies Vec3;

/** How long it is away, and how long it waits for more work before that. */
export const RIDE = { away: 8.2, boards: 2 } as const;

const LEAVES = 0.6;
const OUT = 4.4;
const BACK = 5.4;

interface Trip {
  readonly isLoaded: boolean;
  readonly isSeen: boolean;
  readonly shake: number;
  readonly x: number;
}

const HERE: Trip = { isLoaded: true, isSeen: true, shake: 0, x: 0 };

const tripAt = (since: number, [behind, ahead]: Vec2) => {
  const gone = since - RIDE.boards;

  if (gone < 0 || gone >= RIDE.away) {
    return HERE;
  }

  if (gone < OUT) {
    const part = Math.max(0, (gone - LEAVES) / (OUT - LEAVES));

    return {
      isLoaded: true,
      isSeen: true,
      shake: 1,
      x: ahead * part * part,
    } satisfies Trip;
  }

  const left = Math.max(0, 1 - (gone - BACK) / (RIDE.away - BACK));

  return {
    isLoaded: false,
    isSeen: gone >= BACK,
    shake: 0.7 * Math.min(1, left * 4),
    x: behind * left * left,
  } satisfies Trip;
};

const WIDE = 2.4;

const HALOS = [
  { at: [1.6, 0.82, 0], hex: 0xff_f0_c0, size: 2.2 },
  { at: [-1.5, 0.7, 0], hex: 0xff_a5_3a, size: 1.7 },
] as const;

const ridden = (
  since: number,
  { bay, ground, road, w }: Town,
  { out, time }: Now
) => {
  const from = [bay.x, ROAD + 1, bay.z] as const;

  const trip = tripAt(since, [
    -Math.max(bay.x + 11, out(from, [-1, 0, 0], WIDE)),
    Math.max(w + 13 - bay.x, out(from, [1, 0, 0], WIDE)),
  ]);

  const { isLoaded, isSeen, shake } = trip;
  const x = bay.x + trip.x;
  const front = ground(x + 1.25, road.z);
  const back = ground(x - 0.9, road.z);
  const pitch = Math.atan2(front - back, 2.15);
  const shakes = Math.abs(Math.sin(time * 31)) * 0.012 * shake;
  const [head, tail] = HALOS;

  return {
    isLoaded,
    isSeen,
    at: [x, back + 0.9 * Math.tan(pitch) + shakes, bay.z],
    halos: [
      { ...head, power: 0.6 + 0.4 * shake },
      { ...tail, power: 0.28 },
    ],
    parts: WHEELS.map((at) => ({ at, turn: [0, 0, -x / WHEEL] })),
    shade: { at: [x - 0.05, ROAD, bay.z], power: 0.6, size: [1.75, 0.95] },
    turn: [0, 0, pitch + Math.sin(time * 27) * 0.008 * shake],
  } satisfies Ridden;
};

/**
 * The tuk-tuk that takes merged work away. It looks along x. It waits for more work, goes off along the
 * road and up and down its ramps, and comes back empty from the other side.
 */
export const tukTuk = (atlas: MarketAtlas) =>
  ({
    ...RIDE,
    loadAt,
    ridden,
    geometry: () => tukTukOf(atlas),
    parts: WHEELS.length,
  }) satisfies Ride;
