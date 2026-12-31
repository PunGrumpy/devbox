import type { Vec3 } from "@/world/engine/types";
import { DISHES } from "@/world/kitchen/dishes";
import { COUNTER, LOTS, STEP } from "@/world/kitchen/floor";
import type { Stove, StoveKind } from "@/world/kitchen/floor";
import { shifted } from "@/world/kitchen/kit";
import type { HouseKit } from "@/world/kitchen/kit";
import { HOUSE } from "@/world/kitchen/palette";
import { NAME } from "@/world/kitchen/plan";
import { WORDS } from "@/world/kitchen/words";
import { mix, shade } from "@/world/town/ink";
import type { Piece } from "@/world/town/kit";
import { layRug } from "@/world/town/rug";

const { PI } = Math;
const MAT = { d: 4.3, w: 5.7, x: 0, z: 2.75 };
const CART_MAT = { d: 1.9, w: 2.7, x: 0, z: 1.05 };
const CART = { d: 0.8, high: 0.74, w: 2.2, z: 1.05 };

const plate = (
  { m, written }: HouseKit,
  name: string,
  { ink, isLit, kind }: { ink: number; isLit: boolean; kind: StoveKind }
) => {
  const wide = LOTS[kind].w > LOTS.quiet.w ? 2.8 : 2.3;
  const rim = isLit ? HOUSE.glaze : HOUSE.steel;
  const back = isLit ? ink : HOUSE.steelDark;

  m.group({ at: [...NAME[kind]] }, () => {
    m.box([wide, 0.68, 0.1], shade(back, 0.7), { bevel: 0.03 });
    m.box([wide - 0.06, 0.62, 0.03], rim, {
      at: [0, 0, 0.05],
      glow: isLit ? 0.5 : 0,
    });
    m.box([wide - 0.16, 0.52, 0.03], back, {
      at: [0, 0, 0.06],
      glow: isLit ? 0.55 : 0,
    });
    written(name, {
      at: [0, 0, 0.082],
      glow: isLit ? 1 : 0.2,
      high: 0.64,
      ink: isLit ? HOUSE.white : HOUSE.steel,
      most: wide - 0.34,
    });
  });
};

const hood = ({ halo, m }: HouseKit) => {
  const [, y, z] = NAME.open;
  const [wide, narrow, deep] = [3.5, 2.2, 0.72];
  const foot = y - 0.38;
  const top = y + 0.5;
  const back = z - deep;

  for (const side of [-1, 1]) {
    m.box([0.12, foot + 0.1, 0.12], HOUSE.steelDark, {
      at: [side * (wide / 2 - 0.1), (foot + 0.1) / 2, back + 0.2],
    });
  }

  m.box([wide, 0.16, deep], HOUSE.steel, {
    at: [0, foot + 0.04, back + deep / 2],
    bevel: 0.02,
  });
  m.face(
    [
      [-wide / 2, foot + 0.12, z],
      [wide / 2, foot + 0.12, z],
      [narrow / 2, top, back + 0.42],
      [-narrow / 2, top, back + 0.42],
    ],
    HOUSE.steel
  );
  m.face(
    [
      [wide / 2, foot + 0.12, z],
      [wide / 2, foot + 0.12, back],
      [narrow / 2, top, back],
      [narrow / 2, top, back + 0.42],
    ],
    HOUSE.steelDark
  );
  m.face(
    [
      [-narrow / 2, top, back + 0.42],
      [narrow / 2, top, back + 0.42],
      [narrow / 2, top, back],
      [-narrow / 2, top, back],
    ],
    HOUSE.steelDark
  );
  m.box([wide - 0.5, 0.07, 0.12], HOUSE.white, {
    at: [0, foot - 0.07, z - 0.12],
    shine: 0.95,
  });
  halo([0, foot - 0.1, z], 3.2, 0xe8_f4_ff, 0.34);
};

