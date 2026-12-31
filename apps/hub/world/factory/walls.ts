import { DOOR, doorIn, endOf, WALL } from "@/world/factory/floor";
import type { Hall, Site } from "@/world/factory/floor";
import { gapsIn } from "@/world/factory/hall";
import { shifted } from "@/world/factory/kit";
import type { WorksKit } from "@/world/factory/kit";
import { WORKS } from "@/world/factory/palette";
import { WORDS } from "@/world/factory/words";
import { both, shade } from "@/world/town/ink";
import type { Piece } from "@/world/town/kit";

const { PI } = Math;
const ROOMY = 4.6;

const lockers = ({ blot, m }: WorksKit) => {
  blot([0, 0.4], [2.6, 1], 0.36);

  for (const [index, ink] of [
    WORKS.greenDark,
    WORKS.green,
    WORKS.greenDark,
  ].entries()) {
    const x = (index - 1) * 0.66;

    m.box([0.64, 1.72, 0.56], ink, { at: [x, 0.94, 0.3], bevel: 0.03 });

    for (const y of [1.5, 1.4, 1.3]) {
      m.box([0.34, 0.035, 0.02], WORKS.greenDeep, { at: [x, y, 0.585] });
    }

    m.box([0.05, 0.16, 0.05], WORKS.brass, { at: [x + 0.22, 0.96, 0.59] });
  }

  m.box([2.02, 0.08, 0.6], WORKS.greenDeep, { at: [0, 0.05, 0.3] });

  for (const side of [-1, 1]) {
    m.box([0.17, 0.26, 0.2], 0x5c_44_34, {
      at: [-0.66 + side * 0.11, 1.93, 0.28],
      bevel: 0.03,
    });
    m.box([0.17, 0.12, 0.34], 0x5c_44_34, {
      at: [-0.66 + side * 0.11, 1.86, 0.36],
      bevel: 0.03,
    });
  }
};

const toolBoard = ({ m, slab }: WorksKit) => {
  const ink = WORKS.cream;

  m.box([1.9, 1.3, 0.08], WORKS.ochre, { at: [0, 1.5, 0.05], bevel: 0.02 });
  m.box([1.78, 1.18, 0.02], WORKS.pine, { at: [0, 1.5, 0.095] });
  m.box([0.09, 0.72, 0.05], WORKS.pineDark, { at: [-0.66, 1.42, 0.13] });
  m.box([0.34, 0.17, 0.08], WORKS.steelDark, { at: [-0.66, 1.84, 0.14] });
  m.box([0.09, 0.62, 0.05], WORKS.steelDark, { at: [-0.18, 1.46, 0.13] });

  for (const y of [1.12, 1.82]) {
    m.cyl(0.12, 0.05, WORKS.steelDark, {
      at: [-0.18, y, 0.13],
      sides: 6,
      turn: [PI / 2, 0, 0],
    });
  }

  slab(
    [
      [0.14, 1.94, 0.13],
      [0.14, 1.66, 0.13],
      [0.8, 1.78, 0.13],
      [0.8, 1.9, 0.13],
    ],
    "front",
    WORKS.steel
  );
  m.box([0.2, 0.26, 0.06], WORKS.pineDark, { at: [0.16, 1.8, 0.13] });

  for (const [x, y, wide, high] of [
    [0.3, 1.2, 0.05, 0.42],
    [0.6, 1.2, 0.05, 0.42],
    [0.45, 1.42, 0.35, 0.05],
    [0.45, 0.98, 0.35, 0.05],
  ] as const) {
    m.box([wide, high, 0.015], ink, { at: [x, y, 0.11] });
  }
};

