import { clamp } from "@/world/engine/motion";
import type { Now, Vec3 } from "@/world/engine/types";
import type { WorksAtlas } from "@/world/factory/atlas";
import { DEEP, TRACK } from "@/world/factory/floor";
import type { Hall, Site } from "@/world/factory/floor";
import { shifted } from "@/world/factory/kit";
import type { WorksKit } from "@/world/factory/kit";
import { WORKS } from "@/world/factory/palette";
import { WORDS } from "@/world/factory/words";
import { both } from "@/world/town/ink";
import type { Piece } from "@/world/town/kit";
import { createMesher } from "@/world/town/mesher";
import type { Mesher } from "@/world/town/mesher";
import type { Put, Ridden, Ride } from "@/world/town/trade";

const { PI } = Math;

/** How long the train is away, and how long it waits for more work before that. */
export const RIDE = { away: 12.5, boards: 2 } as const;

const AT = { back: 7.4, down: 12, gone: 6.4, up: 1.1 };
const WIDE = 7;
const LONG = 8;
const VAN = 2.55;
const ENGINE = 5.25;
const BED = 0.66;
const SIDES = [-1, 1] as const;
const ACROSS = [PI / 2, 0, 0] as const;
const ALONG = [0, 0, PI / 2] as const;
const PUFFS = 4;

const AXLES = [
  [-0.72, 0.25],
  [0.72, 0.25],
  [VAN - 0.62, 0.25],
  [VAN + 0.62, 0.25],
  [ENGINE - 0.72, 0.4],
  [ENGINE + 0.34, 0.4],
] as const;

const wagon = (m: Mesher) => {
  m.box([2.3, 0.14, 1.16], WORKS.greenDeep, { at: [0, 0.46, 0] });
  m.box([2.42, 0.12, 1.3], WORKS.pine, {
    at: [0, BED - 0.06, 0],
    bevel: 0.02,
    top: WORKS.pinePale,
  });

  for (const x of [-0.8, -0.4, 0, 0.4, 0.8]) {
    m.box([0.02, 0.004, 1.28], WORKS.pineDark, { at: [x, BED + 0.002, 0] });
  }

  for (const side of SIDES) {
    m.box([2.42, 0.2, 0.07], WORKS.yellow, {
      at: [0, BED + 0.08, side * 0.64],
      bevel: 0.015,
    });
    m.box([0.07, 0.42, 1.3], WORKS.ochre, {
      at: [side * 1.2, BED + 0.18, 0],
      bevel: 0.015,
    });
  }
};

const van = (m: Mesher) => {
  m.group({ at: [VAN, 0, 0] }, () => {
    m.box([2.2, 0.14, 1.16], WORKS.greenDeep, { at: [0, 0.46, 0] });
    m.box([2.1, 1.02, 1.2], WORKS.ochre, { at: [0, 1.1, 0], bevel: 0.03 });

    for (const side of SIDES) {
      for (const x of [-0.72, 0.72]) {
        m.box([0.5, 0.86, 0.03], WORKS.ochreDark, {
          at: [x, 1.1, side * 0.605],
        });
      }

      m.box([0.82, 0.88, 0.05], WORKS.pine, { at: [0, 1.1, side * 0.61] });
      m.box([0.06, 0.3, 0.05], WORKS.coal, { at: [0.3, 1.1, side * 0.64] });
    }

    m.lathe(
      [
        [0.72, -1.14],
        [0.72, 1.14],
      ],
      12,
      WORKS.greenDeep,
      {
        arc: PI,
        at: [0, 1.6, 0],
        scale: [0.36, 1, 1],
        turn: [0, 0, PI / 2],
      }
    );
  });
};

