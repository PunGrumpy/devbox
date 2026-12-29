import { seedOf } from "@/world/engine/motion";
import type { Vec3 } from "@/world/engine/types";
import { COUNTER, COVER, SLAB, STOREYS } from "@/world/hq/house";
import type { Wing } from "@/world/hq/house";
import { JOKES } from "@/world/hq/jokes";
import type { HouseKit } from "@/world/hq/kit";
import { HOUSE } from "@/world/hq/palette";
import type { Suite } from "@/world/hq/palette";
import { fillingIn, FILLINGS } from "@/world/hq/sets";
import type { Filling } from "@/world/hq/sets";
import { appInk } from "@/world/town/apps";
import { under } from "@/world/town/blocks";
import { both, mix, shade } from "@/world/town/ink";
import { chance } from "@/world/town/kit";
import type { Piece } from "@/world/town/kit";
import { SEAT } from "@/world/town/lots";
import type { Bench } from "@/world/town/plan";

const ROOM = STOREYS.rise - SLAB;
const EDGE = 0.09;
const DESK = 0.46;

/** The storey of a machine, with what it is done in. */
export interface Done extends Wing {
  /** Whether another machine is on the same storey to the right of this one. */
  readonly hasNext: boolean;
  readonly suite: Suite;
}

const floorOf = (kit: HouseKit, { d, suite, terrace, w, x, y, z }: Done) => {
  const { m } = kit;
  const [left, right] = [x + EDGE, x + w - EDGE];
  const front = z + d - 0.2;
  const edge = z + terrace - 0.1;

  m.box([right - left, 0.03, edge - z], suite.floor, {
    at: [(left + right) / 2, y + 0.012, (edge + z) / 2],
  });

  for (let at = z + 0.6; at < edge - 0.1; at += 0.86) {
    m.box([right - left, 0.006, 0.02], suite.joint, {
      at: [(left + right) / 2, y + 0.03, at],
    });
  }

  for (let at = left + 0.86; at < right - 0.1; at += 0.86) {
    m.box([0.02, 0.006, edge - z], suite.joint, {
      at: [at, y + 0.03, (edge + z) / 2],
    });
  }

  const lit = Math.max(1, Math.round((right - left) / 3));

  for (let index = 0; index < lit; index += 1) {
    kit.lamp(
      [left + ((index + 0.5) * (right - left)) / lit, front - 0.6],
      2.1,
      0xff_c8_7a,
      0.6,
      y
    );
  }

  const boards = Math.max(3, Math.round((front - edge) / 0.3));

  for (let index = 0; index < boards; index += 1) {
    const deep = (front - edge) / boards;

    m.box(
      [right - left, 0.028, deep - 0.022],
      index % 2 === 0 ? HOUSE.oak : mix(HOUSE.oak, HOUSE.oakPale, 0.4),
      {
        at: [(left + right) / 2, y + 0.012, edge + (index + 0.5) * deep],
      }
    );
  }
};

const LIT_WALL = 0.2;
const windowsIn = (w: number) => Math.max(1, Math.floor((w - 0.5) / 1.5));

const wallOf = (
  kit: HouseKit,
  { suite, w, x, y, z }: Done,
  isShut: boolean
) => {
  const { m, picture } = kit;
  const wall = isShut ? mix(suite.wall, HOUSE.slate, 0.55) : suite.wall;

  m.box([w - 0.02, ROOM, 0.1], wall, {
    at: [x + w / 2, y + ROOM / 2, z],
    glow: isShut ? 0 : LIT_WALL,
  });
  m.box([w - 0.1, 0.12, 0.03], shade(suite.floor, 0.8), {
    at: [x + w / 2, y + 0.06, z + 0.06],
  });

  const count = windowsIn(w);
  const step = (w - 0.3) / count;

  for (let index = 0; index < count; index += 1) {
    const at = x + 0.15 + (index + 0.5) * step;
    const wide = Math.min(1.16, step - 0.3);
    const drop = isShut ? 0.98 : 0.2 + chance(index * 5 + w) * 0.42;

    m.box([wide + 0.12, 1.2, 0.05], HOUSE.paper, {
      at: [at, y + 1.12, z + 0.06],
      bevel: 0.015,
    });
    picture("city", [wide, 1.08], {
      at: [at, y + 1.12, z + 0.09],
      glow: isShut ? 0.1 : 0.7,
      ink: isShut ? shade(HOUSE.night, 0.7) : HOUSE.night,
    });
    m.box([0.035, 1.08, 0.02], HOUSE.paper, { at: [at, y + 1.12, z + 0.1] });
    m.box(
      [wide + 0.05, drop, 0.035],
      isShut ? shade(suite.blind, 0.7) : suite.blind,
      {
        at: [at, y + 1.68 - drop / 2, z + 0.125],
        glow: isShut ? 0 : 0.24,
      }
    );

    for (let slat = 0.09; slat < drop; slat += 0.1) {
      m.box(
        [wide + 0.05, 0.014, 0.012],
        shade(suite.blind, isShut ? 0.5 : 0.8),
        {
          at: [at, y + 1.68 - slat, z + 0.146],
        }
      );
    }
  }
};