const bench = ({ blot, m }: WorksKit) => {
  blot([0, 0.45], [2.6, 1.2], 0.36);
  m.box([2.1, 0.12, 0.8], WORKS.pine, {
    at: [0, 0.82, 0.45],
    bevel: 0.03,
    top: WORKS.pinePale,
  });

  for (const side of [-1, 1]) {
    m.box([0.14, 0.76, 0.6], WORKS.pineDark, { at: [side * 0.9, 0.38, 0.45] });
  }

  m.box([1.7, 0.1, 0.5], WORKS.pineDark, { at: [0, 0.24, 0.45] });
  m.box([0.32, 0.26, 0.26], WORKS.steelDark, {
    at: [0.62, 1, 0.56],
    bevel: 0.03,
  });
  m.bar([0.62, 0.98, 0.7], [0.62, 0.98, 0.94], 0.035, WORKS.steel);
  m.cyl(0.11, 0.24, both(0xe8_e0_cc, 0xc8_c0_ac), {
    at: [-0.6, 1, 0.5],
    sides: 9,
  });
};

const buckets = ({ blot, m }: WorksKit) => {
  blot([0, 0.35], [2.2, 0.8], 0.24);

  for (const side of [-1, 1]) {
    m.box([0.1, 1.24, 0.1], WORKS.greenDark, { at: [side * 0.95, 0.62, 0.3] });
  }

  m.bar([-1.02, 1.22, 0.3], [1.02, 1.22, 0.3], 0.05, WORKS.greenDark);

  for (const x of [-0.6, 0, 0.6]) {
    m.hang([x - 0.2, 1, 0.3], [x + 0.2, 1, 0.3], {
      ink: WORKS.steel,
      radius: 0.018,
      sag: -0.2,
      steps: 4,
    });
    m.cyl(0.17, 0.42, WORKS.yellow, {
      at: [x, 0.8, 0.3],
      end: 0.24,
      sides: 12,
      top: WORKS.pinePale,
    });
  }
};

const clock = ({ m }: WorksKit) => {
  m.cyl(0.62, 0.12, WORKS.greenDeep, {
    at: [0, 0, 0.06],
    sides: 22,
    turn: [PI / 2, 0, 0],
  });
  m.cyl(0.53, 0.02, WORKS.cream, {
    at: [0, 0, 0.13],
    glow: 0.35,
    sides: 22,
    turn: [PI / 2, 0, 0],
  });

  for (let hour = 0; hour < 12; hour += 1) {
    const turn = (hour / 12) * PI * 2;

    m.box([0.05, hour % 3 === 0 ? 0.14 : 0.08, 0.01], WORKS.coal, {
      at: [Math.sin(turn) * 0.43, Math.cos(turn) * 0.43, 0.145],
      turn: [0, 0, -turn],
    });
  }

  for (const [turn, long, wide] of [
    [-0.9, 0.26, 0.07],
    [2.1, 0.38, 0.05],
  ] as const) {
    m.box([wide, long, 0.012], WORKS.coal, {
      at: [Math.sin(turn) * long * 0.45, Math.cos(turn) * long * 0.45, 0.155],
      turn: [0, 0, -turn],
    });
  }

  m.cyl(0.05, 0.03, WORKS.yellow, {
    at: [0, 0, 0.16],
    sides: 8,
    turn: [PI / 2, 0, 0],
  });
};

const notice = ({ m, written }: WorksKit) => {
  m.box([2.2, 1.3, 0.1], WORKS.yellow, { at: [0, 0, 0.05], bevel: 0.03 });
  m.box([2.04, 1.14, 0.02], WORKS.greenDeep, { at: [0, 0, 0.105] });
  written(WORDS.care, {
    at: [0, 0.2, 0.125],
    glow: 0.8,
    high: 0.62,
    ink: WORKS.yellow,
    isOneLine: true,
    most: 1.86,
  });
  written(WORDS.instead, {
    at: [0, -0.3, 0.125],
    glow: 0.6,
    high: 0.44,
    ink: WORKS.cream,
    isOneLine: true,
    most: 1.5,
  });
};