const engine = (m: Mesher, atlas: WorksAtlas) => {
  const print = atlas.card("engine", WORDS.engine, {
    back: "#ffc81c",
    high: 72,
    ink: "#24403a",
    wide: 168,
  });

  m.group({ at: [ENGINE, 0, 0] }, () => {
    m.box([2.9, 0.16, 1.2], WORKS.greenDeep, { at: [0, 0.66, 0], bevel: 0.02 });
    m.box([2.94, 0.06, 1.24], WORKS.yellow, { at: [0, 0.76, 0] });
    m.cyl(0.43, 1.9, WORKS.green, {
      at: [0.4, 1.22, 0],
      sides: 16,
      turn: ALONG,
    });

    for (const x of [-0.1, 0.5, 1.02]) {
      m.cyl(0.445, 0.06, WORKS.brass, {
        at: [x, 1.22, 0],
        sides: 16,
        turn: ALONG,
      });
    }

    m.cyl(0.46, 0.2, WORKS.greenDeep, {
      at: [1.3, 1.22, 0],
      sides: 16,
      turn: ALONG,
    });
    m.cyl(0.3, 0.05, WORKS.steelDark, {
      at: [1.42, 1.22, 0],
      sides: 14,
      turn: ALONG,
    });
    m.cyl(0.11, 0.1, WORKS.lit, {
      at: [1.44, 1.72, 0],
      shine: 0.9,
      sides: 10,
      turn: ALONG,
    });
    m.cyl(0.13, 0.42, WORKS.greenDeep, { at: [1.12, 1.82, 0], sides: 12 });
    m.cyl(0.15, 0.16, WORKS.brass, {
      at: [1.12, 2.08, 0],
      end: 0.22,
      sides: 12,
    });
    m.cyl(0.2, 0.2, WORKS.brass, { at: [0.5, 1.68, 0], end: 0.17, sides: 12 });
    m.ball(0.18, WORKS.brass, { at: [0.5, 1.78, 0], rings: 5, sides: 12 });

    for (const side of SIDES) {
      m.box([1.3, 0.62, 0.24], WORKS.yellow, {
        at: [0.16, 1.06, side * 0.48],
        bevel: 0.05,
      });
      m.sign(0.66, 0.66 / print.ratio, print, {
        at: [0.16, 1.07, side * 0.606],
        glow: 0.4,
        turn: [0, side > 0 ? 0 : PI, 0],
      });
      m.box([0.12, 0.3, 0.06], WORKS.coal, { at: [1.47, 0.66, side * 0.4] });
    }

    m.box([1, 0.62, 1.2], WORKS.yellow, { at: [-0.92, 1.06, 0], bevel: 0.04 });

    for (const [x, z] of [
      [-1.36, 0.54],
      [-0.5, 0.54],
      [-1.36, -0.54],
      [-0.5, -0.54],
    ] as const) {
      m.box([0.12, 0.62, 0.12], WORKS.yellow, { at: [x, 1.62, z] });
    }

    m.box([0.7, 0.5, 0.9], WORKS.greenDeep, { at: [-0.92, 1.4, 0] });
    m.box([1.2, 0.12, 1.4], WORKS.greenDeep, {
      at: [-0.92, 1.98, 0],
      bevel: 0.05,
      top: WORKS.greenDark,
    });
  });
};

const wheels = (m: Mesher, radius: number) => {
  for (const side of SIDES) {
    m.cyl(radius, 0.09, WORKS.coal, {
      at: [0, 0, side * 0.5],
      sides: 14,
      turn: ACROSS,
    });
    m.cyl(radius * 0.72, 0.1, WORKS.brass, {
      at: [0, 0, side * 0.505],
      sides: 14,
      turn: ACROSS,
    });
    m.box([radius * 1.3, radius * 0.24, 0.11], WORKS.coal, {
      at: [0, 0, side * 0.51],
    });
    m.box([radius * 0.24, radius * 1.3, 0.11], WORKS.coal, {
      at: [0, 0, side * 0.51],
    });
  }
};

const goneAt = (gone: number) => {
  if (gone < AT.up || gone >= AT.down) {
    return 0;
  }

  if (gone < AT.gone) {
    return clamp((gone - AT.up) / (AT.gone - AT.up), 0, 1) ** 2;
  }

  return gone < AT.back
    ? null
    : -((1 - clamp((gone - AT.back) / (AT.down - AT.back), 0, 1)) ** 2);
};

