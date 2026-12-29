import type { BoxKit } from "@/world/boxes/kit";
import { WORKS } from "@/world/boxes/palette";
import type { Board } from "@/world/boxes/palette";
import { FLOOR, SHUT, WALL } from "@/world/boxes/site";
import { SAYS, WORDS } from "@/world/boxes/words";
import { seedOf } from "@/world/engine/motion";
import type { Vec2, Vec3 } from "@/world/engine/types";
import { appInk } from "@/world/town/apps";
import { under } from "@/world/town/blocks";
import { mix, shade } from "@/world/town/ink";
import { chance } from "@/world/town/kit";
import type { Piece } from "@/world/town/kit";
import { SEAT } from "@/world/town/lots";
import type { Bench, Lot, Patch } from "@/world/town/plan";

const { PI } = Math;
const TOP = FLOOR + WALL.high;
const HALF = WALL.thick / 2;
const ROOMY = 5;

/** A lot with what the box of its machine is made of. */
export interface Boxed extends Lot {
  readonly made: Board;
}

const floorOf = ({ blot, board, m }: BoxKit, { d, made, w, x, z }: Boxed) => {
  const middle = x + w / 2;
  const y = FLOOR + 0.006;

  const [left, right, back, front] = [
    x + 0.14,
    x + w - 0.12,
    z + 0.1,
    z + d - 0.14,
  ];

  blot([middle, z + d / 2], [w + 0.4, d + 0.4], 0.6);
  board([w, FLOOR, d], made.wall, { at: [middle, FLOOR / 2, z + d / 2] });
  m.face(
    [
      [left, y, front],
      [right, y, front],
      [right, y, back],
      [left, y, back],
    ],
    made.mat
  );

  for (let at = left + 0.62; at < right - 0.1; at += 0.62) {
    m.face(
      [
        [at, y + 0.003, front],
        [at + 0.022, y + 0.003, front],
        [at + 0.022, y + 0.003, back],
        [at, y + 0.003, back],
      ],
      made.line
    );
  }

  for (let at = back + 0.62; at < front - 0.1; at += 0.62) {
    m.face(
      [
        [left, y + 0.003, at + 0.022],
        [right, y + 0.003, at + 0.022],
        [right, y + 0.003, at],
        [left, y + 0.003, at],
      ],
      made.line
    );
  }
};

const sideOf = (
  { m }: BoxKit,
  x: number,
  points: readonly Vec2[],
  {
    inside,
    isLeft,
    wall,
  }: Pick<Board, "inside" | "wall"> & { readonly isLeft: boolean }
) => {
  const at = (side: number) =>
    points.map(([z, y]) => [x + side * HALF, y, z] satisfies Vec3);

  m.face(at(1), isLeft ? inside : wall);
  m.face(at(-1).toReversed(), isLeft ? wall : inside);

  for (const [index, [z, y]] of points.entries()) {
    const [nextZ, nextY] = points[(index + 1) % points.length] ?? [z, y];

    m.face(
      [
        [x - HALF, y, z],
        [x + HALF, y, z],
        [x + HALF, nextY, nextZ],
        [x - HALF, nextY, nextZ],
      ],
      mix(wall, WORKS.kraftPale, 0.6)
    );
  }
};

const wallsOf = (kit: BoxKit, lot: Boxed) => {
  const { atlas, m } = kit;
  const { d, made, room, w, x, z } = lot;
  const front = z + d;
  const back = z;
  const seed = seedOf(room.name);

  sideOf(
    kit,
    x + HALF,
    [
      [front, 0],
      [front, FLOOR + 0.5],
      [front - 0.5, FLOOR + 0.62],
      [back + d * 0.3, TOP - 0.16],
      [back, TOP],
      [back, 0],
    ],
    { ...made, isLeft: true }
  );
  sideOf(
    kit,
    x + w - HALF,
    [
      [front, 0],
      [front, FLOOR + 0.2],
      [back + d * 0.34, FLOOR + WALL.near],
      [back + d * 0.06, FLOOR + WALL.high * 0.72],
      [back, TOP],
      [back, 0],
    ],
    { ...made, isLeft: false }
  );

  for (let index = 0; index * 1.9 < d - 3; index += 1) {
    m.group(
      {
        at: [x + WALL.thick + 0.012, FLOOR + 0.42, back + 1.35 + index * 1.9],
        turn: [0, PI / 2, (chance(index + seed * 9) - 0.5) * 0.14],
      },
      () => {
        m.sign(0.72, 0.586, atlas.sheet((index + Math.floor(seed * 9)) % 3), {
          glow: 0.15,
        });
      }
    );
  }
};

