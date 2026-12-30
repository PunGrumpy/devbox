import { clamp, mixed, smooth } from "@/world/engine/motion";
import type { Now, Vec2, Vec3 } from "@/world/engine/types";
import type { HouseAtlas } from "@/world/hq/atlas";
import { PAD } from "@/world/hq/floor";
import type { Floor } from "@/world/hq/floor";
import { HOUSE } from "@/world/hq/palette";
import { createMesher } from "@/world/town/mesher";
import type { Mesher } from "@/world/town/mesher";
import type { Ridden, Ride } from "@/world/town/trade";

const { PI } = Math;

/** How long it is away, and how long it waits for more work before that. */
export const RIDE = { away: 12.5, boards: 2 } as const;

const SIDES = [-1, 1] as const;
const STANDS = PAD.y + 0.02;
const YAW = -1.02;
const PAINT = HOUSE.marigold;
const DARK = 0x1c_44_50;

const AT = { back: 7.6, down: 11.6, gone: 6.6, up: 1.5 };

const hoop = (
  m: Mesher,
  middle: Vec3,
  [radius, wide]: Vec2,
  at: (turn: number) => Vec3,
  [from, to]: Vec2,
  ink: number
) => {
  const steps = 11;

  const point = (step: number) => {
    const [x, y, z] = at(from + ((to - from) * step) / steps);

    return [
      middle[0] + x * radius,
      middle[1] + y * radius,
      middle[2] + z * radius,
    ] satisfies Vec3;
  };

  for (let step = 0; step < steps; step += 1) {
    m.bar(point(step), point(step + 1), wide, ink, { sides: 5 });
  }
};

const cabin = (m: Mesher) => {
  const middle = [0, 1.06, 0.72] as const;

  m.box([1.12, 0.14, 1.5], PAINT, { at: [0, 0.5, 0.5], bevel: 0.05 });
  m.box([1.16, 0.06, 1.54], DARK, { at: [0, 0.42, 0.5], bevel: 0.02 });
  m.lathe(
    [
      [0.2, -0.62],
      [0.5, -0.5],
      [0.66, -0.26],
    ],
    20,
    PAINT,
    { at: middle, isOpen: true }
  );

  for (const turn of [0, PI / 4, PI / 2, (PI * 3) / 4]) {
    hoop(
      m,
      middle,
      [0.72, 0.024],
      (up) => [
        Math.sin(up) * Math.cos(turn),
        Math.cos(up),
        Math.sin(up) * Math.sin(turn),
      ],
      turn === 0 ? [-1.95, 1.95] : [0, 1.95],
      HOUSE.cream
    );
  }

  hoop(
    m,
    middle,
    [0.72, 0.03],
    (round) => [Math.cos(round), 0, Math.sin(round)],
    [-0.2, PI + 0.2],
    HOUSE.cream
  );

  for (const [turn, up] of [
    [1, 0.5],
    [2.1, 0.62],
  ] as const) {
    m.group({ at: [...middle], turn: [0, turn - PI / 2 - 0.3, 0] }, () => {
      m.group({ turn: [-up, 0, 0] }, () => {
        m.box([0.07, 0.36, 0.01], HOUSE.white, {
          at: [0, 0, 0.71],
          shine: 0.7,
          turn: [0, 0, -0.35],
        });
      });
    });
  }

  m.box([0.52, 0.1, 0.42], HOUSE.oakDark, { at: [0, 0.66, 0.42], bevel: 0.04 });
  m.box([0.52, 0.5, 0.1], HOUSE.oakDark, { at: [0, 0.92, 0.18], bevel: 0.04 });
  m.box([0.34, 0.3, 0.14], DARK, {
    at: [0, 0.78, 1.12],
    bevel: 0.03,
    turn: [-0.4, 0, 0],
  });

  for (const [x, y, ink] of [
    [-0.08, 0.86, HOUSE.lit],
    [0.07, 0.86, HOUSE.aqua],
    [0, 0.76, HOUSE.cream],
  ] as const) {
    m.cyl(0.045, 0.02, ink, {
      at: [x, y, 1.03 + (0.86 - y) * 0.3],
      shine: 0.7,
      sides: 8,
      turn: [PI / 2 - 0.4, 0, 0],
    });
  }

  m.cyl(0.075, 0.06, HOUSE.lit, {
    at: [0, 0.5, 1.28],
    shine: 1,
    sides: 10,
    turn: [PI / 2, 0, 0],
  });
};

