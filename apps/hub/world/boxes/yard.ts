import type { BoxKit } from "@/world/boxes/kit";
import { stamps } from "@/world/boxes/motions";
import { WORKS } from "@/world/boxes/palette";
import { DEEP, gateOf, ROAD, TIERS } from "@/world/boxes/site";
import { WORDS } from "@/world/boxes/words";
import type { Vec2, Vec3 } from "@/world/engine/types";
import { under } from "@/world/town/blocks";
import { mix } from "@/world/town/ink";
import type { Piece } from "@/world/town/kit";
import { hangAt } from "@/world/town/mesher";
import type { Ground, Patch, Rack } from "@/world/town/plan";

const { PI } = Math;
const EDGE = 5.2;

const stepsOf = (
  { board, m }: BoxKit,
  { w, x, z }: Rack,
  tiers: readonly (readonly [number, number])[],
  ink: number
) => {
  for (const [y, off] of tiers) {
    board([w, y - 0.04, 0.44], ink, { at: [x, (y - 0.04) / 2, z + off] });
    m.box([w + 0.05, 0.05, 0.48], WORKS.paper, {
      at: [x, y - 0.025, z + off],
      bevel: 0.012,
    });
  }
};

/** The cork board on two pencils, and the ledge where new work waits. */
export const buildBoard = (kit: BoxKit, rack: Rack) => {
  const { atlas, blot, flatOf, lamp, m, pencil, written } = kit;
  const { d, w, x, z } = rack;
  const wide = Math.min(w - 0.1, 2.3);

  blot([x, z], [w + 0.3, d], 0.6);
  stepsOf(kit, rack, TIERS.board, WORKS.kraft);

  for (const side of [-1, 1]) {
    pencil(
      [x + side * (wide / 2 - 0.16), 0, z - 0.52],
      2.5,
      side > 0 ? WORKS.yellow : WORKS.mint
    );
  }

  m.group({ at: [x, 1.72, z - 0.42], turn: [-0.1, 0, 0] }, () => {
    m.box([wide, wide * 0.44, 0.08], WORKS.kraftDark, { bevel: 0.03 });
    m.sign(wide - 0.12, wide * 0.4, atlas.cork(flatOf(WORKS.cork)), {
      at: [0, 0, 0.044],
      glow: 0.3,
    });
    written(WORDS.board, {
      at: [-wide * 0.2, wide * 0.105, 0.05],
      back: WORKS.cork,
      glow: 0.3,
      high: wide * 0.19,
      ink: WORKS.ink,
      most: wide,
      wide: 320,
    });
  });
  lamp([x, z + 0.4], 2.4, 0xff_d0_90, 0.7);
};

/** The steps where a pull request waits, like a rack for spices, so that each can be seen from above. */
export const buildShelves = (kit: BoxKit, rack: Rack) => {
  const { blot, board, lamp, written } = kit;
  const { d, w, x, z } = rack;
  const wide = Math.min(w - 0.2, 2.4);

  blot([x, z + 0.1], [w + 0.2, d], 0.6);
  stepsOf(kit, rack, TIERS.shelves, WORKS.kraftPale);
  board([w, 2.1, 0.08], WORKS.blue, { at: [x, 1.05, z - 0.7], glow: 0.3 });
  written(WORDS.review, {
    at: [x, 1.83, z - 0.65],
    back: WORKS.blue,
    glow: 0.3,
    high: 0.5,
    ink: WORKS.cream,
    most: wide,
    wide: 460,
  });
  lamp([x, z + 0.6], 2.5, 0xff_dc_ac, 0.65);
};

/** The stamp every piece of work gets once it is asked for a review. */
export const buildStamp = (
  { blot, board, lamp, m, mover }: BoxKit,
  { x, z }: Patch
) => {
  blot([x, z], [1.2, 1.1], 0.6);
  lamp([x, z + 0.5], 1.9, 0xff_d8_a4, 0.7);
  board([1.02, 0.5, 0.96], WORKS.kraft, { at: [x, 0.25, z] });
  m.box([0.86, 0.07, 0.8], WORKS.mint, { at: [x, 0.535, z], bevel: 0.02 });
  m.box([0.7, 0.012, 0.64], WORKS.paper, { at: [x, 0.576, z] });
  m.box([0.16, 0.86, 0.16], WORKS.slate, {
    at: [x, 0.96, z - 0.4],
    bevel: 0.02,
  });
  mover(stamps, [x, 1.36, z - 0.4], () => {
    m.box([0.13, 0.11, 0.62], WORKS.slate, { at: [0, 0, 0.3], bevel: 0.02 });
    m.cyl(0.07, 0.26, WORKS.yellow, { at: [0, 0.14, 0.5], sides: 8 });
    m.ball(0.12, WORKS.yellow, { at: [0, 0.32, 0.5], rings: 5, sides: 9 });
    m.box([0.38, 0.13, 0.34], WORKS.orange, {
      at: [0, -0.1, 0.5],
      bevel: 0.03,
    });
  });
};