const TILT: Vec3 = [-0.24, 0, 0];

const backOf = ({ board }: BoxKit, { made, w }: Boxed, [middle, z]: Vec2) => {
  board([w, WALL.high, WALL.thick], made.inside, {
    at: [middle, FLOOR + WALL.high / 2, z + HALF],
  });

  board([w - 0.08, WALL.flap, 0.08], made.wall, {
    at: [middle, TOP + WALL.flap * 0.47, z - 0.07],
    glow: 0.4,
    turn: TILT,
  });
};

const nameOf = (
  { written }: BoxKit,
  { made, room, w }: Boxed,
  [middle, z]: Vec2
) => {
  written(room.name, {
    at: [middle, TOP + WALL.flap * 0.47 + 0.012, z - 0.022],
    back: made.wall,
    glow: 0.4,
    high: 0.84,
    ink: made.pen,
    most: w - 0.3,
    turn: TILT,
  });
};

const benchOf = (kit: BoxKit, { host, w, x, z }: Bench) => {
  const { atlas, blot, board, m } = kit;
  const ink = host === null ? WORKS.kraftDark : appInk(host);

  blot([x, z], [w + 0.2, 0.8], 0.6, FLOOR);
  m.box([w - 0.08, 0.3, 0.52], ink, { at: [x, FLOOR + 0.16, z], bevel: 0.02 });
  board([w, 0.06, 0.66], WORKS.paper, { at: [x, FLOOR + 0.36, z] });

  if (host !== null) {
    m.group({ at: [x + w / 2 - 0.32, FLOOR + 0.19, z + 0.28] }, () => {
      m.box([0.34, 0.34, 0.03], WORKS.paper, { bevel: 0.01 });
      m.sign(0.3, 0.3, atlas.plate(host), { at: [0, 0, 0.017], glow: 0.35 });
    });
  }
};

const GOODS: readonly ((kit: BoxKit, at: Vec3) => void)[] = [
  ({ m }, [x, y, z]) => {
    m.cyl(0.075, 0.17, WORKS.slate, { at: [x, y + 0.085, z], sides: 8 });
    m.bar([x, y + 0.1, z], [x + 0.05, y + 0.36, z - 0.02], 0.018, WORKS.yellow);
    m.bar([x, y + 0.1, z], [x - 0.05, y + 0.32, z + 0.02], 0.018, WORKS.mint);
  },
  ({ m }, [x, y, z]) => {
    m.box([0.2, 0.05, 0.2], WORKS.yellow, {
      at: [x, y + 0.025, z],
      turn: [0, 0.3, 0],
    });
  },
  ({ m }, at) => {
    m.lathe(
      [
        [0.06, 0],
        [0.115, 0],
        [0.115, 0.09],
        [0.06, 0.09],
      ],
      10,
      0xc9_9a_4a,
      { at, isFlat: true, isOpen: true }
    );
  },
];

const goodsPieces = (
  { w, x, z }: Bench,
  seed: number,
  keyOf: (part: string) => string
) => {
  const seats = Math.round((w + 0.1) / SEAT);

  return Array.from({ length: Math.max(0, seats - 1) }, (_, index) => {
    const good = GOODS[Math.floor(chance(index * 3 + seed) * 4)];
    const at = x + (index + 1 - seats / 2) * SEAT;

    return good === undefined
      ? []
      : [
          {
            z,
            build: (kit) => {
              good(kit, [at, FLOOR + 0.39, z - 0.04]);
            },
            d: 1,
            key: keyOf(String(index)),
            w: 1,
            x: at,
          } satisfies Piece<BoxKit>,
        ];
  }).flat();
};

const WRAP = 0.31;

const bubblesOf = ({ d, w }: Patch) =>
  [w, d].map((long) => Math.max(2, Math.round(long / WRAP)));

const matOf = ({ m }: BoxKit, mat: Patch) => {
  const { d, w, x, z } = mat;
  const y = FLOOR + 0.03;
  const [across = 2, down = 2] = bubblesOf(mat);

  m.box([w, 0.04, d], 0xd4_e8_f0, { at: [x, y - 0.012, z] });

  for (let index = 0; index < across * down; index += 1) {
    const column = index % across;
    const row = Math.floor(index / across);

    m.cyl(0.115, 0.035, 0xec_f7_fb, {
      at: [
        x - w / 2 + ((column + 0.5) * w) / across,
        y + 0.02,
        z - d / 2 + ((row + 0.5) * d) / down,
      ],
      end: 0.07,
      sides: 6,
    });
  }
};