const nameOf = (
  { halo, lamp, written }: HouseKit,
  { d, room, standing, w, x, y, z }: Done
) => {
  const isOff = standing === "off";
  const front = z + d + 0.012;
  const middle = x + w / 2;

  const long = written(room.name, {
    at: [middle, y - SLAB / 2 + 0.05, front + 0.07],
    deep: 0.07,
    glow: isOff ? 0 : 1,
    high: 1.02,
    ink: isOff ? both(0x8a_90_9c, 0x3c_48_78) : both(0x2a_5c_a8, 0xff_ea_b8),
    isOneLine: true,
    most: w - 0.4,
  });

  if (!isOff) {
    halo(
      [middle, y - 0.1, front + 0.1],
      Math.min(4, long + 0.6),
      0xff_c8_70,
      0.3
    );
    lamp([middle, z + d + 0.5], 1.6, 0xff_d0_8a, 0.4, y - STOREYS.rise);
  }
};

const deskOf = (
  kit: HouseKit,
  { host, w, x, z }: Bench,
  y: number,
  suite: Suite
) => {
  const { atlas, blot, chair, flat, m } = kit;
  const front = z + 0.27;
  const seats = Math.round((w + 0.1) / SEAT);

  blot([x, z], [w + 0.1, 0.8], 0.5, y);
  m.box([w, 0.055, 0.62], HOUSE.paper, {
    at: [x, y + DESK, z],
    bevel: 0.02,
    front: HOUSE.oakPale,
  });
  m.box([w - 0.14, 0.3, 0.035], host === null ? suite.blind : appInk(host), {
    at: [x, y + DESK - 0.2, front - 0.04],
    bevel: 0.01,
  });

  for (const side of [-1, 1]) {
    m.box([0.05, DESK, 0.5], HOUSE.oak, {
      at: [x + side * (w / 2 - 0.08), y + DESK / 2, z],
    });
  }

  if (host !== null) {
    m.box([0.32, 0.32, 0.03], HOUSE.paper, {
      at: [x + w / 2 - 0.3, y + DESK - 0.2, front - 0.015],
      bevel: 0.01,
    });
    flat(
      [0.27, 0.27],
      0xff_ff_ff,
      {
        at: [x + w / 2 - 0.3, y + DESK - 0.2, front + 0.003],
        glow: 0.4,
      },
      atlas.plate(host)
    );
  }

  for (let index = 0; index < seats; index += 1) {
    chair([x + (index - (seats - 1) / 2) * SEAT, y, z - 0.72], suite.blind);
  }
};

const GOODS: readonly ((kit: HouseKit, at: Vec3) => void)[] = [
  ({ m }, [x, y, z]) => {
    m.cyl(0.06, 0.13, HOUSE.sky, {
      at: [x, y + 0.065, z],
      sides: 8,
      top: HOUSE.coffee,
    });
  },
  ({ m }, [x, y, z]) => {
    m.lathe(
      [
        [0.03, 0],
        [0.085, 0.05],
        [0.075, 0.19],
        [0.02, 0.23],
      ],
      7,
      HOUSE.coffee,
      {
        at: [x, y, z],
        isFlat: true,
        paint: (up) => (up > 0.62 ? 0xe8_f0_f4 : 0x7a_48_28),
      }
    );
    m.bar([x, y + 0.14, z], [x + 0.05, y + 0.36, z], 0.012, HOUSE.leafPale);
  },
  ({ m }, [x, y, z]) => {
    for (const [index, ink] of [
      HOUSE.paper,
      HOUSE.sky,
      HOUSE.cream,
      HOUSE.yellow,
    ].entries()) {
      m.box([0.24, 0.035, 0.18], ink, {
        at: [x, y + 0.02 + index * 0.036, z],
        turn: [0, chance(index + x) * 0.5 - 0.25, 0],
      });
    }
  },
  ({ plant }, at) => {
    plant(at, 0.36, { kind: 1, potInk: HOUSE.yellow, seed: at[0] });
  },
];