const puffAt = (gone: number, index: number) => {
  const part = clamp((gone - 0.15 - index * 0.22) / 1.3, 0, 1);
  const large = part <= 0 || part >= 1 ? 0.0001 : Math.sin(part * PI) * 0.34;

  return {
    at: [ENGINE + 0.5 - part * 0.5, 2.05 + part * 1.5, 0],
    size: [large, large, large],
    turn: [0, 0, 0],
  } satisfies Put;
};

const ridden = (since: number, { bay }: Hall, { out }: Now) => {
  const gone = since - RIDE.boards;
  const isAway = gone >= 0 && gone < RIDE.away;
  const part = goneAt(isAway ? gone : -1);
  const at = [bay.x, TRACK.rail, bay.z] satisfies Vec3;
  const [x, y, z] = at;

  const reach = (side: number) =>
    Math.max(1, out(at, [side * LONG, 0, 0], WIDE)) * LONG;

  const far = part === null ? 0 : part * reach(part < 0 ? -1 : 1);

  return {
    at: [x + far, y, z],
    halos: [
      {
        at: [ENGINE + 1.55, 1.72, 0],
        hex: 0xff_e4_a0,
        power: 0.6,
        size: 1.4,
      },
    ],
    isLoaded: gone < AT.gone,
    isSeen: part !== null,
    parts: [
      ...AXLES.map(
        ([off, radius]) =>
          ({
            at: [off, radius, 0],
            turn: [0, 0, -far / radius],
          }) satisfies Put
      ),
      ...Array.from({ length: PUFFS }, (_, index) =>
        puffAt(isAway ? gone : -1, index)
      ),
    ],
    shade: {
      at: [x + far + VAN, DEEP, z],
      power: 0.5,
      size: [5.2, 1.1],
    },
    turn: [0, 0, 0],
  } satisfies Ridden;
};

/** The small goods train at the edge of the floor, which takes merged work away and comes back for more. */
export const goodsTrain = (atlas: WorksAtlas) =>
  ({
    ...RIDE,
    ridden,
    geometry: () => {
      const m = createMesher(atlas.white);

      wagon(m);
      van(m);
      engine(m, atlas);

      for (const x of [1.3, VAN + 1.25]) {
        m.box([0.42, 0.08, 0.08], WORKS.coal, { at: [x, 0.5, 0] });
      }

      for (const [index, [, radius]] of AXLES.entries()) {
        m.part(index + 1, () => {
          wheels(m, radius);
        });
      }

      for (let index = 0; index < PUFFS; index += 1) {
        m.part(AXLES.length + 1 + index, () => {
          m.ball(1, both(0xff_ff_ff, 0xdc_e4_e0), {
            glow: 0.3,
            rings: 5,
            sides: 9,
          });
        });
      }

      return m.build();
    },
    loadAt: (index) =>
      [
        ((index % 3) - 1) * 0.74,
        BED + 0.02 + Math.floor(index / 6) * 0.36,
        (Math.floor(index / 3) % 2) * -0.56 + 0.28,
      ] satisfies Vec3,
    parts: AXLES.length + PUFFS,
  }) satisfies Ride<Hall>;

const FADE = 10;
const APART = 0.72;
const GAUGE = 0.5;
const BITS = 5;

const rails = ({ m }: WorksKit, long: number) => {
  for (const side of SIDES) {
    m.box([long, 0.1, 0.09], WORKS.steelDark, {
      at: [long / 2, TRACK.rail - 0.05, side * GAUGE],
      top: WORKS.steel,
    });
  }
};

const fading = ({ slab }: WorksKit, way: number) => {
  const step = (way * FADE) / BITS;

  for (const side of SIDES) {
    const [back, front] = [side * GAUGE - 0.045, side * GAUGE + 0.045];

    for (let bit = 0; bit < BITS; bit += 1) {
      const [from, to] = [bit * step, (bit + 1) * step];

      slab(
        [
          [from, TRACK.rail, back],
          [to, TRACK.rail, back],
          [to, TRACK.rail, front],
          [from, TRACK.rail, front],
        ],
        "up",
        WORKS.steel,
        { clear: (bit + 0.5) / BITS }
      );
    }
  }
};