const tankInk = (up: number) => {
  if (up > 0.36 && up < 0.64) {
    return HOUSE.cream;
  }

  return up > 0.9 ? DARK : PAINT;
};

const engine = (m: Mesher) => {
  m.box([0.8, 0.72, 0.62], DARK, { at: [0, 0.9, -0.36], bevel: 0.06 });

  for (let fin = 0; fin < 6; fin += 1) {
    m.box([0.84, 0.035, 0.5], HOUSE.steel, {
      at: [0, 0.68 + fin * 0.085, -0.38],
    });
  }

  for (const side of SIDES) {
    m.group({ at: [side * 0.4, 1.46, -0.3], turn: [PI / 2, 0, 0] }, () => {
      m.lathe(
        [
          [0.04, -0.52],
          [0.19, -0.44],
          [0.24, -0.3],
          [0.24, 0.3],
          [0.19, 0.44],
          [0.04, 0.52],
        ],
        14,
        PAINT,
        { paint: tankInk }
      );
    });
    m.cyl(0.05, 0.05, HOUSE.steel, { at: [side * 0.4, 1.72, -0.18], sides: 8 });
    m.bar(
      [side * 0.3, 0.7, -0.62],
      [side * 0.44, 0.56, -0.98],
      0.055,
      HOUSE.steel,
      { end: 0.065, sides: 7 }
    );
  }
};

const tail = (m: Mesher, atlas: HouseAtlas) => {
  const from = -0.66;
  const to = -3.05;

  const beam = (x: number, low: number, high: number) =>
    ({
      end: [x * 0.09, high, to] satisfies Vec3,
      start: [x * 0.3, low, from] satisfies Vec3,
    }) as const;

  const beams = [beam(-1, 1.22, 1.5), beam(1, 1.22, 1.5), beam(0, 0.72, 1.32)];

  const along = (index: number, part: number) => {
    const { end, start } = beams[index] ?? beam(0, 0, 0);

    return [
      mixed(start[0], end[0], part),
      mixed(start[1], end[1], part),
      mixed(start[2], end[2], part),
    ] satisfies Vec3;
  };

  for (const { end, start } of beams) {
    m.bar(start, end, 0.034, PAINT, { sides: 5 });
  }

  for (let bay = 0; bay < 6; bay += 1) {
    const [one, other] = [bay / 6, (bay + 1) / 6];

    for (const [a, b] of [
      [0, 1],
      [1, 2],
      [2, 0],
    ] as const) {
      m.bar(along(a, one), along(b, one), 0.02, PAINT, { sides: 4 });
      m.bar(along(a, one), along(b, other), 0.016, PAINT, { sides: 4 });
    }
  }

  m.box([0.05, 0.62, 0.42], PAINT, {
    at: [0, 1.52, to - 0.02],
    bevel: 0.02,
    turn: [-0.3, 0, 0],
  });

  for (const side of SIDES) {
    m.sign(0.34, 0.34, atlas.label("✓"), {
      at: [side * 0.03, 1.55, to],
      glow: 0.4,
      turn: [0, (side * PI) / 2, 0],
    });
  }

  m.box([1.1, 0.04, 0.3], HOUSE.cream, {
    at: [0, 1.36, to + 0.5],
    bevel: 0.015,
  });
  hoop(
    m,
    [0, 1.08, to - 0.1],
    [0.42, 0.022],
    (round) => [0, Math.cos(round), Math.sin(round)],
    [PI * 0.62, PI * 1.36],
    HOUSE.steel
  );
  m.ball(0.05, HOUSE.lit, { at: [0, 1.86, to - 0.12], rings: 4, shine: 1 });
};