const goodsPieces = (
  { w, x, z }: Bench,
  y: number,
  seed: number,
  keyOf: (part: string) => string
) => {
  const seats = Math.round((w + 0.1) / SEAT);

  return Array.from({ length: Math.max(0, seats - 1) }, (_, index) => {
    const good = GOODS[Math.floor(chance(index * 3 + seed) * 5)];
    const at = x + (index + 1 - seats / 2) * SEAT;

    return good === undefined
      ? []
      : [
          {
            y,
            z,
            build: (kit) => {
              good(kit, [at, y + DESK + 0.028, z - 0.05]);
            },
            d: 1,
            key: keyOf(String(index)),
            w: 1,
            x: at,
          } satisfies Piece<HouseKit>,
        ];
  }).flat();
};

const benchPieces = (
  { benches, room, suite, y }: Done,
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
        y,
        build: (kit) => {
          deskOf(kit, bench, y, suite);
        },
      } satisfies Piece<HouseKit>,
      ...goodsPieces(
        bench,
        y,
        own * 11 + seedOf(room.name),
        (part) => `${key}/${part}`
      ),
    ];
  });
};

const lampPieces = ({ w, x, y, z }: Done, keyOf: (part: string) => string) => {
  const count = Math.max(1, Math.round(w / 2.7));

  return Array.from({ length: count }, (_, index) => {
    const at = x + ((index + 0.5) * w) / count;

    return {
      y,
      z,
      build: ({ pendant }) => {
        pendant([at, y + 1.68, z + 1.22], y + ROOM, y, {
          power: 0.86,
          radius: 2.7,
        });
      },
      d: 1,
      key: keyOf(`lamp:${index}`),
      w: 1,
      x: at,
    } satisfies Piece<HouseKit>;
  });
};

const shutOf = (kit: HouseKit, done: Done) => {
  const { chair, m } = kit;
  const { suite, w, x, y, z } = done;
  const middle = x + w / 2;
  const desk = z + COUNTER + 1.1;
  const wide = Math.min(w - 0.9, 3.2);
  const isOff = done.standing === "off";
  const dim = (ink: number) => (isOff ? mix(ink, HOUSE.slate, 0.45) : ink);

  m.box([w - EDGE * 2, 0.03, done.d - 0.2], dim(suite.floor), {
    at: [middle, y + 0.012, z + done.d / 2 - 0.1],
  });
  wallOf(kit, done, isOff);
  m.box([wide, 0.055, 0.62], dim(HOUSE.paper), {
    at: [middle, y + DESK, desk],
    bevel: 0.02,
  });

  for (const side of [-1, 1]) {
    m.box([0.05, DESK, 0.5], dim(HOUSE.oak), {
      at: [middle + side * (wide / 2 - 0.08), y + DESK / 2, desk],
    });
  }

  const chairs = Math.max(1, Math.floor(wide / 0.95));

  for (let index = 0; index < chairs; index += 1) {
    const at = middle + (index - (chairs - 1) / 2) * 0.95;

    if (isOff) {
      m.group(
        { at: [at, y + DESK + 0.44, desk], turn: [Math.PI, 0.3, 0] },
        () => {
          chair([0, 0, 0], dim(suite.blind));
        }
      );
    } else {
      chair([at, y, desk - 0.7], suite.blind);
    }
  }
};

