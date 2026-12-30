import { WORKS } from "@/world/boxes/palette";
import { ROAD } from "@/world/boxes/site";
import { smooth } from "@/world/engine/motion";
import type { Now, Vec3 } from "@/world/engine/types";
import type { Atlas } from "@/world/town/atlas";
import { createMesher } from "@/world/town/mesher";
import type { Town } from "@/world/town/plan";
import type { Ridden, Ride } from "@/world/town/trade";

const { PI } = Math;
const SIDE = 1.16;
const LIFT = 1.32;
const PANELS = 4;
const BASKET = { d: 0.78, h: 0.36, w: 0.92 };

const CORNERS = [
  [-1, -1],
  [1, -1],
  [1, 1],
  [-1, 1],
] as const;

const balloonOf = (atlas: Atlas) => {
  const m = createMesher(atlas.white);
  const { d, h, w } = BASKET;
  const half = SIDE / 2;
  const mouth = 0.42;

  for (let side = 0; side < 4; side += 1) {
    m.group({ at: [0, LIFT, 0], turn: [0, (side * PI) / 2, 0] }, () => {
      for (let panel = 0; panel < PANELS; panel += 1) {
        const left = -half + (panel * SIDE) / PANELS;
        const right = left + SIDE / PANELS;
        const ink = panel % 2 === 0 ? WORKS.paper : WORKS.blue;

        for (const [low, lowBy, high, highBy] of [
          [0, mouth, 0.3, 1],
          [0.3, 1, 1.04, 1],
          [1.04, 1, 1.22, 0.7],
        ] as const) {
          m.face(
            [
              [left * lowBy, low, half * lowBy],
              [right * lowBy, low, half * lowBy],
              [right * highBy, high, half * highBy],
              [left * highBy, high, half * highBy],
            ],
            ink,
            { glow: 0.22 }
          );
        }
      }
    });
  }

  m.box([SIDE * 0.7, 0.03, SIDE * 0.7], WORKS.paper, {
    at: [0, LIFT + 1.22, 0],
  });
  m.part(1, () => {
    m.lathe(
      [
        [0.1, 0],
        [0.12, 0.08],
        [0, 0.34],
      ],
      6,
      WORKS.lamp,
      { isFlat: true, isOpen: true, shine: 0.7 }
    );
  });
  m.box([w, 0.06, d], WORKS.kraftDark, { at: [0, 0.05, 0] });

  for (const [x, z] of CORNERS) {
    m.bar(
      [x * w * 0.46, h, z * d * 0.46],
      [x * half * mouth, LIFT + 0.02, z * half * mouth],
      0.012,
      WORKS.ink,
      { sides: 3 }
    );
  }

  for (const side of [-1, 1]) {
    m.box([w, h, 0.06], WORKS.kraft, {
      at: [0, h / 2 + 0.03, (side * d) / 2],
      bevel: 0.015,
      top: WORKS.kraftPale,
    });
    m.box([0.06, h, d], WORKS.kraft, {
      at: [(side * w) / 2, h / 2 + 0.03, 0],
      bevel: 0.015,
      top: WORKS.kraftPale,
    });
    m.box([0.15, 0.2, 0.1], WORKS.paper, {
      at: [side * 0.26, h * 0.62, d / 2 + 0.08],
      bevel: 0.02,
    });
  }

  return m.build();
};

/** How long it is away, and how long it waits for more work before that. */
export const RIDE = { away: 8.6, boards: 2 } as const;

const LEAVES = 0.4;
const GONE = 4.8;
const BACK = 5.6;
const HIGH = 13;
const WIDE = 2.6;

const flightAt = (since: number, high: number) => {
  const gone = since - RIDE.boards;

  if (gone < LEAVES || gone >= RIDE.away) {
    return { isLoaded: true, isSeen: true, side: 0, up: 0 };
  }

  if (gone < GONE) {
    const part = (gone - LEAVES) / (GONE - LEAVES);

    return {
      isLoaded: true,
      isSeen: true,
      side: smooth(0, 1, part),
      up: high * part * part,
    };
  }

  const left = 1 - smooth(BACK, RIDE.away, gone);

  return {
    isLoaded: false,
    isSeen: gone >= BACK,
    side: -left * 0.4,
    up: high * left,
  };
};

const ridden = (since: number, { bay }: Town, { idle, out, time }: Now) => {
  const goes = out([bay.x, ROAD + LIFT, bay.z], [0, 1, 0], WIDE);
  const { isLoaded, isSeen, side, up } = flightAt(since, Math.max(HIGH, goes));
  const air = smooth(0, 1.4, up);
  const sway = Math.sin(idle * 0.9) * 0.018 + Math.sin(time * 1.6) * 0.05 * air;
  const x = bay.x - side * 2.4;
  const z = bay.z - side * 1.6;

  return {
    isLoaded,
    isSeen,
    at: [x, ROAD + 0.07 + up, z],
    halos: [
      {
        at: [0, LIFT - 0.1, 0],
        hex: 0xff_c8_78,
        power: 0.45 + 0.35 * air,
        size: 1.7,
      },
    ],
    parts: [
      {
        at: [0, LIFT - 0.3, 0],
        size: [1, 0.8 + 0.7 * air + Math.sin(time * 23) * 0.12, 1],
        turn: [0, time * 2, 0],
      },
    ],
    shade: {
      at: [x, ROAD + 0.06, z],
      power: 0.6 * (1 - air * 0.8),
      size: [0.75, 0.65],
    },
    turn: [0, 0.22 + air * Math.sin(time * 0.5) * 0.25, sway],
  } satisfies Ridden;
};

const loadAt = (index: number) =>
  [
    index % 2 === 0 ? -0.2 : 0.22,
    0.09 + Math.floor(index / 4) * 0.26,
    index % 4 < 2 ? 0.16 : -0.16,
  ] satisfies Vec3;

/**
 * The balloon that takes merged work away: a box, of course, with a box under it to stand in. It waits
 * for more work, goes up, and a fresh one comes down.
 */
export const balloon = (atlas: Atlas) =>
  ({
    ...RIDE,
    loadAt,
    ridden,
    geometry: () => balloonOf(atlas),
    parts: 1,
  }) satisfies Ride;
