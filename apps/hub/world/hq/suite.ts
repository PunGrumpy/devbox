import { BENCH, DESK, NOOK, RING } from "@/world/hq/floor";
import type { Suite } from "@/world/hq/floor";
import { shifted } from "@/world/hq/kit";
import type { HouseKit } from "@/world/hq/kit";
import { sizeOf } from "@/world/hq/pack";
import { HOUSE } from "@/world/hq/palette";
import { NAME } from "@/world/hq/plan";
import { WORDS } from "@/world/hq/words";
import { both, mix, shade } from "@/world/town/ink";
import type { Piece } from "@/world/town/kit";
import { layRug } from "@/world/town/rug";

const { PI } = Math;
const WARM = 0xff_d8_a4;
const RUG_UNDER = { d: 5.9, w: 5, x: 0, z: 3.05 };
const NOOK_UNDER = { d: NOOK.d - 0.1, w: NOOK.w - 0.1, x: 0, z: NOOK.d / 2 };
const SCREEN = { from: 2.6, half: 0.98, high: 1.42, to: 2.75 };
const SHEET = both(0xd4_da_da, 0x8c_9c_a0);

const bow = (
  { m }: HouseKit,
  [from, to]: readonly [number, number],
  [low, high]: readonly [number, number],
  { half, ink, top }: { half: number; ink: number; top: number }
) => {
  m.lathe(
    [
      [from, high],
      [from, low],
      [to, low],
      [to, high],
      [from, high],
    ],
    18,
    ink,
    {
      arc: half * 2,
      at: [0, 0, RING.z],
      isFlat: true,
      isOpen: true,
      paint: (up) => (up > 0.75 ? top : ink),
      turn: [0, PI - half, 0],
    }
  );

  for (const side of [-1, 1]) {
    const turn = PI + side * half;
    const middle = (from + to) / 2;

    m.box([0.1, high - low, to - from], ink, {
      top,
      at: [
        Math.sin(turn) * middle,
        (low + high) / 2,
        RING.z + Math.cos(turn) * middle,
      ],
      turn: [0, turn, 0],
    });
  }
};

const plaque = (
  { m, written }: HouseKit,
  name: string,
  {
    at,
    ink,
    isLit,
  }: { at: readonly [number, number, number]; ink: number; isLit: boolean }
) => {
  const [x, y, z] = at;

  m.box([2.6, 0.66, 0.16], HOUSE.oakPale, { at: [x, y, z], bevel: 0.03 });
  m.box([2.46, 0.52, 0.18], isLit ? ink : HOUSE.slate, {
    at: [x, y, z + 0.01],
    glow: isLit ? 0.55 : 0,
  });
  written(name, {
    at: [x, y, z + 0.108],
    glow: isLit ? 1 : 0.2,
    high: 0.62,
    ink: isLit ? HOUSE.white : HOUSE.steel,
    most: 2.3,
  });
};

const plant = ({ m }: HouseKit) => {
  m.cyl(0.12, 0.2, HOUSE.pot, { at: [0, 0.1, 0], end: 0.15, sides: 8 });
  m.ball(0.2, HOUSE.leaf, {
    at: [0, 0.34, 0],
    isFlat: true,
    rings: 4,
    sides: 7,
  });
};

const booth = (kit: HouseKit, name: string, blind: number) => {
  const { blot, lamp, m } = kit;
  const [from, to] = RING.desk;
  const { half, high } = SCREEN;

  blot([0, RING.z - 1.5], [5, 3.2], 0.32);
  bow(kit, [SCREEN.from, SCREEN.to], [0, high], {
    half,
    ink: HOUSE.petrol,
    top: HOUSE.petrol,
  });
  bow(kit, [SCREEN.from - 0.06, SCREEN.to + 0.06], [high, high + 0.12], {
    half: half + 0.02,
    ink: HOUSE.oak,
    top: HOUSE.oakPale,
  });
  bow(kit, [from + 0.1, to - 0.1], [0, DESK - 0.12], {
    half: RING.half - 0.03,
    ink: blind,
    top: blind,
  });
  bow(kit, [from, to], [DESK - 0.12, DESK], {
    half: RING.half,
    ink: HOUSE.oak,
    top: HOUSE.oakPale,
  });

  for (const [turn, make] of [
    [
      -1.08,
      () => {
        m.cyl(0.13, 0.24, HOUSE.cream, { at: [0, 0.12, 0], sides: 9 });
      },
    ],
    [
      1.08,
      () => {
        plant(kit);
      },
    ],
  ] as const) {
    const out = (from + to) / 2;

    m.group(
      {
        at: [Math.sin(turn) * -out, DESK, RING.z - Math.cos(turn) * out],
      },
      make
    );
  }

  for (const { x, yaw, z } of BENCH) {
    m.group({ at: [x, 0, z], turn: [0, yaw, 0] }, () => {
      m.box([0.62, 0.26, 0.56], HOUSE.petrolDark, {
        at: [0, 0.13, 0],
        bevel: 0.03,
      });
      m.box([0.66, 0.72, 0.12], shade(HOUSE.oak, 0.94), {
        at: [0, 0.62, -0.38],
        bevel: 0.03,
        top: HOUSE.oakPale,
      });
    });
  }

  plaque(kit, name, { at: NAME.open, ink: blind, isLit: true });
  lamp([0, RING.z - 1], 3, WARM, 0.5);
};