const skids = (m: Mesher) => {
  for (const side of SIDES) {
    const x = side * 0.78;

    m.bar([x, 0.06, -0.72], [x, 0.06, 1.12], 0.045, HOUSE.steel, { sides: 7 });
    m.bar([x, 0.06, 1.12], [x, 0.24, 1.38], 0.045, HOUSE.steel, { sides: 7 });

    for (const z of [-0.36, 0.86]) {
      m.bar([side * 0.4, 0.44, z], [x, 0.08, z], 0.034, HOUSE.steel, {
        sides: 6,
      });
    }

    m.box([0.5, 0.05, 1.16], HOUSE.oak, {
      at: [side * 0.86, 0.4, 0.22],
      bevel: 0.015,
    });

    for (const z of [-0.32, 0.22, 0.76]) {
      m.box([0.03, 0.2, 0.03], HOUSE.brass, { at: [side * 1.09, 0.5, z] });
    }

    m.box([0.03, 0.03, 1.12], HOUSE.brass, { at: [side * 1.09, 0.6, 0.22] });
  }
};

const pilot = (m: Mesher) => {
  const fur = 0xd8_a0_58;

  m.ball(1, HOUSE.oakDark, {
    at: [0, 0.94, 0.4],
    rings: 6,
    scale: [0.23, 0.26, 0.18],
    sides: 10,
  });
  m.lathe(
    [
      [0.17, 0],
      [0.19, 0.07],
      [0.13, 0.12],
    ],
    10,
    HOUSE.cream,
    {
      at: [0, 1.12, 0.4],
    }
  );
  m.ball(1, fur, {
    at: [0, 1.36, 0.42],
    rings: 7,
    scale: [0.24, 0.21, 0.21],
    sides: 12,
  });
  m.ball(1, 0xff_f3_dd, {
    at: [0, 1.3, 0.6],
    rings: 5,
    scale: [0.11, 0.08, 0.09],
    sides: 9,
  });
  m.ball(0.036, HOUSE.coal, { at: [0, 1.34, 0.69], rings: 4, sides: 7 });
  m.lathe(
    [
      [0.255, 0],
      [0.25, 0.08],
      [0.17, 0.2],
      [0, 0.24],
    ],
    12,
    0x7a_4a_2c,
    { at: [0, 1.4, 0.4] }
  );

  for (const side of SIDES) {
    m.ball(1, 0x7a_4a_2c, {
      at: [side * 0.24, 1.3, 0.38],
      rings: 5,
      scale: [0.05, 0.13, 0.09],
      sides: 7,
    });
    m.cyl(0.072, 0.05, HOUSE.brass, {
      at: [side * 0.09, 1.44, 0.61],
      sides: 10,
      turn: [PI / 2, 0, 0],
    });
    m.cyl(0.055, 0.02, HOUSE.aqua, {
      at: [side * 0.09, 1.44, 0.64],
      shine: 0.5,
      sides: 10,
      turn: [PI / 2, 0, 0],
    });
    m.bar(
      [side * 0.2, 1.06, 0.44],
      [side * 0.12, 0.94, 0.78],
      0.05,
      HOUSE.oakDark
    );
    m.ball(0.06, fur, { at: [side * 0.12, 0.94, 0.8], rings: 4, sides: 7 });
  }

  m.bar([0, 0.6, 0.86], [0, 0.96, 0.8], 0.018, HOUSE.steel);
  m.box([0.32, 0.03, 0.03], HOUSE.coal, { at: [0, 0.96, 0.8] });
};

