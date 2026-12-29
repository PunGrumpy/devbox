import type { Vec2, Vec3 } from "@/world/engine/types";
import {
  BACK,
  COVER,
  DEEP,
  PAVEMENT,
  SLAB,
  STAIRS,
  STOREYS,
  STREET,
} from "@/world/hq/house";
import type { House, Storey } from "@/world/hq/house";
import type { HouseKit } from "@/world/hq/kit";
import { HOUSE } from "@/world/hq/palette";
import { signOf } from "@/world/hq/plan";
import { flightsOf } from "@/world/hq/way";
import type { Flight } from "@/world/hq/way";
import { WORDS } from "@/world/hq/words";
import { both } from "@/world/town/ink";
import { chance } from "@/world/town/kit";
import type { Piece } from "@/world/town/kit";

const { PI } = Math;
const OUT = 0.14;
const ROOM = STOREYS.rise - SLAB;
const WINDOW = both(0x9a_d2_f0, 0xff_c4_70);
const DARK = both(0x86_bc_dc, 0x2e_3e_86);

const slab = ({ m }: HouseKit, [x, z]: Vec2, [w, d]: Vec2, y: number) => {
  m.box([w + OUT * 2, SLAB, d], HOUSE.wall, {
    at: [x + w / 2, y - SLAB / 2, z + d / 2],
    bevel: 0.07,
  });
  m.box([w + OUT, 0.035, 0.05], HOUSE.lit, {
    at: [x + w / 2, y - SLAB - 0.012, z + d - 0.09],
    glow: 0.95,
  });
};

const sideWindows = (
  { m }: HouseKit,
  x: number,
  [from, until]: Vec2,
  y: number,
  seed: number
) => {
  const count = Math.floor((until - from - 0.3) / 0.95);

  for (let index = 0; index < count; index += 1) {
    const isLit = chance(index * 7 + seed * 3) > 0.34;
    const z = until - 0.62 - index * 0.95;

    m.box([0.05, 1.18, 0.62], HOUSE.paper, {
      at: [x + 0.012, y + 1.06, z],
      bevel: 0.012,
    });
    m.box([0.05, 1.06, 0.5], isLit ? WINDOW : DARK, {
      at: [x + 0.03, y + 1.06, z],
      glow: isLit ? 0.9 : 0.25,
    });
    m.box([0.052, 1.06, 0.03], HOUSE.paper, { at: [x + 0.034, y + 1.06, z] });

    if (isLit && chance(index * 5 + seed) > 0.5) {
      m.box([0.054, 0.42, 0.5], HOUSE.cream, {
        at: [x + 0.034, y + 1.38, z],
        glow: 0.4,
      });
    }
  }
};

const massOf = (
  kit: HouseKit,
  { inner }: House,
  { front, seed, y }: { front: number; seed: number; y: number }
) => {
  const back = BACK - 0.4;
  const d = front - back;
  const high = ROOM + 0.02;

  kit.m.box([inner.w, high, d], HOUSE.wall, {
    at: [inner.x + inner.w / 2, y + high / 2 - 0.01, back + d / 2],
  });
  sideWindows(kit, inner.x + inner.w, [back, front], y, seed);
};

const hangsOver = ({ m }: HouseKit, [x, y, z]: Vec3, seed: number) => {
  for (let index = 0; index < 5; index += 1) {
    const by = chance(seed * 3 + index);
    const size = 0.2 - Math.abs(index - 2) * 0.035;

    m.ball(1, index % 2 === 0 ? HOUSE.leaf : HOUSE.leafDark, {
      at: [x + (index - 2) * 0.22, y + 0.02 - by * 0.24, z + 0.03],
      isFlat: true,
      rings: 3,
      scale: [size, size * (1.1 + by * 0.8), size * 0.72],
      sides: 6,
    });
  }
};