const sleeper = ({ slab }: WorksKit, clear: number) => {
  slab(
    [
      [-0.13, DEEP + 0.02, -0.68],
      [0.13, DEEP + 0.02, -0.68],
      [0.13, DEEP + 0.02, 0.68],
      [-0.13, DEEP + 0.02, 0.68],
    ],
    "up",
    WORKS.pineDark,
    clear > 0 ? { clear } : {}
  );
};

const sleepersIn = ({ main: { w } }: Site) => {
  const count = Math.ceil(w / APART);

  return Array.from({ length: count + 24 }, (_, index) => {
    const x = (index - 12 + 0.5) * APART;
    const over = Math.max(0, -x, x - w);

    return { clear: clamp(over / FADE, 0, 0.94), index, x };
  });
};

/** The track along the front, which goes on out of the picture to both sides. */
export const trackPieces = (hall: Hall) => {
  const { site } = hall;
  const { main } = site;
  const { z } = hall.bay;

  return [
    {
      build: (kit) => {
        shifted(kit, [0, 0, z], (own) => {
          rails(own, main.w);
        });
      },
      d: 1,
      key: "track",
      w: main.w,
      x: 0,
      z: z - 0.5,
    },
    ...SIDES.map((way) => {
      const x = way < 0 ? 0 : main.w;

      return {
        build: (kit) => {
          shifted(kit, [x, 0, z], (own) => {
            fading(own, way);
          });
        },
        d: 1,
        key: `track:${way}`,
        w: FADE,
        x: Math.min(x, x + way * FADE),
        z: z - 0.5,
      } satisfies Piece<WorksKit>;
    }),
    ...sleepersIn(site).map(
      ({ clear, index, x }) =>
        ({
          build: (kit) => {
            shifted(kit, [x, 0, z], (own) => {
              sleeper(own, clear);
            });
          },
          d: 1,
          key: `sleeper:${index}`,
          w: 0.3,
          x: x - 0.15,
          z: z - 0.5,
        }) satisfies Piece<WorksKit>
    ),
  ] satisfies readonly Piece<WorksKit>[];
};

const TAG = { across: 5, pitch: 0.42 } as const;

const tagsIn = ({ slips: { x, z } }: Hall) =>
  [x, -0.5, z + 0.05] satisfies Vec3;

/** The board on the edge of the floor with a tick for all that was merged. */
export const talliesPiece = (hall: Hall) => {
  const [x, y, z] = tagsIn(hall);
  const { slips } = hall;
  const wide = TAG.across * TAG.pitch + 0.3;

  return {
    build: ({ m }) => {
      m.box([wide, 0.96, 0.1], WORKS.greenDeep, { at: [x, y, z], bevel: 0.03 });
    },
    d: slips.d,
    key: "slips",
    w: slips.w,
    x: slips.x - slips.w / 2,
    z: slips.z - slips.d / 2,
  } satisfies Piece<WorksKit>;
};

/** The steel plate that one goes from the floor to the wagon on, in the place of that wagon. */
export const platePiece = ({ bay, site: { main } }: Hall) =>
  ({
    build: ({ m }) => {
      m.box([1.7, 0.05, 0.52], WORKS.steel, {
        at: [bay.x, -0.17, main.d + 0.24],
        bevel: 0.01,
        turn: [0.42, 0, 0],
      });

      for (const side of SIDES) {
        m.cyl(0.13, 0.5, WORKS.yellow, {
          at: [bay.x + side * 1.12, 0.25, main.d - 0.24],
          sides: 10,
          top: WORKS.coal,
        });
      }
    },
    d: bay.d,
    key: "bay",
    w: bay.w,
    x: bay.x - bay.w / 2,
    z: bay.z - bay.d / 2,
  }) satisfies Piece<WorksKit>;

/** Where the tick for merged work `index` is. */
export const tallyAt = (hall: Hall, index: number) => {
  const [x, y, z] = tagsIn(hall);

  return [
    x + ((index % TAG.across) - 2) * TAG.pitch,
    y + 0.21 - Math.floor(index / TAG.across) * 0.42,
    z + 0.06,
  ] satisfies Vec3;
};