const copterOf = (atlas: HouseAtlas) => {
  const m = createMesher(atlas.white, { glow: 0.34 });

  cabin(m);
  engine(m);
  tail(m, atlas);
  skids(m);
  pilot(m);
  m.bar([0, 1.2, -0.3], [0, 2.16, -0.24], 0.055, HOUSE.steel, { sides: 8 });
  m.cyl(0.14, 0.16, DARK, { at: [0, 1.84, -0.26], sides: 10 });

  m.part(1, () => {
    m.cyl(0.13, 0.12, HOUSE.steel, { sides: 10 });

    for (const side of SIDES) {
      m.box([2.1, 0.035, 0.24], HOUSE.oakPale, {
        at: [side * 1.24, 0.03, 0],
        bevel: 0.012,
        turn: [side * 0.08, 0, 0],
      });
      m.box([0.34, 0.038, 0.245], HOUSE.marigold, {
        at: [side * 2.13, 0.03, 0],
        turn: [side * 0.08, 0, 0],
      });
      m.bar([0, -0.08, 0], [0, -0.08, side * 0.72], 0.018, HOUSE.steel);
      m.ball(0.065, HOUSE.brass, {
        at: [0, -0.08, side * 0.74],
        rings: 4,
        sides: 7,
      });
    }
  });
  m.part(2, () => {
    for (const side of SIDES) {
      m.box([0.02, 0.36, 0.08], HOUSE.cream, { at: [0, side * 0.19, 0] });
      m.box([0.022, 0.08, 0.082], HOUSE.marigold, { at: [0, side * 0.34, 0] });
    }

    m.cyl(0.04, 0.08, HOUSE.steel, { sides: 7, turn: [0, 0, PI / 2] });
  });

  return m.build();
};

const between = (points: readonly Vec3[], part: number) =>
  points.slice(1).map((point, index) => {
    const before = points[index] ?? point;

    return [
      mixed(before[0], point[0], part),
      mixed(before[1], point[1], part),
      mixed(before[2], point[2], part),
    ] satisfies Vec3;
  });

const curve = (points: readonly Vec3[], part: number) => {
  let left = points;

  while (left.length > 1) {
    left = between(left, part);
  }

  return left[0] ?? ([0, 0, 0] satisfies Vec3);
};

const HOVER = [0, STANDS + 1.7, 0] as const;
const CLOSE = 9;
const WIDE = 4;

const OUT = [
  HOVER,
  [0.6, 5.2, 0.4],
  [-2.5, 9, -1],
  [-10, 12.5, -5.5],
  [-21, 17, -13],
] as const satisfies readonly Vec3[];

const HOME = [
  [16.85, 11, -20.85],
  [8.85, 7.6, -10.85],
  [4.35, 5.4, -2.85],
  [0.4, 4.4, 0],
  HOVER,
] as const satisfies readonly Vec3[];

const stretched = (way: readonly Vec3[], by: number) =>
  way.map((point) => {
    const [x, y, z] = point;

    return Math.hypot(x, z) < CLOSE
      ? point
      : ([x * by, mixed(HOVER[1], y, by), z * by] satisfies Vec3);
  });

const [LAST, FIRST] = [OUT[4], HOME[0]];

interface Reach {
  readonly home: number;
  readonly out: number;
}

interface Flown {
  readonly at: Vec3;
  readonly bank: number;
  readonly nose: number;
  readonly yaw: number;
}

const along = (way: readonly Vec3[], part: number) => {
  const at = curve(way, part);
  const next = curve(way, Math.min(1, part + 0.02));
  const before = curve(way, Math.max(0, part - 0.02));
  const later = curve(way, Math.min(1, part + 0.1));
  const heading = Math.atan2(next[0] - before[0], next[2] - before[2]);
  const then = Math.atan2(later[0] - next[0], later[2] - next[2]);

  return {
    at,
    heading,
    bank: clamp(
      -Math.atan2(Math.sin(then - heading), Math.cos(then - heading)) * 0.9,
      -0.5,
      0.5
    ),
  };
};

const turnTo = (from: number, to: number, part: number) =>
  from + Math.atan2(Math.sin(to - from), Math.cos(to - from)) * part;