const counter = ({ m, picture }: HouseKit) => {
  const { d, high, w, z } = COUNTER;

  m.box([w - 0.1, high - 0.1, d - 0.1], HOUSE.blueDeep, {
    at: [0, (high - 0.1) / 2, z],
  });
  m.box([w - 0.06, 0.1, d - 0.06], HOUSE.blueDeep, { at: [0, 0.06, z] });
  m.box([w, 0.1, d], HOUSE.steel, {
    at: [0, high - 0.05, z],
    bevel: 0.025,
    top: shade(HOUSE.steel, 0.92),
  });
  picture("tiles", [w - 0.1, high - 0.22], {
    at: [0, high / 2, z + d / 2 - 0.045],
  });
  picture("tiles", [d - 0.1, high - 0.22], {
    at: [w / 2 - 0.045, high / 2, z],
    turn: [0, PI / 2, 0],
  });

  for (let at = 0; at < 4; at += 1) {
    m.box([1.16, STEP, 0.72], HOUSE.teak, {
      at: [(at - 1.5) * 1.22, STEP / 2, 1.42],
      top: at % 2 === 0 ? HOUSE.teak : shade(HOUSE.teak, 1.08),
    });
  }
};

const board = ({ m }: HouseKit) => {
  m.cyl(0.36, 0.14, HOUSE.teak, {
    at: [0, 0.07, 0],
    sides: 13,
    top: HOUSE.teakPale,
  });

  for (const [x, z, ink] of [
    [-0.14, 0.1, HOUSE.leaf],
    [0.02, 0.16, HOUSE.leaf],
    [0.16, 0.06, HOUSE.amber],
    [-0.2, -0.08, 0xec_f0_c0],
  ] as const) {
    m.box([0.13, 0.05, 0.08], ink, { at: [x, 0.165, z], turn: [0, x * 7, 0] });
  }
};

const jars = ({ m }: HouseKit) => {
  for (const [x, z, high, ink] of [
    [-0.2, -0.1, 0.4, 0x6c_44_2c],
    [0, -0.18, 0.46, HOUSE.leafDark],
    [0.2, -0.1, 0.4, HOUSE.amber],
  ] as const) {
    m.lathe(
      [
        [0.08, 0],
        [0.085, high * 0.6],
        [0.035, high * 0.8],
        [0.035, high],
      ],
      7,
      ink,
      { at: [x, 0, z] }
    );
    m.cyl(0.045, 0.06, HOUSE.bone, { at: [x, high + 0.02, z], sides: 5 });
  }
};

const gas = ({ blot, m }: HouseKit, isOn: boolean) => {
  const ink = isOn ? HOUSE.blue : HOUSE.steelDark;

  blot([0, 0], [0.9, 0.9], 0.4);
  m.lathe(
    [
      [0.2, 0],
      [0.27, 0.06],
      [0.27, 0.6],
      [0.16, 0.74],
      [0, 0.76],
    ],
    11,
    ink
  );
  m.cyl(0.13, 0.14, ink, { at: [0, 0.82, 0], isOpen: true, sides: 10 });
  m.cyl(0.05, 0.12, HOUSE.brass, { at: [0, 0.84, 0], sides: 6 });
};

const cooks = (kit: HouseKit, { kind, name }: Stove, ink: number) => {
  const { high, z } = COUNTER;

  kit.blot([0, z + 0.1], [6, 2.2], 0.46);
  hood(kit);
  counter(kit);
  plate(kit, kind === "free" ? WORDS.free : name, { ink, kind, isLit: true });
  shifted(kit, [2.76, 0, 1.5], (own) => {
    gas(own, kind === "open");
  });

  shifted(kit, [-1.86, high, z - 0.12], board);
  shifted(kit, [1.4, high, z - 0.2], jars);
  kit.pool([0, 2.2], 3.4, 0.6);
  kit.pool([0.4, 4.2], 2.6, 0.62);
};

