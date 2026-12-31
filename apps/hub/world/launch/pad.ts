import type { Vec2, Vec3 } from "@/world/engine/types";
import type { PortKit } from "@/world/launch/kit";
import { shifted } from "@/world/launch/kit";
import { PORT } from "@/world/launch/palette";
import { LANE, LIFT, PAD, ROCKET, SEA, TOWER } from "@/world/launch/yard";
import type { Site, Yard } from "@/world/launch/yard";
import { shade } from "@/world/town/ink";
import type { Piece } from "@/world/town/kit";

const CUT = 0.75;
const TAGS = { across: 5, pitch: 0.4 } as const;
const FLOORS = 6;
const BASE = 0.3;

/** How high the arms of the tower are that hold the rocket. */
export const ARMS = [3.1, 6.4] as const;

const around = (half: number, cut: number) =>
  [
    [-half + cut, half],
    [half - cut, half],
    [half, half - cut],
    [half, -half + cut],
    [half - cut, -half],
    [-half + cut, -half],
    [-half, -half + cut],
    [-half, half - cut],
  ] satisfies readonly Vec2[];

const deck = (kit: PortKit) => {
  const { ground, m } = kit;
  const { half, y } = PAD;
  const outline = around(half, CUT);

  for (const [index, [x, z]] of outline.entries()) {
    const [toX, toZ] = outline[(index + 1) % outline.length] ?? [0, 0];

    const band = (low: number, high: number, ink: number) => {
      m.face(
        [
          [x, low, z],
          [toX, low, toZ],
          [toX, high, toZ],
          [x, high, z],
        ],
        ink
      );
    };

    band(-0.56, -0.02, shade(PORT.concrete, 0.96));
    band(-0.02, y, PORT.amber);
  }

  ground(outline, { ink: PORT.concrete, y });
  ground(around(half - 0.16, CUT - 0.06), {
    ink: shade(PORT.concrete, 1.08),
    y: y + 0.004,
  });

  for (const [x, z] of [
    [-1.5, -1.5],
    [1.5, -1.5],
    [-1.5, 1.5],
    [1.5, 1.5],
    [0, 1.6],
  ] as const) {
    m.cyl(0.3, 0.9, PORT.wallDark, { at: [x, -0.9, z], sides: 10 });
    m.cyl(0.4, 0.05, PORT.white, { at: [x, SEA + 0.02, z], sides: 12 });
  }

  for (let index = 0; index < 8; index += 1) {
    const [x, z] = around(half - 0.14, CUT - 0.05)[index] ?? [0, 0];

    m.cyl(0.09, 0.14, PORT.lit, {
      at: [x, y + 0.06, z],
      end: 0.06,
      shine: 0.85,
      sides: 8,
    });
  }

  m.group({ at: [ROCKET[0], y + 0.01, ROCKET[1]] }, () => {
    for (const [r, ink, up, glow] of [
      [1.32, PORT.bone, 0, 0.25],
      [1.16, shade(PORT.asphalt, 0.9), 0.006, 0],
      [0.8, PORT.coal, 0.012, 0],
    ] as const) {
      m.cyl(r, 0.004, ink, { glow, at: [0, up, 0], sides: 28 });
    }
  });

  ground(
    [
      [0.75 - LANE / 2 + 0.15, -half + 0.05],
      [0.75, -half + 0.05],
      [0.75, -half - 0.3],
      [0.75 - LANE / 2 + 0.15, -half - 0.3],
    ],
    { ink: PORT.asphalt, y: 0.02 }
  );
};

const lattice = ({ m }: PortKit) => {
  const { half, high } = TOWER;
  const step = (high - BASE) / FLOORS;
  const ink = PORT.orange;

  m.box([half * 2 + 0.5, BASE, half * 2 + 0.5], PORT.wallDark, {
    at: [0, BASE / 2, 0],
    bevel: 0.04,
  });

  for (const x of [-1, 1]) {
    for (const z of [-1, 1]) {
      m.box([0.16, high - BASE, 0.16], ink, {
        at: [x * half, (high + BASE) / 2, z * half],
      });
    }
  }

  for (let floor = 0; floor <= FLOORS; floor += 1) {
    const y = BASE + floor * step;

    m.box(
      [half * 2 + 0.3, 0.1, half * 2 + 0.3],
      floor % 2 === 0 ? PORT.steelDark : PORT.steel,
      { at: [0, y, 0], front: PORT.orangeDark }
    );

    if (floor < FLOORS) {
      const way = floor % 2 === 0 ? 1 : -1;

      for (const side of [-1, 1]) {
        m.bar(
          [-half * way, y, side * half],
          [half * way, y + step, side * half],
          0.055,
          ink,
          { sides: 4 }
        );
        m.bar(
          [side * half, y, half * way],
          [side * half, y + step, -half * way],
          0.055,
          ink,
          { sides: 4 }
        );
      }
    }
  }
};

