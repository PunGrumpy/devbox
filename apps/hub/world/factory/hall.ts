import { CELL, DEEP, DOOR, doorIn, TOOTH, WALL } from "@/world/factory/floor";
import type { Hall, Site } from "@/world/factory/floor";
import { FONTS } from "@/world/factory/fonts";
import { shifted } from "@/world/factory/kit";
import type { WorksKit } from "@/world/factory/kit";
import { WORKS } from "@/world/factory/palette";
import { SIGN, signIn } from "@/world/factory/plan";
import { WORDS } from "@/world/factory/words";
import { both } from "@/world/town/ink";
import type { Piece } from "@/world/town/kit";

const BUMPER = 2.4;
const TALLIES = 3.8;
const DADO = 1.15;
const GLASS = both(0xbc_dc_dc, 0xff_d6_88);

const floor = ({ m }: WorksKit, { main: { d, w } }: Site) => {
  m.box([w, -DEEP, d], WORKS.plinth, { at: [w / 2, DEEP / 2 - 0.02, d / 2] });
  m.box([w + 0.08, 0.16, d + 0.08], WORKS.concrete, {
    at: [w / 2, -0.09, d / 2],
    bevel: 0.03,
  });
  m.box([w, 0.012, 0.16], WORKS.yellow, { at: [w / 2, 0.004, d - 0.16] });
};

const bumper = ({ m }: WorksKit) => {
  m.box([0.3, 0.62, 0.16], WORKS.coal, { at: [0, -0.52, 0.1], bevel: 0.04 });
};

const wall = ({ m }: WorksKit, long: number) => {
  m.box([long, WALL.high, WALL.d], WORKS.wall, {
    at: [long / 2, WALL.high / 2, WALL.d / 2],
  });
  m.box([long, DADO, 0.05], WORKS.dado, {
    at: [long / 2, DADO / 2, WALL.d + 0.02],
  });
  m.box([long, 0.09, 0.09], WORKS.greenDark, {
    at: [long / 2, DADO, WALL.d + 0.04],
  });
  m.box([long + 0.1, 0.24, WALL.d + 0.16], WORKS.greenDark, {
    at: [long / 2, WALL.high + 0.12, WALL.d / 2],
    bevel: 0.03,
    top: WORKS.greenDeep,
  });
};

const tooth = ({ lamp, m, slab }: WorksKit, w: number) => {
  const { d, high } = TOOTH;
  const foot = WALL.high + 0.24;
  const [back, front] = [WALL.d - d, WALL.d];
  const top = foot + high;

  slab(
    [
      [0, foot, front],
      [w, foot, front],
      [0, top, front],
    ],
    "front",
    WORKS.green
  );

  const inner = (x: number) =>
    foot + 0.14 + (1 - (x + 0.1) / (w * 0.88)) * (high - 0.36);

  for (const [from, to] of [
    [0.14, w * 0.27],
    [w * 0.27 + 0.1, w * 0.52],
    [w * 0.52 + 0.1, w * 0.8],
  ] as const) {
    slab(
      [
        [from, foot + 0.14, front + 0.012],
        [to, foot + 0.14, front + 0.012],
        [to, inner(to), front + 0.012],
        [from, inner(from), front + 0.012],
      ],
      "front",
      GLASS,
      { glow: 0.72 }
    );
  }

  slab(
    [
      [0, foot, back],
      [0, foot, front],
      [0, top, front],
      [0, top, back],
    ],
    "left",
    WORKS.greenDark
  );
  slab(
    [
      [-0.012, foot + 0.16, back + 0.14],
      [-0.012, foot + 0.16, front - 0.14],
      [-0.012, top - 0.14, front - 0.14],
      [-0.012, top - 0.14, back + 0.14],
    ],
    "left",
    GLASS,
    { glow: 0.85 }
  );
  slab(
    [
      [0, top, front],
      [w, foot, front],
      [w, foot, back],
      [0, top, back],
    ],
    "up",
    WORKS.greenDeep
  );
  m.bar([0, top, front], [w, foot, front], 0.06, WORKS.greenDeep, { sides: 4 });
  m.bar([0, foot, front], [0, top, front], 0.06, WORKS.greenDeep, { sides: 4 });
  lamp([w / 2, 1.6], 2.6, 0xff_e0_a8, 0.35);
};

const sign = ({ m, written }: WorksKit, site: Site, name: string | null) => {
  const [x, y, z] = signIn(site);

  const print = written(name ?? WORDS.house, {
    at: [x, y, z + 0.13],
    font: FONTS.sign,
    glow: 0.9,
    high: SIGN.high * 1.1,
    ink: both(0xff_f0_c0, 0xff_e4_a4),
    isOneLine: true,
    most: SIGN.wide - 0.7,
  });

  m.box([print[0] + 0.6, SIGN.high, 0.1], WORKS.greenDeep, {
    at: [x, y, z + 0.06],
    bevel: 0.03,
  });

  for (const side of [-1, 1]) {
    m.box([print[0] + 0.7, 0.07, 0.16], WORKS.yellow, {
      at: [x, y + (side * SIGN.high) / 2, z + 0.07],
    });
  }
};