const drums = ({ blot, m }: WorksKit) => {
  blot([0, 0], [1.7, 2.6], 0.42);

  for (const [x, z, ink] of [
    [0.1, -0.72, WORKS.greenDark],
    [-0.22, 0.06, WORKS.green],
    [0.42, 0.14, WORKS.ochre],
  ] as const) {
    m.cyl(0.36, 1, ink, {
      at: [x, 0.5, z],
      sides: 16,
      top: shade(ink, 0.8),
    });

    for (const y of [0.04, 0.36, 0.68, 0.98]) {
      m.lathe(
        [
          [0.36, -0.03],
          [0.39, 0],
          [0.36, 0.03],
        ],
        16,
        shade(ink, 1.1),
        { at: [x, y, z], isOpen: true }
      );
    }

    m.cyl(0.05, 0.04, WORKS.brass, { at: [x + 0.16, 1.01, z + 0.1], sides: 7 });
  }

  m.group({ at: [0, 0, 1], turn: [0, 0.2, 0] }, () => {
    m.cyl(0.24, 0.36, WORKS.yellow, {
      at: [0, 0.18, 0],
      end: 0.3,
      sides: 12,
      top: 0x6c_a4_a8,
    });
    m.bar([0.02, 0.2, 0], [-0.24, 1.72, -0.2], 0.03, WORKS.pine);
  });
};

interface Hung {
  readonly high: number;
  readonly key: string;
  readonly make: (kit: WorksKit) => void;
  readonly z: number;
}

const hungOn = (wide: number, { high, key, make, z }: Hung) =>
  ({
    z: z - 1.1,
    build: (kit) => {
      shifted(kit, [wide - WALL.d, high, z], (own) => {
        own.facing([0, 0], "left", () => {
          make(own);
        });
      });
    },
    d: 2.2,
    key: `side:${key}`,
    w: 0.3,
    x: wide - WALL.d - 0.3,
  }) satisfies Piece<WorksKit>;

const hungAlong = (site: Site) => {
  const { w } = site.main;
  const room = doorIn(site) - DOOR.leaf - 0.4;

  return room > ROOMY
    ? [
        hungOn(w, { high: 2.35, key: "notice", make: notice, z: room * 0.3 }),
        hungOn(w, { high: 2.5, key: "clock", make: clock, z: room * 0.76 }),
      ]
    : [hungOn(w, { high: 2.5, key: "clock", make: clock, z: room * 0.55 })];
};

/** What stands along the walls, a few things of a middle size, each known by its outline. */
export const wallPieces = ({ site }: Hall) => {
  const { main } = site;
  const gaps = gapsIn(site);
  const stands = Math.min(6.9, endOf(site) - 1.45);

  const groups = [
    (kit: WorksKit) => {
      lockers(kit);
    },
    (kit: WorksKit) => {
      bench(kit);
      toolBoard(kit);
    },
    (kit: WorksKit) => {
      buckets(kit);
    },
  ];

  return [
    ...gaps.map((gap, index) => {
      const isLast = index === gaps.length - 1;
      const x = isLast ? gap + 0.7 : gap;
      const make = groups[isLast ? 1 : (index % 2) * 2] ?? lockers;

      return {
        build: (kit) => {
          shifted(kit, [x, 0, WALL.d], make);
        },
        d: 0.9,
        key: isLast ? "group:last" : `group:${index}`,
        w: 2.1,
        x: x - 1.05,
        z: WALL.d,
      } satisfies Piece<WorksKit>;
    }),
    ...hungAlong(site),
    {
      build: (kit) => {
        shifted(kit, [0.85, 0, stands], drums);
      },
      d: 2.6,
      key: "group:drums",
      w: 1.5,
      x: 0.1,
      z: stands - 1.3,
    } satisfies Piece<WorksKit>,
    {
      build: (kit) => {
        shifted(kit, [main.w - WALL.d, 0, 5.2], (own) => {
          own.facing([0, 0], "left", () => {
            buckets(own);
          });
        });
      },
      d: 2.1,
      key: "group:side",
      w: 0.6,
      x: main.w - WALL.d - 0.6,
      z: 4.15,
    } satisfies Piece<WorksKit>,
  ];
};
