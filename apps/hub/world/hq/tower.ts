import type { Vec2 } from "@/world/engine/types";
import { BAND, DEEP, GARDEN, STEPS } from "@/world/hq/floor";
import type { Floor, Site } from "@/world/hq/floor";
import { shifted } from "@/world/hq/kit";
import type { HouseKit } from "@/world/hq/kit";
import { swings } from "@/world/hq/motions";
import { HOUSE } from "@/world/hq/palette";
import { both, shade } from "@/world/town/ink";
import { chance } from "@/world/town/kit";
import type { Piece } from "@/world/town/kit";

const WARM = 0xff_cc_84;

const PANES = [
  both(0x8f_c4_d4, 0xff_d0_7c),
  both(0xa6_d2_de, 0xff_c0_62),
  both(0x7c_b4_c6, 0xff_de_9c),
  both(0x6a_a0_b2, 0x1c_46_54),
];

const facade = (
  { facing, m }: HouseKit,
  from: Vec2,
  way: "front" | "left" | "right",
  { long, seed, top }: { long: number; seed: number; top: number }
) => {
  const { from: low, to: high } = BAND;
  const count = Math.max(1, Math.round(long / 0.86));
  const wide = long / count;

  facing(from, way, () => {
    m.box([long + 0.1, 0.11, 0.14], HOUSE.marigold, {
      at: [long / 2, top - 0.1, 0.03],
      bevel: 0.02,
      glow: 0.55,
    });
    m.box([long, 0.09, 0.1], HOUSE.frame, { at: [long / 2, top - 0.22, 0.02] });
    m.box([long, 0.08, 0.16], HOUSE.steel, {
      at: [long / 2, high + 0.05, 0.03],
      bevel: 0.02,
    });
    m.box([long, 0.1, 0.18], HOUSE.steel, {
      at: [long / 2, low - 0.05, 0.03],
      bevel: 0.02,
    });
    m.box([long + 0.08, 0.16, 0.12], HOUSE.stoneDark, {
      at: [long / 2, DEEP + 0.08, 0.03],
    });

    for (let index = 0; index < count; index += 1) {
      const at = (index + 0.5) * wide;
      const kind = Math.floor(chance(index * 3 + seed) * 5.4);
      const ink = PANES[Math.min(3, kind)] ?? HOUSE.lit;
      const isLit = kind !== 3;

      m.box([wide - 0.1, high - low, 0.02], ink, {
        at: [at, (low + high) / 2, 0.02],
        glow: isLit ? 0.92 : 0.2,
      });
      m.box([0.09, high - low + 0.06, 0.12], HOUSE.frame, {
        at: [index * wide, (low + high) / 2, 0.03],
      });

      if (kind === 1) {
        m.box([wide - 0.12, 0.3, 0.03], HOUSE.oakPale, {
          at: [at, high - 0.15, 0.03],
          glow: 0.5,
        });
      } else if (kind === 0) {
        m.ball(0.1, 0x24_30_36, {
          at: [at + 0.1, low + 0.3, 0.02],
          rings: 4,
          scale: [1, 1, 0.3],
          sides: 7,
        });
        m.box([0.26, 0.2, 0.02], 0x24_30_36, {
          at: [at + 0.1, low + 0.11, 0.04],
        });
      }

      if (top - high > 0.7) {
        m.box([wide - 0.16, top - high - 0.42, 0.03], HOUSE.stone, {
          at: [at, (top + high) / 2 - 0.12, 0.02],
          bevel: 0.012,
        });
      }
    }

    m.box([0.09, high - low, 0.12], HOUSE.frame, {
      at: [long, (low + high) / 2, 0.03],
    });
  });
};

const mainFloor = (kit: HouseKit, { garden, main: { d, w } }: Site) => {
  const { m } = kit;

  m.box([w, -0.02 - DEEP, d], HOUSE.stone, {
    at: [w / 2, (DEEP - 0.02) / 2, d / 2],
    top: HOUSE.floor,
  });
  m.box([garden.w, 0.12, 0.12], HOUSE.marigold, {
    at: [garden.w / 2, -0.07, d],
    glow: 0.55,
  });
};

const mainWindows = (kit: HouseKit, { garden, main: { d, w } }: Site) => {
  facade(kit, [0, 0], "left", { long: d, seed: 3, top: 0 });
  facade(kit, [garden.w, d], "front", {
    long: w - garden.w,
    seed: 31,
    top: 0,
  });
  facade(kit, [w, d], "right", { long: d, seed: 17, top: 0 });
};