const LONG = 0.72;
const DOWN = Math.atan2(FLOOR - 0.03, LONG);

const frontPieces = (
  { d, made, room, w, x, z }: Boxed,
  keyOf: (part: string) => string
) => {
  const seed = Math.floor(seedOf(room.name) * 12);
  const pen = mix(made.pen, made.wall, 0.3);
  const y = FLOOR / 2 + 0.035;
  const front = z + d + LONG / 2 + 0.02;

  const flat = {
    back: made.wall,
    ink: pen,
    turn: [DOWN - PI / 2, 0, 0],
  } as const;

  const across = (part: string, from: number, wide: number) => ({
    d: 1,
    key: keyOf(part),
    w: wide,
    x: from,
    z: z + d,
  });

  return [
    {
      ...across("front", x, w),
      build: ({ board }) => {
        board([w - 0.06, 0.05, LONG], made.wall, {
          at: [x + w / 2, FLOOR / 2 - 0.005, front],
          turn: [DOWN, 0, 0],
        });
      },
    },
    {
      ...across("front:prints", x, 1),
      build: ({ print }) => {
        print("up", 0.46, { ...flat, at: [x + 0.42, y, front] });
        print(seed % 2 === 0 ? "care" : "dry", 0.46, {
          ...flat,
          at: [x + 1, y, front],
        });
      },
    },
    ...(w > 3.6
      ? [
          {
            ...across("front:says", x + w - 1, 1),
            build: ({ written }) => {
              written(SAYS[seed % SAYS.length] ?? SAYS[0], {
                ...flat,
                at: [x + w - 1.32, y, front],
                high: 0.42,
                most: 2.2,
                pixels: 68,
                wide: 300,
              });
            },
          } satisfies Piece<BoxKit>,
        ]
      : []),
  ] satisfies readonly Piece<BoxKit>[];
};

const REACH = 1.5;

const lampPieces = ({ d, w, x, z }: Lot, keyOf: (part: string) => string) => {
  const rows = Math.max(1, Math.round((d - 1) / 2.7));

  return [
    ...Array.from({ length: rows }, (_, row) => {
      const at = z + ((row + 0.62) * d) / rows;

      return {
        x,
        build: ({ deskLamp, lamp }) => {
          deskLamp([x + HALF, FLOOR + 0.72, at], [REACH, 0], 3);
          lamp([x + w * 0.76, at], 2.4, 0xff_cc_8c, 0.5);
        },
        d: 1,
        key: keyOf(`lamp:${row}`),
        w: 1,
        z: at,
      } satisfies Piece<BoxKit>;
    }),
    ...(w < ROOMY
      ? []
      : [
          {
            z,
            build: ({ deskLamp }) => {
              deskLamp([x + w - 0.42, TOP, z + 0.05], [-0.5, 1], 3);
            },
            d: 1,
            key: keyOf("lamp:back"),
            w: 1,
            x: x + w - 1,
          } satisfies Piece<BoxKit>,
        ]),
  ];
};

const cableOf = ({ m }: BoxKit, [x, z]: Vec2, isIn: boolean) => {
  const way = isIn
    ? ([
        [0, 0.3, 0],
        [-0.22, 0.05, 0.1],
        [-0.42, 0.04, -0.5],
      ] as const)
    : ([
        [-0.12, 0.04, 0.5],
        [-0.36, 0.04, 0.7],
        [-0.42, 0.04, 0.3],
      ] as const);

  for (const [index, to] of way.entries()) {
    const from = way[index - 1];

    if (from !== undefined) {
      m.bar(
        [x + from[0], from[1], z + from[2]],
        [x + to[0], to[1], z + to[2]],
        0.032,
        WORKS.blue
      );
    }
  }

  if (!isIn) {
    m.box([0.13, 0.09, 0.16], WORKS.steel, { at: [x - 0.1, 0.05, z + 0.42] });
  }
};