const partOf = ({ d, terrace, w, x, y, z }: Done, { m }: HouseKit) => {
  const at = x + w;

  m.box([0.08, 1.5, COVER - 0.1], HOUSE.wall, {
    at: [at, y + 0.75, z + (COVER - 0.1) / 2],
    bevel: 0.02,
  });

  const from = z + terrace + 0.5;
  const long = z + d - 0.32 - from;

  m.box([0.26, 0.28, long], HOUSE.pot, {
    at: [at, y + 0.15, from + long / 2],
    bevel: 0.03,
  });

  for (let index = 0; index < Math.floor(long / 0.5); index += 1) {
    m.ball(1, index % 2 === 0 ? HOUSE.leaf : HOUSE.leafDark, {
      at: [at, y + 0.4, from + 0.26 + index * 0.5],
      isFlat: true,
      rings: 4,
      scale: [0.2, 0.24, 0.29],
      sides: 7,
    });
  }
};

const fillingPieces = (
  { d, free, suite, terrace, y, z }: Done,
  turn: number,
  keyOf: (part: string) => string
) =>
  (
    [
      [FILLINGS.inside, "left", z + COUNTER + 0.82],
      [FILLINGS.inside, "right", z + COUNTER + 0.82],
      [FILLINGS.terrace, "terrace", z + (terrace + d) / 2 + 0.16],
    ] satisfies readonly [readonly Filling[], keyof Done["free"], number][]
  ).flatMap(([fillings, name, front], index) => {
    const [from, until] = free[name];
    const at = fillingIn(fillings, until - from, turn + index);
    const filling = fillings[at ?? -1];
    const x = (from + until) / 2;

    return filling === undefined
      ? []
      : [
          {
            y,
            build: (kit) => {
              filling.build(kit, [x, y, front], suite);
            },
            d: 1,
            key: keyOf(`${name}:${at}`),
            w: 1,
            x: x - 0.5,
            z: front - 0.5,
          } satisfies Piece<HouseKit>,
        ];
  });

/** The storey of one machine, in the pieces that keep their shape while it gets larger or smaller. */
export const wingPieces = (done: Done) => {
  const { d, hasNext, part, room, standing, w, x, y, z } = done;
  const keyOf = (name: string) => `lot:${room.name}:${part}/${name}`;
  const all = { d, w, x, y, z };
  const seed = seedOf(room.name) + part * 0.37;

  const name = {
    ...under(keyOf(`name:${standing}`), { d: 1, w: 1, x: x + w / 2, z: z + d }),
    y,
    build: (kit) => {
      nameOf(kit, done);
    },
  } satisfies Piece<HouseKit>;

  const wall = hasNext
    ? [
        {
          ...all,
          build: (kit) => {
            partOf(done, kit);
          },
          key: keyOf("part"),
        } satisfies Piece<HouseKit>,
      ]
    : [];

  if (standing !== "open") {
    return [
      {
        ...all,
        build: (kit) => {
          shutOf(kit, done);
        },
        key: keyOf(standing),
      },
      name,
      ...wall,
      ...(standing === "off" ? [] : lampPieces(done, keyOf)),
    ] satisfies readonly Piece<HouseKit>[];
  }

  return [
    {
      ...all,
      build: (kit) => {
        floorOf(kit, done);
      },
      key: keyOf("floor"),
    },
    {
      ...all,
      build: (kit) => {
        wallOf(kit, done, false);
      },
      key: keyOf(`wall:${windowsIn(w)}`),
    },
    name,
    ...wall,
    ...lampPieces(done, keyOf),
    ...benchPieces(done, keyOf),
    ...fillingPieces(done, Math.floor(seed * 31), keyOf),
    ...JOKES.flatMap((joke, index) =>
      joke.fits(done, seed, index)
        ? [
            {
              ...under(keyOf(`joke:${index}`), {
                d: 1,
                w: 1,
                ...joke.at(done),
              }),
              y,
              build: (kit) => {
                joke.build(kit, done);
              },
            } satisfies Piece<HouseKit>,
          ]
        : []
    ),
  ] satisfies readonly Piece<HouseKit>[];
};

/** Where something stands on a storey, from its back left corner. */
export type Spot = (done: Done) => { readonly x: number; readonly z: number };

/** What stands on a storey for no reason of work. */
export interface Joke {
  readonly at: Spot;
  readonly build: (kit: HouseKit, done: Done) => void;
  readonly fits: (done: Done, seed: number, index: number) => boolean;
}