/** The line where the slips of merged work hang. */
export const LINE = { from: 0.62, high: 1.4, most: 7, sag: 0.1, wide: 0.3 };

/** Where slip `index` hangs on it. */
export const slipAt = ({ slips: { x, z } }: Ground, index: number) => {
  const part = (index + 0.5) / LINE.most;

  const [at, y, deep] = hangAt(
    [x - LINE.from, LINE.high, z],
    [x + LINE.from, LINE.high, z],
    LINE.sag,
    part
  );

  return [at, y - LINE.wide / 2 - 0.02, deep + 0.02] satisfies Vec3;
};

export const buildSlips = (kit: BoxKit, { w, x, z }: Patch) => {
  const { blot, lamp, m, pencil, written } = kit;

  blot([x, z], [w, 0.5], 0.5);

  for (const side of [-1, 1]) {
    m.cyl(0.19, 0.24, WORKS.kraftPale, {
      at: [x + side * (LINE.from + 0.06), 0.12, z],
      sides: 10,
    });
    pencil([x + side * (LINE.from + 0.06), 0.1, z], 1.5, WORKS.yellow);
  }

  m.hang([x - LINE.from, LINE.high, z], [x + LINE.from, LINE.high, z], {
    ink: WORKS.ink,
    radius: 0.012,
    sag: LINE.sag,
    steps: 7,
  });
  m.box([0.94, 0.4, 0.05], WORKS.paper, {
    at: [x, 0.24, z + 0.16],
    bevel: 0.012,
    turn: [-0.3, 0, 0],
  });
  written(WORDS.sent, {
    at: [x, 0.25, z + 0.192],
    back: WORKS.paper,
    glow: 0.3,
    high: 0.34,
    ink: WORKS.ink,
    most: 0.9,
    turn: [-0.3, 0, 0],
    wide: 320,
  });
  lamp([x, z + 0.4], 1.8, 0xff_d8_a4, 0.6);
};

const buildGate = (kit: BoxKit, w: number, sign: string | null) => {
  const { blot, bulb, lamp, m, pencil, written } = kit;
  const { high, wide, x, y, z } = gateOf(w);

  for (const side of [-1, 1]) {
    const at = x + side * (wide / 2 - 0.5);

    blot([at, z], [0.5, 0.5], 0.5);
    pencil([at, 0, z - 0.1], y + high / 2 + 0.55, WORKS.yellow);
    bulb([at, y + high / 2 + 0.52, z + 0.06], 0.8);
  }

  m.group({ at: [x, y, z + 0.06], turn: [-0.08, 0, 0] }, () => {
    m.box([wide + 0.16, high + 0.12, 0.1], WORKS.kraft, {
      bevel: 0.04,
      glow: 0.42,
      top: WORKS.kraftPale,
    });
    written(sign ?? WORDS.works, {
      high,
      at: [0, 0, 0.056],
      back: WORKS.kraft,
      glow: 0.42,
      ink: WORKS.ink,
      most: wide,
      wide: 900,
    });

    for (const side of [-1, 1]) {
      m.box([0.62, 0.24, 0.012], WORKS.tape, {
        at: [side * (wide / 2 + 0.02), high / 2 - 0.04, 0.062],
        turn: [0, 0, side * -0.7],
      });
    }
  });
  lamp([x, z + 0.8], wide * 0.6, 0xff_cc_8c, 0.35);
};

const YARD = -0.004;

const cutsOf = (long: number) => {
  const whole = Math.max(0, Math.round(long / EDGE) - 1);

  return [
    ...Array.from({ length: whole }, (_, at) => ({
      from: at * EDGE,
      id: String(at),
      long: EDGE,
    })),
    { from: whole * EDGE, id: "end", long: long - whole * EDGE },
  ];
};

const sheetsUnder = (top: number) => {
  const each = (top - DEEP) / 2;

  return [0, 1].map((sheet) => ({
    high: each - 0.012,
    isTop: sheet === 0,
    out: sheet * 0.07,
    y: top - each * (sheet + 0.5) - 0.004,
  }));
};

const sheetsOf = ({ m }: BoxKit, { d, w, x, z }: Patch, top: number) => {
  for (const { high, isTop, out, y } of sheetsUnder(top)) {
    m.box([w + out * 2, high, d + out * 2], WORKS.kraftPale, {
      at: [x, y, z],
      isOpen: true,
      top: isTop ? WORKS.kraftPale : WORKS.kraft,
    });
  }
};