const top = ({ halo, m }: PortKit) => {
  const { high } = TOWER;

  m.box([0.9, 0.5, 0.9], PORT.navy, { at: [0, high + 0.25, 0], bevel: 0.04 });
  m.cyl(0.05, 0.8, PORT.steel, { at: [0, high + 0.85, 0], sides: 6 });
  m.ball(0.13, PORT.amber, {
    at: [0, high + 1.28, 0],
    rings: 5,
    shine: 1,
    sides: 9,
  });
  halo([0, high + 1.28, 0], 1.8, PORT.amber, 0.8);
};

const arms = ({ m }: PortKit) => {
  const [toX, toZ] = [ROCKET[0] - TOWER.x, ROCKET[1] - TOWER.z];
  const turn = Math.atan2(toX, toZ);
  const long = Math.hypot(toX, toZ) - 1.02;

  for (const y of ARMS) {
    m.group({ at: [0, y, 0], turn: [0, turn, 0] }, () => {
      m.box([0.34, 0.12, long], PORT.steel, {
        at: [0, 0.16, long / 2],
        front: PORT.navy,
      });
      m.box([0.34, 0.12, long], PORT.orange, { at: [0, -0.16, long / 2] });

      for (let at = 0.5; at < long; at += 0.42) {
        m.box([0.3, 0.3, 0.07], PORT.orangeDark, { at: [0, 0, at] });
      }

      m.box([0.7, 0.5, 0.14], PORT.navy, { at: [0, 0, long], bevel: 0.03 });
    });
  }
};

const rails = ({ m }: PortKit) => {
  const [x, z] = [LIFT[0] - TOWER.x, LIFT[1] - TOWER.z];

  for (const side of [-1, 1]) {
    m.box([0.07, TOWER.high - 1.6, 0.07], PORT.navy, {
      at: [x - 0.36, TOWER.high / 2 - 0.5, z + side * 0.24],
    });
  }
};

/** The launch pad in the sea before the coast, with the tower on it. */
export const padPiece = ({ site: { pad } }: Yard) =>
  ({
    build: (kit) => {
      shifted(kit, [pad.x, 0, pad.z], (own) => {
        deck(own);
        shifted(own, [TOWER.x, PAD.y, TOWER.z], (tower) => {
          lattice(tower);
          top(tower);
          arms(tower);
          rails(tower);
        });
        own.blot([TOWER.x, TOWER.z], [2.2, 2.2], 0.4, PAD.y);
        own.pool([0.4, 0.5], 4.2, 1);
      });
    },
    d: PAD.half * 2,
    key: "bay",
    w: PAD.half * 2,
    x: pad.x - PAD.half,
    z: pad.z - PAD.half,
  }) satisfies Piece<PortKit>;

const boardIn = ({ pad }: Site) =>
  [pad.x - 0.35, -0.42, pad.z + PAD.half + 0.08] satisfies Vec3;

/** The board on the front of the pad, with a tick for all that went up. */
export const boardPiece = ({ site }: Yard) => {
  const [x, y, z] = boardIn(site);

  return {
    build: ({ m }) => {
      m.box([TAGS.pitch * TAGS.across + 0.24, 0.96, 0.12], PORT.navy, {
        at: [x, y, z],
        bevel: 0.03,
        top: PORT.orange,
      });
    },
    d: 0.2,
    key: "slips",
    w: 2.2,
    x: x - 1.1,
    z,
  } satisfies Piece<PortKit>;
};

/** Where the tick of merged work `index` is. */
export const slipAt = ({ site }: Yard, index: number) => {
  const [x, y, z] = boardIn(site);

  return [
    x + ((index % TAGS.across) - 2) * TAGS.pitch,
    y + 0.2 - Math.floor(index / TAGS.across) * 0.42,
    z + 0.08,
  ] satisfies Vec3;
};