const gardenFloor = (kit: HouseKit, { d, w, z }: Site["garden"]) => {
  kit.m.box([w, GARDEN.y - 0.02 - DEEP, d + 0.5], HOUSE.stone, {
    at: [w / 2, (DEEP + GARDEN.y - 0.02) / 2, z + d / 2 - 0.25],
    top: HOUSE.stoneDark,
  });
};

const gardenWindows = (kit: HouseKit, { d, w, z }: Site["garden"]) => {
  facade(kit, [0, z], "left", { long: d, seed: 11, top: GARDEN.y });
  facade(kit, [0, z + d], "front", { long: w, seed: 5, top: GARDEN.y });
  facade(kit, [w, z + d], "right", { long: d, seed: 23, top: GARDEN.y });
};

const steps = ({ blot, m }: HouseKit) => {
  const { wide } = STEPS;

  for (let step = 0; step < 3; step += 1) {
    m.box([wide, 0.16, 0.34], HOUSE.oak, {
      at: [0, -0.08 - (step + 1) * 0.15, 0.12 + step * 0.3],
      bevel: 0.02,
      top: HOUSE.oakPale,
    });
    m.box([wide, 0.03, 0.03], HOUSE.marigold, {
      at: [0, -0.012 - (step + 1) * 0.15, 0.28 + step * 0.3],
      glow: 0.6,
    });
  }

  blot([0, GARDEN.off + 0.5], [1.9, 0.6], 0.5, GARDEN.y);

  for (const side of [-1, 1]) {
    const x = side * (wide / 2 + 0.06);

    m.bar([x, 0, -0.1], [x, 0.7, -0.1], 0.03, HOUSE.brass);
    m.bar([x, 0.7, -0.1], [x, 0.12, 0.85], 0.03, HOUSE.brass);
    m.bar([x, 0.12, 0.85], [x, GARDEN.y, 0.85], 0.03, HOUSE.brass);
    m.ball(0.06, HOUSE.brass, { at: [x, 0.72, -0.1], rings: 4, sides: 7 });
  }
};

const edge = ({ m }: HouseKit, { d, w }: Site["main"]) => {
  const count = Math.round((w - 0.3) / 0.47);

  m.box([w - 0.3, 0.02, 0.16], HOUSE.marigold, {
    at: [w / 2, 0.012, d - 0.2],
    glow: 0.35,
  });

  for (let index = 0; index < count; index += 1) {
    m.box([0.2, 0.024, 0.165], HOUSE.coal, {
      at: [0.15 + ((index + 0.5) * (w - 0.3)) / count, 0.012, d - 0.2],
      turn: [0, 0.6, 0],
    });
  }
};

const footlight = ({ halo, lamp, m }: HouseKit) => {
  m.cyl(0.1, 0.05, HOUSE.steel, { at: [0, 0.03, 0.34], sides: 9 });
  m.cyl(0.07, 0.02, HOUSE.lit, { at: [0, 0.06, 0.34], shine: 0.9, sides: 9 });
  halo([0, 0.2, 0.3], 1.3, WARM, 0.5);
  lamp([0, 0], 1.25, 0xff_e0_b0, 0.75);
};

