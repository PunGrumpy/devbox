import { clamp, mixed, smooth } from "@/world/engine/motion";
import type { Now, Vec3 } from "@/world/engine/types";
import type { HouseAtlas } from "@/world/hq/atlas";
import type { Floor } from "@/world/hq/floor";
import { DECK } from "@/world/hq/pad";
import { HOUSE } from "@/world/hq/palette";
import { both } from "@/world/town/ink";
import { createMesher } from "@/world/town/mesher";
import type { Mesher } from "@/world/town/mesher";
import type { Ridden, Ride } from "@/world/town/trade";

const { PI } = Math;

/** How long it is away, and how long it waits for more work before that. */
export const RIDE = { away: 12.5, boards: 2 } as const;

const SIDES = [-1, 1] as const;
const STANDS = DECK + 0.02;
const YAW = -1.02;
const PAINT = HOUSE.marigold;
const DARK = HOUSE.petrolDark;
const GLASS = both(0x3c_70_7c, 0x34_68_74);

const AT = { back: 7.6, down: 11.6, gone: 6.6, up: 1.5 };

const cabin = (m: Mesher) => {
  m.ball(1, PAINT, {
    at: [0, 0.98, 0.3],
    rings: 9,
    scale: [0.74, 0.64, 1.05],
    sides: 16,
  });
  m.ball(1, GLASS, {
    at: [0, 1.06, 0.62],
    glow: 0.2,
    rings: 9,
    scale: [0.64, 0.54, 0.84],
    sides: 16,
  });
  m.box([0.1, 0.52, 0.9], PAINT, {
    at: [0, 1.22, 0.9],
    bevel: 0.03,
    turn: [0.52, 0, 0],
  });

  for (const [x, high] of [
    [0.26, 0.34],
    [0.38, 0.22],
  ] as const) {
    m.group({ at: [0, 1.06, 0.62], turn: [-0.5, x, 0] }, () => {
      m.box([0.07, high, 0.02], HOUSE.white, {
        at: [0, 0, 0.82],
        shine: 0.7,
        turn: [0, 0, -0.3],
      });
    });
  }

  m.box([0.66, 0.34, 1.2], DARK, { at: [0, 1.64, 0.02], bevel: 0.09 });
  m.cyl(0.11, 0.42, HOUSE.steel, { at: [0, 1.96, -0.1], sides: 10 });
  m.cyl(0.1, 0.08, HOUSE.lit, {
    at: [0, 0.6, 1.2],
    shine: 1,
    sides: 10,
    turn: [PI / 2, 0, 0],
  });
};

const tail = (m: Mesher, atlas: HouseAtlas) => {
  m.cyl(0.36, 2.1, PAINT, {
    at: [0, 1.16, -1.5],
    end: 0.17,
    sides: 10,
    turn: [-PI / 2, 0, 0],
  });
  m.cyl(0.275, 0.3, HOUSE.cream, {
    at: [0, 1.16, -1.62],
    end: 0.25,
    sides: 10,
    turn: [-PI / 2, 0, 0],
  });
  m.box([0.14, 0.94, 0.6], PAINT, {
    at: [0, 1.5, -2.5],
    bevel: 0.04,
    turn: [-0.24, 0, 0],
  });
  m.box([1.3, 0.12, 0.4], HOUSE.cream, {
    at: [0, 1.2, -2.2],
    bevel: 0.03,
  });

  for (const side of SIDES) {
    m.sign(0.46, 0.46, atlas.label("✓"), {
      at: [side * 0.08, 1.58, -2.52],
      glow: 0.4,
      turn: [0, (side * PI) / 2, 0],
    });
  }
};

const skids = (m: Mesher) => {
  for (const side of SIDES) {
    m.box([0.16, 0.13, 2.1], DARK, {
      at: [side * 0.72, 0.065, 0.24],
      bevel: 0.04,
    });

    for (const z of [-0.28, 0.76]) {
      m.box([0.15, 0.5, 0.18], DARK, {
        at: [side * 0.62, 0.32, z],
        turn: [0, 0, side * 0.36],
      });
    }

    m.box([0.56, 0.1, 1.24], HOUSE.oak, {
      at: [side * 0.86, 0.38, 0.24],
      bevel: 0.03,
      top: HOUSE.oakPale,
    });
  }
};

const copterOf = (atlas: HouseAtlas) => {
  const m = createMesher(atlas.white, { glow: 0.3 });

  cabin(m);
  tail(m, atlas);
  skids(m);

  m.part(1, () => {
    m.cyl(0.2, 0.14, DARK, { sides: 12 });

    for (const side of SIDES) {
      m.box([1.4, 0.07, 0.4], HOUSE.cream, {
        at: [side * 0.84, 0.03, 0],
        bevel: 0.02,
      });
      m.box([0.3, 0.075, 0.405], PAINT, { at: [side * 1.5, 0.03, 0] });
    }
  });
  m.part(2, () => {
    m.box([0.07, 0.8, 0.14], HOUSE.cream, { bevel: 0.02 });
    m.cyl(0.08, 0.14, DARK, { sides: 9, turn: [0, 0, PI / 2] });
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
      {
        at: [0, 2, -2.6],
        hex: 0xff_ff_ff,
        power: idle % 1.6 < 0.16 ? 0.7 : 0,
        size: 1,
      },
    ],
    isLoaded: gone < AT.gone,
    isSeen: flown !== null,
    parts: [
      { at: [0, 2.18, -0.1], turn: [0, blades + 0.5, 0] },
      { at: [0.16, 1.3, -2.66], turn: [blades * 2.25, 0, 0] },
    ],
    shade: {
      at: [x, isNear ? DECK : 0, z],
      power: 0.75 / (1 + Math.max(0, up) * 0.9),
      size: [1.7 + up * 0.3, 1.5 + up * 0.3],
    },
    turn: [nose, yaw, bank],
  } satisfies Ridden;
};

/**
 * How merged work leaves the headquarters: tied to the side of a helicopter, which goes up from its
 * pad and away over the city, and comes back for the next.
 */
export const copter = (atlas: HouseAtlas) =>
  ({
    ...RIDE,
    ridden,
    geometry: () => copterOf(atlas),
    loadAt: (index) => [
      index % 2 === 0 ? 0.86 : -0.86,
      0.44 + Math.floor(index / 4) * 0.27,
      index % 4 < 2 ? 0.02 : 0.5,
    ],
    parts: 2,
  }) satisfies Ride<Floor>;
