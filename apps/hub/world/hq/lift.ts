import { LIFT } from "@/world/hq/floor";
import { shifted } from "@/world/hq/kit";
import type { HouseKit } from "@/world/hq/kit";
import { points, rides } from "@/world/hq/motions";
import { HOUSE } from "@/world/hq/palette";
import { WORDS } from "@/world/hq/words";
import { both, shade } from "@/world/town/ink";
import type { Piece } from "@/world/town/kit";

const { PI } = Math;
const WARM = 0xff_d0_90;
const BODY = 3;
const OPEN = { high: 2.15, wide: 1.5 } as const;
const DOOR = { high: 1.95, wide: 0.92 } as const;

const crate = (
  { m }: HouseKit,
  [x, y, z]: readonly [number, number, number],
  size: number,
  ink: number,
  turn = 0
) => {
  m.group({ at: [x, y, z], turn: [0, turn, 0] }, () => {
    m.box([size, size * 0.8, size], ink, {
      at: [0, size * 0.4, 0],
      bevel: 0.02,
      top: shade(ink, 1.1),
    });
    m.box([size + 0.02, size * 0.16, size + 0.02], shade(ink, 0.8), {
      at: [0, size * 0.4, 0],
    });
  });
};

const body = (kit: HouseKit) => {
  const { blot, m } = kit;
  const { d, door, middle, w } = LIFT;
  const [from, to] = [middle - OPEN.wide / 2, middle + OPEN.wide / 2];
  const [left, right] = [door - DOOR.wide / 2, door + DOOR.wide / 2];

  blot([w / 2, d / 2 + 0.3], [w * 1.25, d * 1.5], 0.5);

  for (const [a, b] of [
    [0, from],
    [to, left],
    [right, w],
  ] as const) {
    m.box([b - a, BODY, d], HOUSE.petrol, {
      at: [(a + b) / 2, BODY / 2, d / 2],
    });
  }

  m.box([OPEN.wide, BODY - OPEN.high, d], HOUSE.petrol, {
    at: [middle, (BODY + OPEN.high) / 2, d / 2],
  });
  m.box([DOOR.wide, BODY - DOOR.high, d], HOUSE.petrol, {
    at: [door, (BODY + DOOR.high) / 2, d / 2],
  });
  m.box([w, BODY, 0.1], HOUSE.petrolDark, { at: [w / 2, BODY / 2, 0.05] });
  m.box([w + 0.12, 0.34, d + 0.1], HOUSE.petrolDark, {
    at: [w / 2, 0.17, d / 2],
    bevel: 0.03,
  });

  for (const x of [0.13, w - 0.13]) {
    m.box([0.34, BODY - 0.3, 0.12], HOUSE.petrolPale, {
      at: [x, BODY / 2 + 0.12, d + 0.02],
      bevel: 0.03,
    });
  }

  m.box([0.12, BODY - 0.3, 0.34], HOUSE.petrolPale, {
    at: [-0.02, BODY / 2 + 0.12, d - 0.13],
    bevel: 0.03,
  });
  m.box([0.12, BODY - 0.3, 0.34], HOUSE.petrolPale, {
    at: [-0.02, BODY / 2 + 0.12, 0.3],
    bevel: 0.03,
  });
  m.box([w + 0.24, 0.18, d + 0.24], HOUSE.oak, {
    at: [w / 2, BODY + 0.09, d / 2],
    bevel: 0.04,
    top: HOUSE.oakPale,
  });
};

const frames = ({ m, written }: HouseKit) => {
  const { d, door, middle } = LIFT;

  for (const [x, { high, wide }] of [
    [middle, OPEN],
    [door, DOOR],
  ] as const) {
    m.box([wide + 0.36, 0.2, 0.16], HOUSE.oak, {
      at: [x, high + 0.1, d + 0.04],
      bevel: 0.03,
      front: HOUSE.oakPale,
    });

    for (const side of [-1, 1]) {
      m.box([0.18, high, 0.16], HOUSE.oak, {
        at: [x + side * (wide / 2 + 0.09), high / 2, d + 0.04],
        bevel: 0.03,
        front: HOUSE.oakPale,
      });
    }
  }

  m.box([1.7, 0.42, 0.12], HOUSE.cream, {
    at: [middle, 2.68, d + 0.05],
    bevel: 0.03,
    glow: 0.5,
  });
  written(WORDS.board, {
    at: [middle, 2.68, d + 0.118],
    glow: 0.2,
    high: 0.4,
    ink: HOUSE.petrolDark,
    isOneLine: true,
    most: 1.5,
  });
  m.cyl(0.3, 0.1, HOUSE.oakPale, {
    at: [door, 2.62, d + 0.05],
    sides: 20,
    turn: [PI / 2, 0, 0],
  });
  m.cyl(0.24, 0.12, HOUSE.petrolDark, {
    at: [door, 2.62, d + 0.05],
    sides: 20,
    turn: [PI / 2, 0, 0],
  });
  written(WORDS.floor, {
    at: [door, 2.62, d + 0.116],
    glow: 0.8,
    high: 0.34,
    ink: HOUSE.cream,
    isOneLine: true,
    most: 0.36,
  });
  m.box([DOOR.wide, DOOR.high, 0.06], both(0xe8_c8_90, 0xff_d4_8c), {
    at: [door, DOOR.high / 2, d - 0.55],
    glow: 0.85,
  });
  m.box([DOOR.wide, 0.03, 0.6], HOUSE.oakPale, { at: [door, 0.35, d - 0.3] });
};

