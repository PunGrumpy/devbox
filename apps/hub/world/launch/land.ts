import type { Vec2, Vec3 } from "@/world/engine/types";
import type { PortKit } from "@/world/launch/kit";
import { PORT } from "@/world/launch/palette";
import {
  DEEP,
  LANE,
  PAD,
  POINT,
  ROAD,
  ROCKET,
  SAND,
  SEA,
} from "@/world/launch/yard";
import type { Site, Yard } from "@/world/launch/yard";
import { mix, shade } from "@/world/town/ink";
import { chance } from "@/world/town/kit";
import type { Piece } from "@/world/town/kit";

const STEP = 0.5;
const EDGE = 0.07;
const ARROWS = 1.55;

type Layer = readonly [top: number, wave: number, ink: number];

const LAND = [
  [0, 0, PORT.concrete],
  [-0.09, 0, PORT.navy],
  [-0.4, 0, PORT.sandDark],
  [-0.78, 0.09, PORT.dirt],
  [-1.24, 0.12, PORT.dirtDark],
] as const satisfies readonly Layer[];

const SHORE = [
  [SAND.y, 0, PORT.sand],
  [SAND.y - 0.3, 0.07, PORT.sandDark],
  [-0.96, 0.09, PORT.dirt],
  [-1.34, 0.08, PORT.dirtDark],
] as const satisfies readonly Layer[];

const WATER = [
  [SEA, 0, mix(PORT.sea, PORT.white, 0.35)],
  [SEA - 0.07, 0, PORT.sea],
  [SEA - 0.36, 0.05, PORT.seaDark],
  [-1.42, 0.07, PORT.sandDark],
] as const satisfies readonly Layer[];

const waved = (height: number, by: number, at: number) =>
  height + by * (Math.sin(at * 1.7 + height * 9) + 0.6 * Math.sin(at * 0.73));

const face = (
  { m }: PortKit,
  [from, to]: readonly [from: Vec2, to: Vec2],
  layers: readonly Layer[],
  before: number
) => {
  const wide = Math.hypot(to[0] - from[0], to[1] - from[1]);
  const steps = Math.max(1, Math.round(wide / STEP));

  const at = (step: number, height: number, by: number) => {
    const part = step / steps;

    return [
      from[0] + (to[0] - from[0]) * part,
      Math.max(DEEP, waved(height, by, before + wide * part)),
      from[1] + (to[1] - from[1]) * part,
    ] satisfies Vec3;
  };

  for (const [row, [top, wave, ink]] of layers.entries()) {
    const [under, below] = layers[row + 1] ?? [DEEP, 0];

    for (let step = 0; step < steps; step += 1) {
      m.face(
        [
          at(step, under, below),
          at(step + 1, under, below),
          at(step + 1, top, wave),
          at(step, top, wave),
        ],
        ink
      );
    }
  }

  return before + wide;
};

const cliff = (
  kit: PortKit,
  outline: readonly Vec2[],
  layers: readonly Layer[]
) => {
  let long = 0;

  for (const [index, from] of outline.slice(0, -1).entries()) {
    long = face(kit, [from, outline[index + 1] ?? from], layers, long);
  }
};

const saucer = ({ m }: PortKit, [x, z]: Vec2) => {
  m.group({ at: [x, -1.16, z], turn: [0, 0, 0.26] }, () => {
    m.ball(1, PORT.steel, {
      rings: 6,
      scale: [0.52, 0.13, 0.16],
      sides: 14,
    });
    m.ball(1, 0x9a_e8_a0, {
      at: [0, 0.09, 0],
      glow: 0.7,
      rings: 5,
      scale: [0.22, 0.2, 0.14],
      sides: 10,
    });

    for (const at of [-0.32, 0, 0.32]) {
      m.ball(0.045, PORT.amber, {
        at: [at, -0.02, 0.15],
        glow: 0.8,
        rings: 3,
        sides: 6,
      });
    }
  });
};

