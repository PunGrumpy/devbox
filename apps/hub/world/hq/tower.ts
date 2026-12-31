import { DEEP, STEPS, WALL } from "@/world/hq/floor";
import type { Floor, Site } from "@/world/hq/floor";
import { shifted } from "@/world/hq/kit";
import type { HouseKit } from "@/world/hq/kit";
import { HOUSE } from "@/world/hq/palette";
import { SIGN, signIn } from "@/world/hq/plan";
import { WORDS } from "@/world/hq/words";
import { both, shade } from "@/world/town/ink";
import { chance } from "@/world/town/kit";
import type { Piece } from "@/world/town/kit";

const BAY = { first: 0.4, high: 0.72, pitch: 1.9, wide: 1.4 } as const;
const PANE = { from: 4, high: WALL.high - 1.45, low: 1.15, wide: 2.9 } as const;

interface Space {
  readonly from: number;
  readonly to: number;
}

const SIDE = { from: DEEP + 0.16, to: -0.2 } satisfies Space;

const LOW = 0.6;
const { PI } = Math;

const LIT = both(0xa6_d0_da, 0xff_d4_8c);
const DARK = both(0x7c_aa_b8, 0x24_46_50);
const SHADE = both(0x7c_b0_bc, 0xd8_94_50);
const NIGHT = both(0xb8_dc_ec, 0x1c_38_56);
const CITY = both(0x94_be_d0, 0x32_56_74);

const head = ({ m }: HouseKit, { main: { d, w } }: Site) => {
  m.box([w - 0.1, -DEEP - 0.2, d], HOUSE.petrolDark, {
    at: [w / 2, (DEEP - 0.2) / 2, d / 2],
  });
  m.box([w + 0.12, 0.2, d + 0.06], HOUSE.oak, {
    at: [w / 2, -0.1, d / 2],
    bevel: 0.04,
    top: HOUSE.oakPale,
  });
  m.box([w + 0.16, 0.16, d + 0.12], HOUSE.petrol, {
    at: [w / 2, DEEP + 0.08, d / 2],
    bevel: 0.03,
  });
};

const somebody = ({ m }: HouseKit) => {
  m.box([0.42, 0.2, 0.03], SHADE, { at: [0, -0.25, 0] });
  m.cyl(0.21, 0.03, SHADE, {
    at: [0, -0.14, 0],
    sides: 14,
    turn: [PI / 2, 0, 0],
  });
  m.cyl(0.18, 0.03, SHADE, {
    at: [0, 0.07, 0],
    sides: 14,
    turn: [PI / 2, 0, 0],
  });

  for (const side of [-1, 1]) {
    m.cyl(0.09, 0.2, SHADE, {
      at: [side * 0.11, 0.24, 0],
      end: 0.01,
      sides: 4,
      turn: [0, 0, -side * 0.25],
    });
  }
};

const boxes = ({ m }: HouseKit) => {
  for (const [x, y, wide, high] of [
    [-0.3, -0.2, 0.5, 0.3],
    [0.24, -0.23, 0.42, 0.24],
    [-0.22, 0.05, 0.34, 0.18],
  ] as const) {
    m.box([wide, high, 0.03], SHADE, { at: [x, y, 0] });
  }
};

const bay = (
  kit: HouseKit,
  { at, isLit, room }: { at: number; isLit: boolean; room: Space }
) => {
  const { m } = kit;
  const high = Math.min(BAY.high, room.to - room.from - 0.16);
  const large = high / BAY.high;
  const y = (room.from + room.to) / 2;

  m.box([BAY.wide + 0.12, high + 0.12, 0.05], HOUSE.petrol, {
    at: [0, y, 0.01],
    bevel: 0.02,
  });
  m.box([BAY.wide, high, 0.06], isLit ? LIT : DARK, {
    at: [0, y, 0.03],
    bevel: 0.02,
    glow: isLit ? 0.8 : 0.1,
  });

  if (isLit) {
    m.group(
      {
        at: [0, y - high / 2 + 0.35 * large, 0.065],
        scale: [large, large, 1],
      },
      () => {
        (at % 2 === 0 ? somebody : boxes)(kit);
      }
    );
  }
};

const step = ({ m }: HouseKit, w: number, index: number) => {
  const { d, drop } = STEPS;
  const top = -drop * (index + 1);

  m.box([w, top - DEEP - 0.12, d], HOUSE.petrolDark, {
    at: [w / 2, (top + DEEP - 0.12) / 2, d / 2],
  });
  m.box([w + 0.08, 0.13, d + 0.05], HOUSE.oak, {
    at: [w / 2, top - 0.065, d / 2 + 0.02],
    bevel: 0.03,
    front: HOUSE.oakPale,
  });
  m.box([w, 0.004, 0.03], shade(HOUSE.oak, 0.8), {
    at: [w / 2, top + 0.002, d * 0.46],
  });
  m.box([w + 0.16, 0.16, d], HOUSE.petrol, {
    at: [w / 2, DEEP + 0.08, d / 2 + 0.06],
    bevel: 0.03,
  });
};

const wall = ({ m }: HouseKit, w: number) => {
  m.box([w, WALL.high, WALL.d], HOUSE.wall, {
    at: [w / 2, WALL.high / 2, WALL.d / 2],
  });
  m.box([w, 0.5, 0.08], HOUSE.petrol, { at: [w / 2, 0.25, WALL.d + 0.03] });
  m.box([w + 0.16, 0.2, WALL.d + 0.2], HOUSE.oak, {
    at: [w / 2, WALL.high + 0.1, WALL.d / 2],
    bevel: 0.04,
    top: HOUSE.oakPale,
  });
};