const cutEdge = (
  { atlas, flatOf, m }: BoxKit,
  top: number,
  long: number,
  placeOf: (
    out: number,
    y: number
  ) => { readonly at: Vec3; readonly turn: Vec3 }
) => {
  const print = atlas.edge(flatOf(WORKS.kraftPale), flatOf(WORKS.bark));

  for (const { high, out, y } of sheetsUnder(top)) {
    m.sign(long, high - 0.038, print, placeOf(out + 0.004, y + 0.004));
  }
};

const rightEdge = (
  side: string,
  { long, top, x, z }: Record<"long" | "top" | "x" | "z", number>
) =>
  cutsOf(long).map(
    ({ from, id, long: own }) =>
      ({
        x,
        build: (kit) => {
          cutEdge(kit, top, own, (out, y) => ({
            at: [x + out, y, z + from + own / 2],
            turn: [0, PI / 2, 0],
          }));
        },
        d: own,
        key: `edge:${side}:${id}`,
        w: 1,
        z: z + from,
      }) satisfies Piece<BoxKit>
  );

const frontEdge = (w: number, z: number) =>
  cutsOf(w).map(
    ({ from, id, long }) =>
      ({
        z,
        build: (kit) => {
          cutEdge(kit, ROAD + YARD, long, (out, y) => ({
            at: [from + long / 2, y, z + out],
            turn: [0, 0, 0],
          }));
        },
        d: 1,
        key: `edge:front:${id}`,
        w: long,
        x: from,
      }) satisfies Piece<BoxKit>
  );

const buildYard = (kit: BoxKit, { d, lanes, w }: Ground) => {
  const { m, taped } = kit;

  sheetsOf(kit, { d, w, x: w / 2, z: d / 2 }, YARD);
  m.box([w, 0.1, 0.08], WORKS.kraftPale, {
    at: [w / 2, -0.06, d],
    top: WORKS.kraftPale,
  });

  for (const lane of lanes.slice(0, -1)) {
    taped([0.7, lane + 0.06], [w - 0.7, lane + 0.06], 0);
  }
};

const buildRoad = (kit: BoxKit, { d, road, w }: Ground) => {
  sheetsOf(kit, road, ROAD + YARD);
  kit.taped([0.5, d + road.d - 0.3], [w - 0.5, d + road.d - 0.3], ROAD);
};

const RULER = 2.02;

const buildRuler = ({ m }: BoxKit, from: number, way: -1 | 1, z: number) => {
  m.group(
    {
      at: [from + way * 0.88, (ROAD + DEEP) / 2 + 0.02, z],
      turn: [0, 0, -way * Math.atan2(ROAD - DEEP, 1.7)],
    },
    () => {
      m.box([RULER, 0.05, 0.86], WORKS.yellow, { bevel: 0.012 });

      for (let index = 0; index < 13; index += 1) {
        const isLong = index % 4 === 0;

        m.box([0.022, 0.006, isLong ? 0.34 : 0.2], WORKS.ink, {
          at: [
            -RULER / 2 + 0.1 + index * 0.15,
            0.028,
            0.42 - (isLong ? 0.17 : 0.1),
          ],
        });
      }
    }
  );
};

const buildPad = ({ atlas, blot, flatOf, m }: BoxKit, { bay }: Ground) => {
  blot([bay.x, bay.z], [2.1, 1.9], 0.4, ROAD);
  m.cyl(0.98, 0.07, WORKS.kraftDark, {
    at: [bay.x, ROAD + 0.035, bay.z],
    sides: 24,
    top: WORKS.cork,
  });
  m.sign(1.34, 1.34, atlas.ring(flatOf(WORKS.cork), flatOf(WORKS.ink)), {
    at: [bay.x, ROAD + 0.076, bay.z],
    turn: [-PI / 2, 0, 0],
  });
};

const buildMarker = ({ blot, m }: BoxKit, [x, z]: Vec2) => {
  blot([x, z], [2, 0.6], 0.5, ROAD);
  m.lathe(
    [
      [0, 0],
      [0.17, 0],
      [0.18, 0.04],
      [0.18, 1.3],
      [0.155, 1.33],
      [0.145, 1.5],
      [0.07, 1.56],
      [0.055, 1.72],
      [0, 1.74],
    ],
    12,
    WORKS.ink,
    {
      at: [x - 0.85, ROAD + 0.19, z],
      isOpen: true,
      paint: (up) => (up > 0.25 && up < 0.45 ? WORKS.paper : WORKS.ink),
      turn: [0, 0.14, -PI / 2],
    }
  );
};