const cart = ({ m, stool }: HouseKit, isOn: boolean) => {
  const { d, high, w, z } = CART;

  m.box([w, high - 0.1, d], isOn ? HOUSE.blue : HOUSE.steelDark, {
    at: [0, (high + 0.12) / 2, z],
    bevel: 0.02,
  });
  m.box([w + 0.12, 0.08, d + 0.12], HOUSE.steel, {
    at: [0, high + 0.04, z],
    bevel: 0.02,
  });

  for (const x of [-0.78, 0.78]) {
    m.cyl(0.24, 0.08, HOUSE.char, {
      at: [x, 0.24, z + d / 2 + 0.05],
      sides: 14,
      turn: [PI / 2, 0, 0],
    });
    m.cyl(0.1, 0.1, HOUSE.steel, {
      at: [x, 0.24, z + d / 2 + 0.06],
      sides: 8,
      turn: [PI / 2, 0, 0],
    });
  }

  if (isOn) {
    stool([1.28, 0, z + 0.7], HOUSE.amber);
  }
};

const quiet = (kit: HouseKit, { kind, name }: Stove, ink: number) => {
  kit.blot([0, CART.z], [3, 1.7], 0.42);
  cart(kit, true);
  plate(kit, name, { ink, kind, isLit: true });
  kit.pool([0, 1.5], 2.1, 0.5);
};

const shut = (kit: HouseKit, { kind, name }: Stove) => {
  const { m } = kit;
  const top = CART.high + 0.08;

  kit.blot([0, CART.z], [3, 1.7], 0.42);
  cart(kit, false);
  plate(kit, name, { ink: HOUSE.steelDark, isLit: false, kind });

  for (const [x, r, high] of [
    [-0.62, 0.34, 0.42],
    [0.12, 0.28, 0.34],
  ] as const) {
    m.lathe(
      [
        [r, 0],
        [r, 0.05],
        [r * 0.9, 0.05],
        [r * 0.86, high],
        [0, high + 0.02],
      ],
      16,
      HOUSE.steelDark,
      { at: [x, top, CART.z + 0.1] }
    );
  }

  m.lathe(
    [
      [0.34, 0],
      [0.3, 0.14],
      [0.2, 0.34],
      [0, 0.42],
    ],
    12,
    HOUSE.cream,
    { at: [0.72, top, CART.z + 0.1], isFlat: true }
  );
};

/** The stove of one machine: a counter with a fire on it, or a cart where nobody is, turned over where it is off. */
export const stovePiece = (stove: Stove, ink: number) => {
  const { kind, name, x, z } = stove;
  const { d, w } = LOTS[kind];

  return {
    d,
    w,
    z,
    build: (kit) => {
      shifted(kit, [x, 0, z], (own) => {
        if (kind !== "off") {
          layRug(own, kind === "quiet" ? CART_MAT : MAT, {
            rim: ink,
            top: mix(shade(HOUSE.floor, 0.8), ink, 0.3),
          });
        }

        if (kind === "off") {
          shut(own, stove);
        } else if (kind === "quiet") {
          quiet(own, stove, ink);
        } else {
          cooks(own, stove, ink);
        }
      });
    },
    key: `stove:${name}:${kind}`,
    x: x - w / 2,
  } satisfies Piece<HouseKit>;
};

/** What is made at `stove`. It is a piece of its own, since another dish can come to a machine that stays. */
export const dishPieces = ({ dish, kind, name, x, z }: Stove) => {
  if (kind === "free" || kind === "off") {
    return [];
  }

  const isOn = kind === "open";
  const [d, w] = isOn ? [COUNTER.d, 2.4] : [CART.d, CART.w];

  const at = [
    x,
    isOn ? COUNTER.high : CART.high + 0.08,
    z + (isOn ? COUNTER.z - 0.06 : CART.z + 0.04),
  ] satisfies Vec3;

  return [
    {
      d,
      w,
      build: (kit) => {
        shifted(
          kit,
          at,
          (own) => {
            DISHES[dish](own, isOn);
          },
          isOn ? 1 : 0.78
        );
      },
      key: `dish:${name}:${kind}:${dish}`,
      x: x - w / 2,
      z: at[2] - d / 2,
    } satisfies Piece<HouseKit>,
  ];
};