/** The ground that everything stands on, cut out of the coast like a piece of cake. */
export const landPiece = ({ site: { main } }: Yard) =>
  ({
    build: (kit) => {
      cliff(
        kit,
        [
          [0, 0],
          [0, main.d],
          [main.w, main.d],
        ],
        LAND
      );
    },
    d: main.d,
    key: "land",
    w: main.w,
    x: 0,
    z: 0,
  }) satisfies Piece<PortKit>;

/** The sand before it, with something in the ground below that has been there for a long time. */
export const shorePiece = ({ site: { beach, main } }: Yard) =>
  ({
    build: (kit) => {
      const [left, right] = [beach.x, beach.x + beach.w];
      const front = main.d + beach.d;

      cliff(
        kit,
        [
          [left, main.d],
          [left, front],
          [right, front],
        ],
        SHORE
      );
      saucer(kit, [left + Math.min(3.1, beach.w * 0.42), front - 0.03]);
    },
    d: beach.d,
    key: "shore",
    w: beach.w,
    x: beach.x,
    z: main.d,
  }) satisfies Piece<PortKit>;

/** The ground of the point at the back on the right, from the corner where the land goes over into it. */
export const pointGround = (kit: PortKit) => {
  const outline = [
    [0, POINT.d + 0.9],
    [POINT.w - 0.8, POINT.d + 0.1],
    [POINT.w, POINT.d - 0.9],
    [POINT.w, 0.7],
    [POINT.w - 0.7, 0],
    [0, 0],
  ] satisfies readonly Vec2[];

  cliff(kit, outline, LAND);
  kit.ground(outline, { ink: shade(PORT.concrete, 0.98), y: 0.002 });
};

const seaOf = ({ beach, main: { d, w }, pad }: Site) => {
  const front = pad.z + PAD.half;

  return [
    [beach.x + beach.w - 0.02, front - 0.25],
    [w + 0.7, front + 0.45],
    [w + 2.1, d + 1.9],
    [w + 2, d - 3.4],
    [w - 0.02, d - 4.6],
    [beach.x + beach.w - 0.02, d],
  ] satisfies readonly Vec2[];
};

const crest = ({ m }: PortKit, [x, z]: Vec2, long: number, turn: number) => {
  m.group({ at: [x, SEA + 0.012, z], turn: [0, turn, 0] }, () => {
    m.face(
      [
        [-long / 2, 0, 0.03],
        [0, 0, 0.11],
        [long / 2, 0, 0.03],
        [0, 0, 0.03],
      ],
      mix(PORT.sea, PORT.white, 0.55)
    );
  });
};

/** The sea round the pad. */
export const seaPiece = ({ site }: Yard) =>
  ({
    build: (kit) => {
      const { beach, main, pad } = site;
      const outline = seaOf(site);
      const shore = beach.x + beach.w;

      cliff(kit, outline, WATER);
      kit.ground(outline, { ink: PORT.sea, y: SEA });
      kit.ground(
        [
          [shore, pad.z + PAD.half - 0.3],
          [shore + 0.2, pad.z + PAD.half - 0.3],
          [shore + 0.3, main.d + 1],
          [shore + 0.18, main.d],
          [shore, main.d],
        ],
        { ink: PORT.white, y: SEA + 0.01 }
      );

      for (const [x, z, long] of [
        [main.w + 1.1, main.d - 2.4, 0.8],
        [main.w + 1.4, main.d - 0.7, 0.6],
        [main.w + 1.55, main.d + 0.9, 0.7],
        [pad.x + 1.2, pad.z + PAD.half + 0.25, 0.7],
      ] as const) {
        crest(kit, [x, z], long, 0.1);
      }
    },
    d: 1,
    key: "sea",
    w: 1,
    x: site.pad.x,
    z: site.pad.z,
  }) satisfies Piece<PortKit>;