/** What the works stand on, with all that is laid out on it. */
export const yard = (town: Ground) => {
  const { bay, d, road, w } = town;
  const along = { d: road.d, z: d };
  const free = w - bay.x - bay.w / 2;

  return [
    {
      d,
      w,
      build: (kit) => {
        buildYard(kit, town);
      },
      key: "yard",
      x: 0,
      z: 0,
    },
    {
      ...along,
      w,
      build: (kit) => {
        buildRoad(kit, town);
      },
      key: "road",
      x: 0,
    },
    {
      ...under("trees", { d: 1, w: 1, x: w - 0.5, z: d - 0.5 }),
      build: ({ tree }) => {
        tree([w - 0.42, 0, d - 0.45], 1.3, WORKS.moss);
        tree([w - 0.95, 0, d - 0.3], 0.86, 0x7f_b8_5a);
      },
    },
    ...rightEdge("yard", { long: d, top: YARD, x: w, z: 0 }),
    ...rightEdge("road", { long: road.d, top: ROAD + YARD, x: w, z: d }),
    ...frontEdge(w, d + road.d),
    {
      ...along,
      build: (kit) => {
        buildRuler(kit, 0, -1, road.z);
      },
      key: "ruler:out",
      w: 1,
      x: -1,
    },
    {
      ...along,
      build: (kit) => {
        buildRuler(kit, w, 1, road.z);
      },
      key: "ruler:in",
      w: 1,
      x: w,
    },
    {
      ...under("bay", bay),
      build: (kit) => {
        buildPad(kit, town);
      },
    },
    ...(free > 3
      ? [
          {
            ...along,
            build: (kit) => {
              buildMarker(kit, [bay.x + bay.w / 2 + free / 2, d + 0.42]);
            },
            key: "marker",
            w: 1,
            x: bay.x + bay.w / 2 + free / 2,
          } satisfies Piece<BoxKit>,
        ]
      : []),
  ] satisfies readonly Piece<BoxKit>[];
};

/** The sign over the back of the works. A `sign` that a person chose stands for its name. */
export const overhead = (w: number, sign: string | null) => {
  const { wide, x, z } = gateOf(w);

  return {
    ...under("gate", { d: 1, w: wide, x, z }),
    build: (kit) => {
      buildGate(kit, w, sign);
    },
  } satisfies Piece<BoxKit>;
};

/** A box that is not folded yet, where the first machine will stand. */
export const buildFirst = (kit: BoxKit, w: number) => {
  const { atlas, blot, board, cupLamp, m, taped, written } = kit;
  const [x, z] = [w * 0.62, 2.3];
  const [wide, deep, wall] = [3, 1.9, 0.95];
  const ink = WORKS.kraft;
  const [tapeX, tapeZ] = [wide / 2 + wall + 0.4, deep / 2 + wall + 0.35];

  blot([x, z], [wide + wall * 2, deep + wall * 2], 0.4);
  taped([x - tapeX, z - tapeZ], [x + tapeX, z - tapeZ], 0);
  taped([x + tapeX, z - tapeZ], [x + tapeX, z + tapeZ], 0);
  taped([x + tapeX, z + tapeZ], [x - tapeX, z + tapeZ], 0);
  taped([x - tapeX, z + tapeZ], [x - tapeX, z - tapeZ], 0);
  board([wide, 0.08, deep], ink, { at: [x, 0.05, z] });
  board([wide - 0.06, 0.08, wall], mix(ink, WORKS.kraftPale, 0.4), {
    at: [x, 0.4, z - deep / 2 - 0.26],
    glow: 0.3,
    turn: [0.92, 0, 0],
  });
  board([wide - 0.06, 0.08, wall], mix(ink, WORKS.kraftPale, 0.4), {
    at: [x, 0.05, z + deep / 2 + wall / 2 + 0.03],
  });

  for (const side of [-1, 1]) {
    board([wall, 0.08, deep - 0.06], ink, {
      at: [x + side * (wide / 2 + wall * 0.46), 0.05 + 0.2, z],
      turn: [0, 0, side * 0.42],
    });
  }

  written(WORDS.first, {
    at: [x, 0.43, z - deep / 2 - 0.22],
    back: mix(ink, WORKS.kraftPale, 0.4),
    glow: 0.3,
    high: 0.72,
    ink: WORKS.ink,
    most: 2.7,
    turn: [0.92 - PI / 2, 0, 0],
    wide: 460,
  });
  m.sign(1.2, 0.98, atlas.sheet(0), {
    at: [x - tapeX - 0.9, 0.02, z + 0.9],
    turn: [-PI / 2, 0, 0.3],
  });
  cupLamp([x + wide / 2 + 0.7, z - deep / 2 - 0.5], 2.3, 4.4);
};
