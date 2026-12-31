import type { Vec2, Vec3 } from "@/world/engine/types";
import { DEEP, SIDE, WALL } from "@/world/kitchen/floor";
import type { House, Site } from "@/world/kitchen/floor";
import { shifted } from "@/world/kitchen/kit";
import type { HouseKit } from "@/world/kitchen/kit";
import { HOUSE } from "@/world/kitchen/palette";
import { BOWL, SIGN, signIn } from "@/world/kitchen/plan";
import { both, shade } from "@/world/town/ink";
import type { Piece } from "@/world/town/kit";

const { PI } = Math;
const DADO = 1.35;
const PANEL = 2.2;
const CURB = 1.1;
const LIT = both(0xc4_dc_e4, 0xff_d0_80);
const MENU = 3.95;
const WINDOW = { high: 1.5, step: 2.5, wide: 1.05, y: 3.42 };

const slab = ({ m }: HouseKit, { main: { d, w } }: Site) => {
  m.box([w + WALL.d, -DEEP, d], HOUSE.curb, {
    at: [(w - WALL.d) / 2, DEEP / 2 - 0.012, d / 2],
    front: shade(HOUSE.curb, 0.86),
  });
  m.box([w + WALL.d, 0.1, d], HOUSE.teakDark, {
    at: [(w - WALL.d) / 2, -0.3, d / 2 - 0.004],
  });
};

const curb = ({ m }: HouseKit, isYellow: boolean) => {
  m.box([CURB, 0.3, 0.2], isYellow ? HOUSE.amber : HOUSE.bone, {
    at: [0, -0.13, 0.02],
    bevel: 0.03,
  });
};

const wall = ({ m }: HouseKit, w: number) => {
  m.box([w + WALL.d, WALL.high, WALL.d], HOUSE.wall, {
    at: [(w - WALL.d) / 2, WALL.high / 2, WALL.d / 2],
  });
  m.box([w, 0.12, 0.1], HOUSE.blueDark, {
    at: [w / 2, DADO + 0.04, WALL.d + 0.03],
  });
  m.box([w, 0.16, 0.12], HOUSE.teakDark, {
    at: [w / 2, 2.62, WALL.d + 0.04],
  });
  m.box([w + WALL.d + 0.2, 0.18, WALL.d + 0.3], HOUSE.cream, {
    at: [(w - WALL.d) / 2, WALL.high + 0.05, WALL.d / 2],
    bevel: 0.03,
    top: HOUSE.bone,
  });
  m.box([w + WALL.d + 0.06, 0.2, WALL.d + 0.1], HOUSE.wall, {
    at: [(w - WALL.d) / 2, WALL.high + 0.22, WALL.d / 2],
    top: HOUSE.bluePale,
  });
};

const lining = ({ picture }: HouseKit, long: number, tall: number) => {
  for (const part of [0.25, 0.75]) {
    picture("flowers", [long / 2, tall], {
      at: [0.012, tall / 2, long * part],
      turn: [0, PI / 2, 0],
    });
  }
};

const side = (kit: HouseKit) => {
  const { m } = kit;
  const { high, side: deep } = WALL;
  const x = -WALL.d / 2;

  m.box([WALL.d, high, deep], HOUSE.wall, {
    at: [x, high / 2, deep / 2],
    front: HOUSE.blueDeep,
    top: HOUSE.blueDeep,
  });
  m.box([WALL.d + 0.2, 0.18, deep + 0.1], HOUSE.cream, {
    at: [x, high + 0.05, deep / 2 + 0.05],
    bevel: 0.03,
    top: HOUSE.bone,
  });
  m.box([0.1, 0.12, deep - WALL.d], HOUSE.blueDark, {
    at: [0.03, DADO + 0.04, (deep + WALL.d) / 2],
  });
  shifted(kit, [0, 0, WALL.d], (own) => {
    lining(own, deep - WALL.d, DADO);
  });
};

const low = (kit: HouseKit, long: number) => {
  kit.m.box([WALL.d, WALL.low, long], HOUSE.wall, {
    at: [-WALL.d / 2, WALL.low / 2, long / 2],
    front: HOUSE.blueDeep,
    top: HOUSE.blueDeep,
  });
  lining(kit, long, WALL.low - 0.14);
};