const crown = (kit: HouseKit) => {
  const { m, mover } = kit;
  const { d, high, w } = LIFT;
  const [x, low] = [w / 2, BODY + 0.18];
  const tall = high - low - 0.18;
  const front = d - 0.18;
  const y = low + tall * 0.52;

  m.box([w - 1.1, tall, d - 0.5], HOUSE.petrol, {
    at: [x, low + tall / 2, d / 2 - 0.05],
  });
  m.box([w - 0.86, 0.18, d - 0.26], HOUSE.oak, {
    at: [x, high - 0.09, d / 2 - 0.05],
    bevel: 0.04,
    top: HOUSE.oakPale,
  });

  m.cyl(0.62, 0.2, HOUSE.petrolDark, {
    at: [x, y, front - 0.12],
    sides: 28,
    turn: [PI / 2, 0, 0],
  });
  m.cyl(0.52, 0.06, HOUSE.cream, {
    at: [x, y, front],
    glow: 0.9,
    sides: 28,
    turn: [PI / 2, 0, 0],
  });

  for (let tick = 0; tick < 5; tick += 1) {
    const turn = 1.15 - (tick / 4) * 2.3;

    m.box([0.07, 0.13, 0.02], HOUSE.petrolDark, {
      at: [x - Math.sin(turn) * 0.4, y + Math.cos(turn) * 0.4, front + 0.035],
      turn: [0, 0, turn],
    });
  }

  mover(points, [x, y, front + 0.05], () => {
    m.box([0.08, 0.4, 0.03], HOUSE.petrolDark, { at: [0, 0.14, 0] });
    m.cyl(0.09, 0.05, HOUSE.marigold, { sides: 12, turn: [PI / 2, 0, 0] });
  });
};

const belt = (kit: HouseKit) => {
  const { blot, lamp, m } = kit;
  const { belt: long, d, middle: x } = LIFT;
  const z = d + long / 2;

  blot([x, z], [1.7, long * 1.15], 0.45);
  m.box([1.06, 0.4, long], HOUSE.petrolDark, { at: [x, 0.2, z] });
  m.box([0.82, 0.05, long + 0.02], HOUSE.slate, { at: [x, 0.43, z] });

  for (let slat = 0; slat < 7; slat += 1) {
    m.box([0.82, 0.02, 0.07], shade(HOUSE.slate, 0.8), {
      at: [x, 0.462, d + 0.18 + (slat * (long - 0.36)) / 6],
    });
  }

  for (const side of [-1, 1]) {
    m.box([0.16, 0.18, long + 0.08], HOUSE.oak, {
      at: [x + side * 0.5, 0.46, z],
      bevel: 0.03,
      top: HOUSE.oakPale,
    });
  }

  m.box([1.16, 0.3, 0.14], HOUSE.oak, {
    at: [x, 0.34, d + long + 0.05],
    bevel: 0.03,
    front: HOUSE.oakPale,
  });
  lamp([x, d + 0.5], 2.6, WARM, 0.8);
  lamp([LIFT.door, d + 0.3], 1.6, WARM, 0.6);
};

const car = (kit: HouseKit) => {
  const { m, mover } = kit;
  const { d, middle } = LIFT;

  m.box([OPEN.wide, OPEN.high, 0.05], both(0x6c_8c_90, 0x24_44_4c), {
    at: [middle, OPEN.high / 2, 0.14],
  });
  mover(rides(2.4), [middle, 0, d / 2], () => {
    m.box([OPEN.wide - 0.06, 0.12, d - 0.3], HOUSE.oakDark, {
      at: [0, 0.4, 0],
    });
    m.box([OPEN.wide - 0.06, 1.66, 0.08], both(0xe8_c8_90, 0xff_d4_8c), {
      at: [0, 1.28, -d / 2 + 0.3],
      glow: 0.8,
    });
    crate(kit, [-0.36, 0.46, 0.1], 0.6, HOUSE.oak, 0.1);
    crate(kit, [0.34, 0.46, 0.16], 0.5, HOUSE.oakPale, -0.2);
    crate(kit, [-0.3, 0.94, 0.1], 0.42, HOUSE.oakPale, 0.4);
  });
};

/** The tower that work comes up in, the belt it lies on until somebody takes it, and the door of the staff. */
export const liftPiece = () =>
  ({
    build: (kit) => {
      shifted(kit, [LIFT.x, 0, 0], (own) => {
        body(own);
        frames(own);
        crown(own);
        belt(own);
        car(own);
      });
    },
    d: LIFT.d + LIFT.belt,
    key: "lift",
    w: LIFT.w,
    x: LIFT.x,
    z: 0,
  }) satisfies Piece<HouseKit>;