const shutOf = (kit: BoxKit, lot: Boxed) => {
  const { blot, board, halo, m, print, written } = kit;
  const { made, room, standing } = lot;
  const isOff = standing === "off";
  const x = lot.x + lot.w / 2;
  const z = lot.z + lot.d / 2;
  const { d, high, w } = SHUT;
  const wall = isOff ? mix(made.wall, WORKS.grey, 0.62) : made.wall;
  const front = z + d / 2;

  blot([x, z], [w + 0.4, d + 0.4], 0.65);
  board([w, high, d], wall, { at: [x, high / 2, z] });
  m.box([0.34, high + 0.014, d + 0.014], isOff ? WORKS.steel : WORKS.tape, {
    at: [x + 0.62, high / 2, z],
  });
  m.box([w - 0.1, 0.012, 0.028], shade(wall, 0.62), { at: [x, high, z] });
  m.box([w * 0.92, 0.72, 0.02], WORKS.paper, {
    at: [x, high * 0.45, front + 0.012],
  });
  written(room.name, {
    at: [x, high * 0.45, front + 0.024],
    back: WORKS.paper,
    glow: isOff ? 0.1 : 0.4,
    high: 0.56,
    ink: isOff ? WORKS.slate : WORKS.ink,
    most: w * 0.88,
    wide: 420,
  });
  written(isOff ? WORDS.shut : WORDS.empty, {
    at: [x - 0.52, high + 0.012, z + 0.42],
    back: wall,
    high: 0.4,
    ink: mix(made.pen, wall, 0.25),
    most: 1.1,
    turn: [-PI / 2, 0, 0],
    wide: 320,
  });
  print("dry", 0.36, {
    at: [x - w / 2 + 0.36, high + 0.012, z - 0.5],
    back: wall,
    ink: mix(made.pen, wall, 0.25),
    turn: [-PI / 2, 0, 0],
  });
  m.box([0.03, 0.12, 0.12], isOff ? WORKS.ink : 0x7d_f0_b0, {
    at: [x + w / 2 + 0.01, high * 0.6, z + 0.2],
    shine: isOff ? 0 : 0.8,
  });

  if (!isOff) {
    halo([x + w / 2 + 0.1, high * 0.6, z + 0.2], 0.9, 0x7d_f0_b0, 0.4);
  }

  cableOf(kit, [x - w / 2, z - 0.3], !isOff);
};

const benchPieces = (
  { benches, room }: Lot,
  keyOf: (part: string) => string
) => {
  const had = new Map<string | null, number>();

  return benches.flatMap((bench) => {
    const { host, w, x, z } = bench;
    const own = had.get(host) ?? 0;
    const key = keyOf(`bench:${host ?? ""}:${own}`);

    had.set(host, own + 1);

    return [
      {
        ...under(key, { d: 1, w, x, z }),
        build: (kit) => {
          benchOf(kit, bench);
        },
      } satisfies Piece<BoxKit>,
      ...goodsPieces(
        bench,
        own * 11 + seedOf(room.name),
        (part) => `${key}/${part}`
      ),
    ];
  });
};

/** The box of one machine, in the pieces that keep their shape while the lot gets larger or smaller. */
export const lotPieces = (lot: Boxed) => {
  const { at, d, mat, room, standing, w, x, z } = lot;
  const keyOf = (part: string) => `lot:${room.name}/${part}`;
  const all = { d, w, x, z };

  if (standing !== "open") {
    return [
      {
        ...all,
        build: (kit) => {
          shutOf(kit, lot);
        },
        key: keyOf(standing),
      },
    ] satisfies readonly Piece<BoxKit>[];
  }

  return [
    {
      ...all,
      build: (kit) => {
        floorOf(kit, lot);
      },
      key: keyOf("floor"),
    },
    {
      ...all,
      build: (kit) => {
        wallsOf(kit, lot);
      },
      key: keyOf("walls"),
    },
    {
      ...all,
      build: (kit) => {
        backOf(kit, lot, [x + w / 2, z]);
      },
      d: 1,
      key: keyOf("back"),
    },
    {
      ...under(keyOf("sign"), { d: 1, w: 1, x: x + w / 2, z }),
      build: (kit) => {
        nameOf(kit, lot, [x + w / 2, z]);
      },
    },
    ...lampPieces(lot, keyOf),
    ...benchPieces(lot, keyOf),
    ...(mat === null
      ? []
      : [
          {
            ...under(keyOf(`mat:${bubblesOf(mat).join("x")}`), mat),
            build: (kit) => {
              matOf(kit, mat);
            },
          } satisfies Piece<BoxKit>,
        ]),
    ...frontPieces(lot, keyOf),
    {
      ...under(keyOf("bay"), { d: 1, w: 1, x: x + w - 0.7, z: z + d + 1.12 }),
      build: ({ flatOf, letters }) => {
        letters(
          String(at + 1).padStart(2, "0"),
          [x + w - 0.7, 0.006, z + d + 1.12],
          0.62,
          flatOf(WORKS.bark)
        );
      },
    },
  ] satisfies readonly Piece<BoxKit>[];
};