const window = ({ halo, lamp, m }: HouseKit) => {
  const { high, wide } = WINDOW;

  m.box([wide + 0.2, high + 0.2, 0.08], HOUSE.teakDark, { at: [0, 0, 0.03] });
  m.box([wide, high, 0.04], LIT, { at: [0, 0, 0.07], glow: 0.75 });
  m.box([0.07, high, 0.06], HOUSE.teakDark, { at: [0, 0, 0.09] });
  m.box([wide, 0.07, 0.06], HOUSE.teakDark, { at: [0, high * 0.16, 0.09] });

  for (const way of [-1, 1]) {
    m.group(
      { at: [way * (wide / 2 + 0.06), 0, 0.08], turn: [0, way * 0.42, 0] },
      () => {
        const middle = (way * wide) / 4;

        m.box([wide / 2, high + 0.08, 0.07], HOUSE.blueDark, {
          at: [middle, 0, 0.04],
        });

        for (let slat = 0; slat < 8; slat += 1) {
          m.box([wide / 2 - 0.14, 0.11, 0.03], HOUSE.blue, {
            at: [middle, (slat - 3.5) * 0.175, 0.085],
            turn: [0.45, 0, 0],
          });
        }
      }
    );
  }

  m.box([wide + 0.4, 0.09, 0.24], HOUSE.teak, {
    at: [0, -high / 2 - 0.12, 0.1],
  });
  halo([0, 0, 0.3], 1.9, 0xff_c8_70, 0.3);
  lamp([0, 0.6], 1.5, 0xff_c8_70, 0.25);
};

const arched = (wide: number, high: number) => {
  const half = wide / 2;
  const shoulder = 0.7;

  const right: Vec2[] = [
    [half, 0],
    [half, 0.34],
    [half - 0.22, 0.34],
    ...Array.from({ length: 5 }, (_, step) => {
      const turn = (step / 4) * (PI / 2);

      return [
        half - 0.22 - shoulder * Math.sin(turn),
        0.34 + (high - 0.62) * (1 - Math.cos(turn)),
      ] satisfies Vec2;
    }),
    [half - 1.05, high],
  ];

  return [...right, ...right.toReversed().map(([x, y]) => [-x, y] as const)];
};

const gable = ({ m }: HouseKit, wide: number) => {
  const outline = arched(wide, 1.1);
  const foot = WALL.high + 0.14;

  const at = (inset: number, z: number) =>
    outline.map(([x, y]) => [x * inset, foot + y * inset, z] satisfies Vec3);

  const [front, back] = [at(1, WALL.d), at(1, 0)];

  m.face(front, HOUSE.cream);
  m.face(at(0.88, WALL.d + 0.012), HOUSE.wall);

  for (const [index, from] of front.entries()) {
    const next = (index + 1) % front.length;
    const [to, behind, over] = [front[next], back[next], back[index]];

    if (next > 0 && to !== undefined && behind && over) {
      m.face([from, over, behind, to], HOUSE.bone);
    }
  }

  m.group({ at: [0, foot + 0.24, WALL.d + 0.02] }, () => {
    for (let ray = 0; ray < 7; ray += 1) {
      const turn = ((ray + 0.5) / 7) * PI;

      m.box([0.09, 0.32, 0.03], HOUSE.cream, {
        at: [Math.cos(turn) * 0.42, Math.sin(turn) * 0.42, 0],
        turn: [0, 0, turn - PI / 2],
      });
    }

    m.cyl(0.17, 0.05, HOUSE.brass, { sides: 14, turn: [PI / 2, 0, 0] });
    m.box([1.3, 0.07, 0.04], HOUSE.cream, { at: [0, -0.06, 0] });
  });
};