const cradle = ({ halo, m, mover }: HouseKit) => {
  const x = 0;
  const z = 0.42;

  for (const side of [-1, 1]) {
    m.bar(
      [x + side * 0.62, GARDEN.y + 0.62, z - 0.62],
      [x + side * 0.62, GARDEN.y + 0.62, z],
      0.035,
      HOUSE.marigold
    );
    m.bar(
      [x + side * 0.62, GARDEN.y + 0.62, z - 0.62],
      [x + side * 0.62, GARDEN.y, z - 0.62],
      0.035,
      HOUSE.marigold
    );
  }

  mover(swings(0.035), [x, GARDEN.y + 0.62, z], () => {
    for (const side of [-1, 1]) {
      m.bar([side * 0.62, 0, 0], [side * 0.62, -1.2, 0], 0.012, HOUSE.steel, {
        sides: 3,
      });
    }

    m.box([1.5, 0.05, 0.42], HOUSE.steel, { at: [0, -1.22, 0], bevel: 0.01 });
    m.box([1.5, 0.05, 0.04], HOUSE.marigold, { at: [0, -0.86, 0.2] });
    m.box([1.5, 0.05, 0.04], HOUSE.marigold, { at: [0, -0.86, -0.2] });

    for (const at of [-0.74, -0.25, 0.25, 0.74]) {
      m.box([0.035, 0.38, 0.035], HOUSE.marigold, { at: [at, -1.04, 0.2] });
    }

    m.cyl(0.11, 0.2, HOUSE.sky, {
      at: [0.44, -1.1, 0.02],
      end: 0.13,
      sides: 9,
      top: HOUSE.white,
    });
    m.ball(0.06, HOUSE.white, {
      at: [0.4, -0.99, 0.04],
      rings: 3,
      sides: 6,
    });
    m.group({ at: [-0.18, -1.2, 0], turn: [0, 0.2, 0] }, () => {
      const skin = 0x6f_ae_6a;

      m.ball(1, skin, {
        at: [0, 0.2, 0],
        rings: 6,
        scale: [0.17, 0.22, 0.14],
        sides: 10,
      });
      m.ball(1, shade(skin, 1.1), {
        at: [0, 0.5, 0.03],
        rings: 6,
        scale: [0.2, 0.16, 0.17],
        sides: 11,
      });

      for (const side of [-1, 1]) {
        m.ball(0.07, HOUSE.white, {
          at: [side * 0.12, 0.6, 0.1],
          rings: 4,
          sides: 7,
        });
        m.ball(0.035, HOUSE.coal, {
          at: [side * 0.13, 0.61, 0.155],
          rings: 3,
          sides: 6,
        });
      }

      m.cyl(0.21, 0.1, HOUSE.marigold, { at: [0, 0.67, 0], end: 0.12 });
      m.bar([0.14, 0.26, 0.04], [0.32, 0.56, -0.14], 0.035, skin);
      m.bar([0.32, 0.4, -0.12], [0.3, 0.92, -0.2], 0.014, HOUSE.oakPale);
      m.box([0.36, 0.05, 0.05], HOUSE.coal, { at: [0.3, 0.93, -0.2] });
    });
  });
  halo([x, GARDEN.y - 0.5, z - 0.2], 2.1, WARM, 0.18);
};

const sizeOf = ({ d, w }: Pick<Site["garden"], "d" | "w">) =>
  `${w.toFixed(1)}:${d.toFixed(1)}`;

/** The head of the tower, on which all the rest stands. */
export const towerPieces = ({ site, stage }: Floor) => {
  const { garden, main } = site;
  const lights = stage.filter(({ z }) => z > main.d - 0.95);

  return [
    {
      build: (kit) => {
        mainFloor(kit, site);
        edge(kit, main);
      },
      d: main.d,
      key: "floor",
      w: main.w,
      x: 0,
      z: 0,
    },
    {
      build: (kit) => {
        mainWindows(kit, site);
      },
      d: main.d,
      key: `windows:${sizeOf(main)}:${garden.w.toFixed(1)}`,
      w: main.w,
      x: 0,
      z: 0,
    },
    {
      build: (kit) => {
        gardenFloor(kit, garden);
      },
      d: garden.d,
      key: "deck",
      w: garden.w,
      x: 0,
      z: garden.z,
    },
    {
      build: (kit) => {
        gardenWindows(kit, garden);
      },
      d: garden.d,
      key: `windows:${sizeOf(garden)}`,
      w: garden.w,
      x: 0,
      z: garden.z,
    },
    {
      build: (kit) => {
        shifted(kit, [STEPS.garden, 0, main.d], steps);
      },
      d: 1,
      key: "steps",
      w: STEPS.wide,
      x: STEPS.garden - STEPS.wide / 2,
      z: main.d,
    },
    {
      build: (kit) => {
        shifted(kit, [6.6, 0, garden.z + garden.d], cradle);
      },
      d: 1,
      key: "cradle",
      w: 2,
      x: 5.6,
      z: garden.z + garden.d,
    },
    ...lights.map(
      ({ x, z }, index) =>
        ({
          build: (kit) => {
            shifted(kit, [x, 0, z], footlight);
          },
          d: 1,
          key: `light:${index}`,
          w: 1,
          x: x - 0.5,
          z: z - 0.5,
        }) satisfies Piece<HouseKit>
    ),
  ] satisfies readonly Piece<HouseKit>[];
};