const covered = (kit: HouseKit, name: string) => {
  const { blot, m } = kit;

  blot([0, 1.3], [3, 2.2], 0.4);
  m.box([2.5, 0.82, 1.1], SHEET, { at: [0, 0.41, 1.3], bevel: 0.06 });
  m.box([0.9, 0.5, 0.5], shade(SHEET, 1.05), {
    at: [-0.4, 1.02, 1.2],
    bevel: 0.08,
  });
  m.box([2.62, 0.1, 1.22], shade(SHEET, 0.86), { at: [0, 0.07, 1.3] });
  plaque(kit, name, { at: NAME.off, ink: SHEET, isLit: false });
};

const desk = (kit: HouseKit) => {
  const { blot, lamp, m } = kit;

  blot([0, 1.4], [3.2, 2.4], 0.36);
  m.box([2.7, 0.12, 1.1], HOUSE.oak, {
    at: [0, DESK + 0.1, 1.4],
    bevel: 0.03,
    top: HOUSE.oakPale,
  });
  m.box([2.4, DESK, 0.86], HOUSE.petrol, { at: [0, DESK / 2, 1.42] });
  m.box([0.62, 0.26, 0.56], HOUSE.petrolDark, {
    at: [0.3, 0.13, 0.5],
    bevel: 0.03,
  });
  m.box([0.66, 0.76, 0.12], shade(HOUSE.oak, 0.94), {
    at: [0.3, 0.72, 0.2],
    bevel: 0.03,
    top: HOUSE.oakPale,
  });
  lamp([0, 1.6], 2.4, WARM, 0.5);
};

const quiet = (kit: HouseKit, name: string, ink: number) => {
  const { m } = kit;

  layRug(kit, NOOK_UNDER, {
    rim: ink,
    round: 0.4,
    top: mix(HOUSE.floor, ink, 0.16),
  });
  desk(kit);
  m.box([0.62, 0.04, 0.4], HOUSE.steel, { at: [0.3, DESK + 0.18, 1.35] });
  m.group({ at: [-0.86, DESK + 0.16, 1.35] }, () => {
    plant(kit);
  });
  plaque(kit, name, { ink, at: NAME.quiet, isLit: true });
};

const empty = (kit: HouseKit) => {
  desk(kit);
  kit.m.cyl(0.12, 0.3, HOUSE.aqua, { at: [0.8, DESK + 0.31, 1.35], sides: 9 });
  plaque(kit, WORDS.free, {
    at: NAME.free,
    ink: mix(HOUSE.marigold, HOUSE.oak, 0.3),
    isLit: true,
  });
};

/** The corner of one machine: a desk that bows round whoever waits, or one under a sheet where it is off. */
export const suitePiece = ({ kind, name, x, z }: Suite, ink: number) => {
  const { d, w } = sizeOf(kind);

  return {
    d,
    w,
    z,
    build: (kit) => {
      shifted(kit, [x, 0, z], (own) => {
        if (kind === "open") {
          layRug(own, RUG_UNDER, {
            rim: ink,
            top: mix(HOUSE.floor, ink, 0.16),
          });
          booth(own, name, ink);
        } else if (kind === "quiet") {
          quiet(own, name, ink);
        } else if (kind === "off") {
          covered(own, name);
        } else {
          empty(own);
        }
      });
    },
    key: `suite:${name}:${kind}`,
    x: x - w / 2,
  } satisfies Piece<HouseKit>;
};