const sign = ({ halo, m, written }: HouseKit, name: string) => {
  const { high, wide } = SIGN;

  m.box([wide, high, 0.12], HOUSE.teakDark, { at: [0, 0, 0.1], bevel: 0.03 });
  m.box([wide - 0.14, high - 0.14, 0.06], HOUSE.brass, {
    at: [0, 0, 0.15],
  });
  m.box([wide - 0.24, high - 0.24, 0.02], HOUSE.teak, {
    at: [0, 0, 0.175],
    glow: 0.3,
  });
  written(name, {
    at: [0, 0.01, 0.26],
    deep: 0.056,
    glow: 0.95,
    high: 1.06,
    ink: both(0xff_f4_d8, 0xff_ea_bc),
    isOneLine: true,
    most: wide - 0.6,
  });
  halo([0, 0, 0.6], 4.6, 0xff_d0_80, 0.22);
};

const bowl = (kit: HouseKit) => {
  const { m, picture, steam } = kit;
  const { r } = BOWL;

  for (const x of [-0.8, 0.8]) {
    m.box([0.14, 0.7, 0.5], HOUSE.steelDark, { at: [x, 0.35, 0] });
  }

  m.group({ at: [0, 0.42, 0], turn: [0.12, 0.2, 0] }, () => {
    m.cyl(r * 0.46, 0.24, HOUSE.glaze, {
      at: [0, 0.12, 0],
      end: r * 0.42,
      sides: 24,
    });
    m.lathe(
      [
        [r * 0.42, 0.2],
        [r * 0.72, 0.44],
        [r * 0.9, 0.86],
        [r * 0.97, 1.3],
        [r * 1.02, 1.42],
        [r, 1.5],
        [r * 0.92, 1.46],
        [r * 0.88, 1.24],
      ],
      26,
      HOUSE.glaze,
      {
        isOpen: true,
        paint: (up) => (up > 0.5 && up < 0.8 ? HOUSE.blueDark : HOUSE.glaze),
      }
    );
    m.cyl(r * 0.89, 0.05, both(0xc8_88_40, 0xb0_74_34), {
      at: [0, 1.26, 0],
      sides: 24,
    });

    for (const [x, z, size] of [
      [-0.5, 0.2, 0.62],
      [0.2, -0.3, 0.7],
      [0.4, 0.4, 0.55],
    ] as const) {
      m.lathe(
        [
          [size, 0],
          [size * 0.8, 0.16],
          [size * 0.4, 0.22],
          [0.05, 0.12],
        ],
        14,
        HOUSE.amber,
        {
          at: [x, 1.24, z],
          isFlat: true,
          paint: (_, round) =>
            Math.floor(round * 14) % 2 === 0 ? 0xf8_d8_80 : 0xf0_c4_60,
        }
      );
    }

    m.ball(1, 0xf8_f4_e8, {
      at: [0.75, 1.32, 0.72],
      rings: 5,
      scale: [0.34, 0.16, 0.26],
      sides: 10,
    });
    m.ball(0.14, HOUSE.amber, { at: [0.75, 1.42, 0.76], rings: 4, sides: 9 });

    for (const [z, turn] of [
      [-0.62, 0.1],
      [-0.4, -0.04],
    ] as const) {
      m.group({ at: [-0.5, 1.42, z], turn: [0, turn, -1.42] }, () => {
        m.cyl(0.055, 2.5, HOUSE.teak, { at: [0, 1, 0], end: 0.08, sides: 7 });
        m.cyl(0.088, 0.34, HOUSE.blueDark, { at: [0, 2.2, 0], sides: 7 });
      });
    }

    for (const turn of [-0.55, 0.75]) {
      const out = r * 0.93;

      picture("rooster", [0.9, 0.76], {
        at: [Math.sin(turn) * out, 0.92, Math.cos(turn) * out],
        clear: 0,
        glow: 0.3,
        turn: [0.38, turn, 0],
      });
    }
  });
  steam([-0.5, 1.7, 0], { count: 2, high: 1.3, size: 0.24 });
};

const panel = ({ picture }: HouseKit, wide: number) => {
  picture("flowers", [wide, DADO], { at: [0, DADO / 2, WALL.d + 0.012] });
};