const pane = ({ m }: HouseKit, seed: number) => {
  const { high, low, wide } = PANE;
  const y = low + high / 2;
  const half = wide / 2 - 0.15;

  m.box([wide, high, 0.1], HOUSE.petrolDark, {
    at: [0, y, WALL.d],
    bevel: 0.03,
  });

  for (const side of [-1, 1]) {
    const middle = (side * wide) / 4;

    m.box([half, high - 0.24, 0.04], NIGHT, {
      at: [middle, y, WALL.d + 0.05],
      glow: 0.7,
    });

    for (let index = 0; index < 4; index += 1) {
      const tall = 0.25 + chance(seed + index * 3 + side) * 0.6;

      m.box([half / 4 - 0.03, tall, 0.02], CITY, {
        at: [
          middle + (index - 1.5) * (half / 4),
          low + 0.12 + tall / 2,
          WALL.d + 0.08,
        ],
        glow: 0.6,
      });
    }
  }

  m.box([wide + 0.2, 0.12, 0.26], HOUSE.oak, {
    at: [0, low - 0.02, WALL.d + 0.08],
    bevel: 0.03,
    top: HOUSE.oakPale,
  });
};

const letters = (kit: HouseKit, site: Site, sign: string | null) => {
  const { m, written } = kit;
  const [x, y, z] = signIn(site);

  const wide = written(sign ?? WORDS.house, {
    at: [x, y + 0.02, z + 0.12],
    deep: 0.2,
    glow: 0.92,
    high: SIGN.high * 1.36,
    ink: both(HOUSE.marigold, 0xff_d4_7c),
    isOneLine: true,
    most: SIGN.wide,
  });

  m.box([wide, 0.12, 0.3], HOUSE.petrolDark, {
    at: [x, y - SIGN.high / 2 + 0.04, z],
    bevel: 0.03,
  });
};

const baysAlong = (long: number) =>
  Array.from(
    { length: Math.floor((long - BAY.first * 2) / BAY.pitch) },
    (_, index) => ({
      at: BAY.first + (index + 0.5) * BAY.pitch,
      isLit: chance(index * 5 + 2) > 0.34,
    })
  );

const sidesOf = ({ main, steps }: Site) => {
  const front = main.d + steps.count * STEPS.d;
  const under = { from: SIDE.from, to: -STEPS.drop * steps.count - 0.13 };

  return [
    ...baysAlong(main.d).map(
      ({ at, isLit }, index) =>
        ({
          build: (kit) => {
            kit.facing([0.05, at], "left", () => {
              bay(kit, { isLit, at: index, room: SIDE });
            });
          },
          d: BAY.wide,
          key: `side:${index}`,
          w: 0.1,
          x: 0,
          z: at - BAY.wide / 2,
        }) satisfies Piece<HouseKit>
    ),
    ...(under.to - under.from > LOW ? baysAlong(steps.w) : []).map(
      ({ at, isLit }, index) =>
        ({
          build: (kit) => {
            kit.facing([at, front], "front", () => {
              bay(kit, { isLit, at: index, room: under });
            });
          },
          d: 0.1,
          key: `front:${index}`,
          w: BAY.wide,
          x: at - BAY.wide / 2,
          z: front,
        }) satisfies Piece<HouseKit>
    ),
    ...Array.from({ length: steps.count }, (_, index) => {
      const z = main.d + index * STEPS.d;

      return {
        z,
        build: (kit) => {
          shifted(kit, [0, 0, z], (own) => {
            step(own, steps.w, index);
          });
        },
        d: STEPS.d,
        key: `step:${index}`,
        w: steps.w,
        x: 0,
      } satisfies Piece<HouseKit>;
    }),
  ];
};

const wallsOf = ({ main: { w } }: Site) => {
  const room = w - PANE.from;
  const count = Math.max(1, Math.floor(room / (PANE.wide + 0.7)));

  return [
    {
      w,
      build: (kit) => {
        wall(kit, w);
      },
      d: WALL.d,
      key: "wall",
      x: 0,
      z: 0,
    } satisfies Piece<HouseKit>,
    ...Array.from({ length: count }, (_, index) => {
      const x = PANE.from + ((index + 0.5) * room) / count;

      return {
        build: (kit) => {
          shifted(kit, [x, 0, 0], (own) => {
            pane(own, index * 11);
          });
        },
        d: WALL.d,
        key: `pane:${index}`,
        w: PANE.wide,
        x: x - PANE.wide / 2,
        z: 0,
      } satisfies Piece<HouseKit>;
    }),
  ];
};

/** The head of the tower that it all stands on: its floor, its steps, its wall and the sign on that. */
export const towerPieces = ({ site }: Floor, sign: string | null) => {
  const { main } = site;
  const [signX] = signIn(site);

  return [
    {
      ...main,
      build: (kit) => {
        head(kit, site);
      },
      key: "tower",
      x: 0,
      z: 0,
    },
    ...sidesOf(site),
    ...wallsOf(site),
    {
      build: (kit) => {
        letters(kit, site, sign);
      },
      d: WALL.d,
      key: "sign",
      w: SIGN.wide,
      x: signX - SIGN.wide / 2,
      z: 0,
    },
  ] satisfies readonly Piece<HouseKit>[];
};