const storeyShell = (kit: HouseKit, house: House, storey: Storey) => {
  const { inner } = house;
  const { d, y, z } = storey;
  const { lamp, m, railing } = kit;
  const right = inner.x + inner.w;
  const front = z + d;
  const seed = Math.round(y * 7);

  slab(kit, [inner.x, z - 0.1], [inner.w, d + 0.1], y);
  massOf(kit, house, { seed, y, front: z - 0.06 });
  railing([inner.x + 0.06, front - 0.1], [right - 0.04, front - 0.1], y);
  railing([right - 0.04, front - 0.1], [right - 0.04, z + COVER + 0.12], y);
  railing(
    [inner.x + 0.04, front - 0.1],
    [inner.x + 0.04, storey.lane + 0.42],
    y
  );

  for (const x of [inner.x + 0.1, right - 0.1]) {
    m.cyl(0.075, ROOM, HOUSE.wall, {
      at: [x, y + ROOM / 2, z + COVER - 0.2],
      sides: 8,
    });
  }

  m.box([0.1, ROOM, COVER - 0.24], HOUSE.wall, {
    at: [inner.x + 0.05, y + ROOM / 2, z + (COVER - 0.24) / 2],
  });

  for (const [index, x] of [inner.x + 0.6, right - 0.6].entries()) {
    hangsOver(kit, [x, y, front], index + seed);
  }

  lamp(
    [inner.x + inner.w / 2, front + 0.4],
    inner.w * 0.3,
    0xff_c8_7a,
    0.12,
    y - STOREYS.rise
  );
};

const STEPS = 9;

const flightOf = (kit: HouseKit, { from, to }: Flight, isOutside: boolean) => {
  const { m } = kit;
  const { half, wide, x } = STAIRS;
  const drop = from.y - to.y;
  const run = to.z - from.z;

  m.box([wide, 0.12, half * 2 + 0.06], HOUSE.wall, {
    at: [x, from.y - 0.06, from.z - half],
    bevel: 0.03,
  });

  for (let step = 1; step < STEPS; step += 1) {
    const part = step / STEPS;

    m.box([wide - 0.08, 0.07, run / STEPS + 0.05], HOUSE.oakPale, {
      at: [
        x,
        from.y - drop * part - 0.035,
        from.z + run * (part - 0.5 / STEPS),
      ],
    });
  }

  for (const side of [-1, 1]) {
    const at = x + (side * wide) / 2;

    m.bar(
      [at, from.y - 0.1, from.z],
      [at, to.y - 0.02, to.z],
      0.055,
      HOUSE.wall,
      { sides: 4 }
    );

    if (side < 0 || isOutside) {
      m.bar(
        [at, from.y + 0.62, from.z],
        [at, to.y + 0.62, to.z],
        0.03,
        HOUSE.oakPale,
        { sides: 4 }
      );
      m.bar(
        [at, from.y + 0.62, from.z - half * 2],
        [at, from.y + 0.62, from.z],
        0.03,
        HOUSE.oakPale,
        { sides: 4 }
      );

      for (const part of [0, 0.33, 0.66, 1]) {
        const y = from.y - drop * part;
        const z = from.z + run * part;

        m.bar([at, y, z], [at, y + 0.62, z], 0.02, HOUSE.steel, { sides: 3 });
      }
    }
  }

  kit.lamp([x, from.z], 1.5, 0xff_d0_90, 0.5, from.y);
};