const windowsIn = (site: Site) => {
  const [x] = signIn(site);
  const { step } = WINDOW;
  const { w } = site.main;
  const off = SIGN.wide / 2 + step / 2 + 0.05;
  const left = Math.floor((x - off - MENU) / step) + 1;
  const right = Math.floor((w - BOWL.x - 2.1 - x - off) / step) + 1;

  return [
    ...Array.from({ length: Math.max(0, left) }, (_, at) => ({
      key: `l${at}`,
      x: x - off - at * step,
    })),
    ...Array.from({ length: Math.max(0, right) }, (_, at) => ({
      key: `r${at}`,
      x: x + off + at * step,
    })),
  ];
};

/** The shell of the house: its floor, the two walls that are left, and what is over them. */
export const roomPieces = ({ site }: House, name: string) => {
  const { d, w } = site.main;
  const [signX, signY, signZ] = signIn(site);
  const panels = Math.max(2, Math.round((w - SIDE.table) / PANEL));
  const wide = (w - 0.02) / panels;
  const bowlX = w - BOWL.x;
  const dayX = w - SIDE.table + 0.2;
  const long = d - WALL.side - 1.7;

  return [
    {
      d,
      w,
      build: (kit) => {
        slab(kit, site);
      },
      key: "slab",
      x: 0,
      z: 0,
    },
    ...Array.from({ length: Math.ceil(w / CURB) }, (_, at) => {
      const x = Math.min((at + 0.5) * CURB, w - CURB / 2);

      return {
        build: (kit) => {
          shifted(kit, [x, 0, d], (own) => {
            curb(own, at % 2 === 0);
          });
        },
        d: 0.2,
        key: `curb:${at}`,
        w: CURB,
        x: x - CURB / 2,
        z: d - 0.1,
      } satisfies Piece<HouseKit>;
    }),
    {
      w,
      build: (kit) => {
        wall(kit, w);
      },
      d: WALL.d,
      key: "wall",
      x: 0,
      z: 0,
    },
    ...Array.from({ length: panels }, (_, at) => {
      const x = (at + 0.5) * wide;

      return {
        build: (kit) => {
          shifted(kit, [x, 0, 0], (own) => {
            panel(own, wide);
          });
        },
        d: WALL.d,
        key: `panel:${at}`,
        w: wide,
        x: x - wide / 2,
        z: 0,
      } satisfies Piece<HouseKit>;
    }),
    {
      build: side,
      d: WALL.side,
      key: "side",
      w: WALL.d,
      x: -WALL.d,
      z: 0,
    },
    {
      build: (kit) => {
        shifted(kit, [0, 0, WALL.side], (own) => {
          low(own, long);
        });
      },
      d: long,
      key: "low",
      w: WALL.d,
      x: -WALL.d,
      z: WALL.side,
    },
    ...windowsIn(site).map(
      ({ key, x }) =>
        ({
          build: (kit) => {
            shifted(kit, [x, WINDOW.y, WALL.d], window);
          },
          d: WALL.d,
          key: `window:${key}`,
          w: WINDOW.wide,
          x: x - WINDOW.wide / 2,
          z: 0,
        }) satisfies Piece<HouseKit>
    ),
    {
      build: (kit) => {
        shifted(kit, [signX, signY, signZ], (own) => {
          sign(own, name);
        });
        shifted(kit, [signX, 0, 0], (own) => {
          gable(own, SIGN.wide + 0.6);
        });
      },
      d: WALL.d,
      key: "sign",
      w: SIGN.wide,
      x: signX - SIGN.wide / 2,
      z: 0,
    },
    {
      build: (kit) => {
        shifted(kit, [dayX, 2, WALL.d], ({ picture }) => {
          picture("calendar", [0.62, 0.9], { at: [0, 0, 0.03], glow: 0.4 });
        });
      },
      d: 0.1,
      key: "calendar",
      w: 0.6,
      x: dayX - 0.3,
      z: WALL.d,
    },
    {
      build: (kit) => {
        shifted(kit, [bowlX, WALL.high + 0.42, 0.1], bowl);
      },
      d: 1,
      key: "bowl",
      w: BOWL.r * 2,
      x: bowlX - BOWL.r,
      z: 0,
    },
  ] satisfies readonly Piece<HouseKit>[];
};