const flownAt = (gone: number, reach: Reach) => {
  if (gone < AT.up || gone >= AT.down + 0.9) {
    return {
      at: [0, STANDS, 0],
      bank: 0,
      nose: 0,
      yaw: YAW,
    } satisfies Flown;
  }

  if (gone < AT.gone) {
    const lift = smooth(AT.up, AT.up + 1.5, gone);

    const part =
      clamp((gone - AT.up - 1.1) / (AT.gone - AT.up - 1.1), 0, 1) ** 1.7;

    const { at, bank, heading } = along(stretched(OUT, reach.out), part);

    return {
      at: [at[0], mixed(STANDS, at[1], lift), at[2]],
      bank: bank * smooth(0, 0.1, part),
      nose: 0.3 * smooth(0, 0.12, part),
      yaw: turnTo(YAW, heading, smooth(0, 0.14, part)),
    } satisfies Flown;
  }

  if (gone < AT.back) {
    return null;
  }

  const part =
    1 - (1 - clamp((gone - AT.back) / (AT.down - AT.back), 0, 1)) ** 1.9;

  const { at, bank, heading } = along(stretched(HOME, reach.home), part);
  const sink = smooth(AT.down - 0.5, AT.down + 0.9, gone);
  const late = smooth(0.72, 0.98, part);

  return {
    at: [at[0], mixed(at[1], STANDS, sink), at[2]],
    bank: bank * (1 - late),
    nose: -0.14 * (1 - late),
    yaw: turnTo(heading, YAW, late),
  } satisfies Flown;
};

const OUT_OF_SIGHT: Flown = { at: [0, 40, 0], bank: 0, nose: 0, yaw: 0 };

const BLADES = { most: 13.963, slows: 1.8, starts: 1.6 };

const spunBy = (gone: number, idle: number) => {
  const { most, slows, starts } = BLADES;
  const at = clamp(gone, 0, RIDE.away);
  const early = Math.max(0, starts - at);
  const late = Math.max(0, at - RIDE.away + slows);

  return (
    idle * 0.35 +
    most * (at - (starts - early ** 2 / starts) / 2 - late ** 2 / slows / 2)
  );
};

const ridden = (since: number, { bay }: Floor, { idle, out }: Now) => {
  const gone = since - RIDE.boards;
  const isAway = gone >= 0 && gone < RIDE.away;
  const [right, front] = [bay.x + 0.1, bay.z + 0.15];

  const reachTo = ([x, y, z]: Vec3) =>
    Math.max(1, out([right, HOVER[1], front], [x, y - HOVER[1], z], WIDE));

  const flown = flownAt(isAway ? gone : -1, {
    home: reachTo(FIRST),
    out: reachTo(LAST),
  });

  const { at, bank, nose, yaw } = flown ?? OUT_OF_SIGHT;

  const up = at[1] - STANDS;
  const isNear = up < 4 && Math.hypot(at[0], at[2]) < 3;
  const [x, z] = [right + at[0], front + at[2]];
  const hover = up > 0.2 ? Math.sin(gone * 2.3) * 0.05 : 0;
  const blades = spunBy(isAway ? gone : -1, idle);

  return {
    at: [x, at[1] + hover, z],
    halos: [
      { at: [0, 0.5, 1.4], hex: 0xff_f0_c0, power: 0.75, size: 1.5 },
      {
        at: [0, 1.9, -3.2],
        hex: 0xff_ff_ff,
        power: idle % 1.6 < 0.16 ? 0.95 : 0.12,
        size: 1.2,
      },
      { at: [0, 0.9, 0.8], hex: 0xff_dc_9a, power: 0.35, size: 2.2 },
    ],
    isLoaded: gone < AT.gone,
    isSeen: flown !== null,
    parts: [
      { at: [0, 2.2, -0.24], turn: [0, blades + 0.5, 0] },
      { at: [0.06, 1.08, -3.15], turn: [blades * 2.25, 0, 0] },
    ],
    shade: {
      at: [x, isNear ? PAD.y : 0, z],
      power: 0.75 / (1 + Math.max(0, up) * 0.9),
      size: [1.7 + up * 0.3, 1.5 + up * 0.3],
    },
    turn: [nose, yaw, bank],
  } satisfies Ridden;
};

/**
 * How merged work leaves the headquarters: tied to the side of an old helicopter, which goes up from its
 * pad, by the edge of the garden and away over the city, and comes back for the next.
 */
export const copter = (atlas: HouseAtlas) =>
  ({
    ...RIDE,
    ridden,
    geometry: () => copterOf(atlas),
    loadAt: (index) => [
      index % 2 === 0 ? 0.86 : -0.86,
      0.43 + Math.floor(index / 4) * 0.27,
      index % 4 < 2 ? 0.02 : 0.5,
    ],
    parts: 2,
  }) satisfies Ride<Floor>;