const roofOf = (kit: HouseKit, house: House, sign: string | null) => {
  const { inner, tall } = house;
  const { halo, lamp, m, written } = kit;
  const { high, wide, x, y, z } = signOf(house);
  const right = inner.x + inner.w;
  const deep = COVER + 0.4;

  slab(kit, [inner.x, BACK - 0.4], [inner.w, deep], tall);
  m.box([inner.w - 0.1, 0.03, deep - 0.3], HOUSE.shade, {
    at: [inner.x + inner.w / 2, tall + 0.01, BACK - 0.4 + deep / 2],
  });

  for (const part of [0.1, 0.5, 0.9]) {
    const at = x + (part - 0.5) * wide;

    m.bar(
      [at, tall, z - 0.06],
      [at, y + high * 0.2, z - 0.06],
      0.03,
      HOUSE.slate
    );
    m.bar(
      [at, tall, z - 0.7],
      [at, y + high * 0.1, z - 0.08],
      0.025,
      HOUSE.slate
    );
  }

  m.box([wide * 1.02, 0.05, 0.05], HOUSE.slate, {
    at: [x, y - high * 0.42, z - 0.07],
  });
  m.box([wide * 1.02, 0.05, 0.05], HOUSE.slate, {
    at: [x, y + high * 0.18, z - 0.07],
  });

  const long = written(sign ?? WORDS.house, {
    at: [x, y, z],
    deep: 0.12,
    high: high * 1.36,
    ink: both(0x24_6c_c8, 0xff_e4_a8),
    isOneLine: true,
    most: wide,
    shine: 0,
    glow: 1,
  });

  for (let at = -long / 2 + high / 2; at < long / 2; at += high * 1.1) {
    halo([x + at, y, z + 0.05], high * 2.9, 0xff_c0_60, 0.26);
  }

  lamp([x, z + 0.2], wide * 0.5, 0xff_c8_70, 0.7, tall);

  m.cyl(0.42, 0.72, HOUSE.steel, {
    at: [right - 0.72, tall + 0.62, BACK + 0.24],
    sides: 14,
    top: 0xda_e2_ec,
  });

  for (const off of [-0.28, 0.28]) {
    m.box([0.06, 0.28, 0.5], HOUSE.slate, {
      at: [right - 0.72 + off, tall + 0.13, BACK + 0.24],
    });
  }

  m.box([0.8, 0.5, 0.5], HOUSE.paper, {
    at: [inner.x + 0.75, tall + 0.27, BACK + 0.2],
    bevel: 0.03,
  });
  m.cyl(0.18, 0.03, HOUSE.slate, {
    at: [inner.x + 0.62, tall + 0.28, BACK + 0.46],
    sides: 12,
    turn: [PI / 2, 0, 0],
  });
};

const groundOf = (kit: HouseKit, { d, w }: House) => {
  const { m } = kit;
  const deep = d + PAVEMENT;

  m.box([w, -DEEP, deep], HOUSE.shade, {
    at: [w / 2, DEEP / 2 - 0.002, deep / 2],
    bevel: 0.08,
  });
  m.box([w + 0.02, 0.05, 0.03], HOUSE.lit, {
    at: [w / 2, DEEP * 0.55, deep],
    glow: 0.6,
  });
};

/** What carries the house: its floors, its walls, its stairs and its roof. */
export const shellPieces = (house: House, sign: string | null) => {
  const { d, inner, storeys, tall, w } = house;
  const deep = d + PAVEMENT;
  const flights = flightsOf(storeys, d);
  const count = storeys.length;

  return [
    {
      w,
      build: (kit) => {
        groundOf(kit, house);
      },
      d: deep,
      key: "ground",
      x: 0,
      z: 0,
    },
    {
      d,
      build: (kit) => {
        massOf(kit, house, { front: d - STREET.deep, seed: 1, y: 0 });
      },
      key: "street:mass",
      w: inner.w,
      x: inner.x,
      z: 0,
    },
    ...storeys.flatMap((storey, index) => {
      const flight = flights[index];
      const key = `storey:${count - index}`;

      return [
        {
          key,
          build: (kit) => {
            storeyShell(kit, house, storey);
          },
          d: storey.d,
          w: inner.w,
          x: inner.x,
          y: storey.y,
          z: storey.z,
        },
        ...(flight === undefined
          ? []
          : [
              {
                build: (kit) => {
                  flightOf(kit, flight, index === count - 1);
                },
                d: 1,
                key: `${key}/stairs`,
                w: 1,
                x: 0,
                y: storey.y,
                z: storey.lane,
              } satisfies Piece<HouseKit>,
            ]),
      ] satisfies readonly Piece<HouseKit>[];
    }),
    {
      build: (kit) => {
        roofOf(kit, house, sign);
      },
      d: 2,
      key: "roof",
      w: inner.w,
      x: inner.x,
      y: tall,
      z: 0,
    },
  ] satisfies readonly Piece<HouseKit>[];
};

/** Where slip `index` of what is merged is pinned up, on the wall behind the tube. */
export const slipAt = ({ slips: { x, z } }: House, index: number) =>
  [
    x + ((index % 3) - 1) * 0.3,
    1.62 - Math.floor(index / 3) * 0.3,
    z + 0.06,
  ] satisfies Vec3;