const strip = (
  { ground }: PortKit,
  [x0, z0]: Vec2,
  [x1, z1]: Vec2,
  ink: number,
  y: number,
  glow = 0
) => {
  ground(
    [
      [x0, z1],
      [x1, z1],
      [x1, z0],
      [x0, z0],
    ],
    { glow, ink, y }
  );
};

const arrow = (kit: PortKit, [x, z]: Vec2, isDown: boolean) => {
  const tip = 0.3;
  const half = 0.34;
  const thick = 0.24;

  for (const side of [-1, 1]) {
    const corners = [
      [-tip, side * half],
      [-tip + thick, side * half],
      [tip, 0],
      [tip - thick, 0],
    ] as const;

    const seen = side > 0 ? corners : corners.toReversed();

    kit.ground(
      seen.map(([along, over]) =>
        isDown ? [x - over, z + along] : [x + along, z + over]
      ),
      { glow: 0.3, ink: PORT.bone, y: 0.016 }
    );
  }
};

/** The road from the hall past every bay to the pad, with arrows that say which way work goes. */
export const roadPiece = ({ site }: Yard) =>
  ({
    build: (kit) => {
      const { main } = site;
      const half = ROAD.wide / 2;
      const lane = main.w - LANE / 2;
      const [from, until] = [0.35, lane + half];
      const [back, front] = [ROAD.z - half, ROAD.z + half];

      strip(kit, [from, back], [until, front], PORT.asphalt, 0.01);
      strip(kit, [lane - half, front], [until, main.d], PORT.asphalt, 0.01);

      for (const [one, other] of [
        [
          [from, back],
          [until, back + EDGE],
        ],
        [
          [from, front - EDGE],
          [lane - half + EDGE, front],
        ],
        [
          [lane - half, front],
          [lane - half + EDGE, main.d],
        ],
        [
          [until - EDGE, back],
          [until, main.d],
        ],
      ] as const) {
        strip(kit, one, other, PORT.bone, 0.014, 0.2);
      }

      const across = Math.floor((lane - from - half) / ARROWS);

      for (let at = 1; at <= across; at += 1) {
        arrow(kit, [from + at * ARROWS, ROAD.z], false);
      }

      for (let z = front + 0.9; z < main.d - 0.4; z += ARROWS) {
        arrow(kit, [lane, z], true);
      }

      for (let x = 2.4; x < main.w; x += 4.6) {
        kit.pool([x, ROAD.z], 3.1, 0.32);
      }

      kit.pool([lane, (ROAD.z + main.d) / 2 + 1], 3.2, 0.4);
    },
    d: site.main.d,
    key: "road",
    w: site.main.w,
    x: 0,
    z: 0,
  }) satisfies Piece<PortKit>;

/** How the concrete is stained here and there, always the same. */
export const stains = Array.from({ length: 9 }, (_, index) => ({
  size: 0.1 + chance(index + 20) * 0.3,
  x: chance(index) * 4,
  z: chance(index + 9) * 4,
}));

const mastsIn = ({ main, pad }: Site) =>
  [
    { at: [pad.x - PAD.half + 0.3, pad.z + PAD.half - 0.5], high: 2.3 },
    { at: [pad.x + PAD.half - 0.4, pad.z + PAD.half - 0.4], high: 2.3 },
    { at: [main.w - 0.1, main.d - 3.4], high: 3.4 },
  ] as const satisfies readonly { readonly at: Vec2; readonly high: number }[];

/** The masts with the flood lights, which all look at the rocket. */
export const mastPieces = ({ site }: Yard) =>
  mastsIn(site).map(({ at, high }, index) => {
    const [x, z] = at;
    const [toX, toZ] = [site.pad.x + ROCKET[0] - x, site.pad.z + ROCKET[1] - z];

    return {
      build: (kit) => {
        kit.mast(at, high, Math.atan2(toX, toZ));
        kit.blot(at, [0.8, 0.8], 0.4);
      },
      d: 0.4,
      key: `mast:${index}`,
      w: 0.4,
      x: x - 0.2,
      z: z - 0.2,
    } satisfies Piece<PortKit>;
  });
