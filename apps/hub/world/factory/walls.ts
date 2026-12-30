import { WALL } from "@/world/factory/floor";
import type { Hall } from "@/world/factory/floor";
import { gapsIn } from "@/world/factory/hall";
import { shifted } from "@/world/factory/kit";
import type { WorksKit } from "@/world/factory/kit";
import { WORKS } from "@/world/factory/palette";
import { both } from "@/world/town/ink";
import type { Piece } from "@/world/town/kit";

const { PI } = Math;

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

/** What stands along the walls, a few things of a middle size, each known by its outline. */
export const wallPieces = ({ site }: Hall) => {
  const { main } = site;
  const gaps = gapsIn(site);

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