const sideWall = ({ m }: WorksKit, long: number) => {
  m.box([WALL.d, WALL.high, long], WORKS.wall, {
    at: [-WALL.d / 2, WALL.high / 2, long / 2],
  });
  m.box([0.05, DADO, long], WORKS.dado, {
    at: [-WALL.d - 0.02, DADO / 2, long / 2],
  });
  m.box([0.09, 0.09, long], WORKS.greenDark, {
    at: [-WALL.d - 0.04, DADO, long / 2],
  });
  m.box([WALL.d + 0.16, 0.24, long + 0.1], WORKS.greenDark, {
    at: [-WALL.d / 2, WALL.high + 0.12, long / 2],
    bevel: 0.03,
    top: WORKS.greenDeep,
  });
};

const door = ({ lamp, m }: WorksKit) => {
  const { d, high, leaf } = DOOR;
  const over = WALL.high - high;

  m.box([WALL.d, over, d], WORKS.wall, {
    at: [-WALL.d / 2, high + over / 2, d / 2],
  });
  m.box([WALL.d + 0.16, 0.24, d + 0.3], WORKS.greenDark, {
    at: [-WALL.d / 2, WALL.high + 0.12, d / 2],
    bevel: 0.03,
    top: WORKS.greenDeep,
  });
  m.box([WALL.d + 0.1, WALL.high, 0.26], WORKS.greenDark, {
    at: [-WALL.d / 2, WALL.high / 2, d + 0.1],
    bevel: 0.03,
  });
  m.bar(
    [-WALL.d - 0.12, high + 0.12, -3],
    [-WALL.d - 0.12, high + 0.12, d],
    0.05,
    WORKS.steelDark
  );
  m.box([0.1, high - 0.05, leaf], WORKS.ochre, {
    at: [-WALL.d - 0.14, high / 2 + 0.03, -1.5],
    bevel: 0.02,
  });

  for (const z of [-2.65, -1.5, -0.35]) {
    m.box([0.05, high - 0.05, 0.16], WORKS.ochreDark, {
      at: [-WALL.d - 0.21, high / 2 + 0.03, z],
    });
  }

  m.bar(
    [-WALL.d - 0.22, 0.2, -2.6],
    [-WALL.d - 0.22, high - 0.1, -0.4],
    0.07,
    WORKS.ochreDark,
    { sides: 4 }
  );
  lamp([-1.6, d / 2], 2.8, 0xff_dc_9c, 0.8);
};

/** The shell of the hall: its floor, its walls, the teeth of its roof, and the name of the house. */
export const hallPieces = ({ site }: Hall, name: string | null) => {
  const { main } = site;
  const { d, w } = main;
  const teeth = Math.max(2, Math.round(w / TOOTH.w));
  const wide = w / teeth;
  const [signX] = signIn(site);
  const doorAt = doorIn(site);

  return [
    {
      ...main,
      build: (kit) => {
        floor(kit, site);
      },
      key: "floor",
      x: 0,
      z: 0,
    },
    {
      w,
      build: (kit) => {
        wall(kit, w);
      },
      d: WALL.d,
      key: "wall",
      x: 0,
      z: 0,
    },
    {
      build: (kit) => {
        shifted(kit, [w, 0, 0], (own) => {
          sideWall(own, doorAt);
        });
      },
      d: doorAt,
      key: "side",
      w: WALL.d,
      x: w - WALL.d,
      z: 0,
    },
    {
      build: (kit) => {
        shifted(kit, [w, 0, doorAt], door);
      },
      d: DOOR.d,
      key: "door",
      w: WALL.d,
      x: w - WALL.d,
      z: doorAt,
    },
    {
      build: (kit) => {
        sign(kit, site, name);
      },
      d: WALL.d,
      key: "sign",
      w: SIGN.wide,
      x: signX - SIGN.wide / 2,
      z: 0,
    },
    ...Array.from(
      { length: teeth },
      (_, index) =>
        ({
          build: (kit) => {
            shifted(kit, [index * wide, 0, 0], (own) => {
              tooth(own, wide);
            });
          },
          d: WALL.d,
          key: `tooth:${index}`,
          w: wide,
          x: index * wide,
          z: 0,
        }) satisfies Piece<WorksKit>
    ),
    ...Array.from(
      { length: Math.round((w - TALLIES) / BUMPER) },
      (_, index) => {
        const x = (index + 0.5) * BUMPER;

        return {
          x,
          build: (kit) => {
            shifted(kit, [x, 0, d], bumper);
          },
          d: 0.2,
          key: `bumper:${index}`,
          w: 0.3,
          z: d,
        } satisfies Piece<WorksKit>;
      }
    ),
  ] satisfies readonly Piece<WorksKit>[];
};

/** Where along the wall at the back there is room between two machines, or beside the last. */
export const gapsIn = ({ across, first }: Site) =>
  Array.from({ length: across }, (_, at) => first + (at + 1) * CELL.w);
