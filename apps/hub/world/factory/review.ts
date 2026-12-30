import { BELT, TABLE } from "@/world/factory/floor";
import type { Hall } from "@/world/factory/floor";
import { shifted } from "@/world/factory/kit";
import type { WorksKit } from "@/world/factory/kit";
import { stamps } from "@/world/factory/motions";
import { WORKS } from "@/world/factory/palette";
import { archIn } from "@/world/factory/plan";
import { WORDS } from "@/world/factory/words";
import { both } from "@/world/town/ink";
import type { Piece } from "@/world/town/kit";

const { PI } = Math;
const HIGH = 2.36;
const HALF = 0.86;
const BEAM = both(0xe8_ff_f0, 0xc4_ff_dc);
const LIGHT = 0xc8_ff_e0;

const arch = (kit: WorksKit) => {
  const { blot, halo, lamp, m, mover, picture, written } = kit;

  blot([0, 0], [2.6, 1.3], 0.44);

  for (const side of [-1, 1]) {
    m.box([0.34, HIGH, 0.62], WORKS.green, {
      at: [side * HALF, HIGH / 2, 0],
      bevel: 0.05,
    });
    m.box([0.05, HIGH - BELT.high - 0.5, 0.3], BEAM, {
      at: [side * (HALF - 0.19), (HIGH + BELT.high - 0.3) / 2, 0.02],
      shine: 0.95,
    });
  }

  m.box([HALF * 2 + 0.5, 0.62, 0.78], WORKS.green, {
    at: [0, HIGH + 0.14, 0],
    bevel: 0.08,
    top: WORKS.greenPale,
  });
  m.box([1.76, 0.42, 0.05], WORKS.greenDeep, {
    at: [0, HIGH + 0.14, 0.4],
    bevel: 0.02,
  });
  written(WORDS.review, {
    at: [0, HIGH + 0.14, 0.43],
    glow: 1,
    high: 0.4,
    ink: both(0xff_f4_d0, 0xff_ec_b8),
    isOneLine: true,
    most: 1.6,
  });
  mover(stamps(0.66), [0, HIGH - 0.24, 0.02], () => {
    m.cyl(0.08, 0.5, WORKS.steel, { at: [0, 0.1, 0], sides: 8 });
    m.cyl(0.13, 0.22, WORKS.pine, { at: [0, -0.16, 0], end: 0.2, sides: 12 });
    m.cyl(0.24, 0.1, WORKS.brass, { at: [0, -0.3, 0], sides: 14 });
  });
  m.group({ at: [HALF + 0.14, HIGH + 0.72, 0] }, () => {
    m.cyl(0.24, 0.07, WORKS.cream, { sides: 16, turn: [PI / 2, 0, 0] });
    picture("tick", [0.44, 0.44], { at: [0, 0, 0.045], clear: 0, glow: 0.8 });
  });
  halo([0, 1.4, 0.2], 2.4, LIGHT, 0.4);
  lamp([0, 0.4], 2.4, LIGHT, 0.9);
};

const table = ({ blot, lamp, m }: WorksKit, wide: number, deep: number) => {
  const step = 0.2;

  blot([0, 0], [wide * 1.2, deep * 1.35], 0.42);

  for (const side of [-1, 1]) {
    m.box([0.12, 0.2, deep], WORKS.green, {
      at: [side * (wide / 2 + 0.06), BELT.high - 0.1, 0],
    });
    m.box([0.15, 0.09, deep + 0.04], WORKS.yellow, {
      at: [side * (wide / 2 + 0.06), BELT.high + 0.03, 0],
      bevel: 0.02,
    });

    for (const end of [-1, 1]) {
      m.box([0.14, BELT.high - 0.2, 0.14], WORKS.greenDark, {
        at: [side * (wide / 2), (BELT.high - 0.2) / 2, end * (deep / 2 - 0.16)],
      });
    }
  }

  m.box([wide, 0.02, deep], WORKS.greenDeep, { at: [0, BELT.high - 0.16, 0] });

  for (let z = -deep / 2 + step / 2; z < deep / 2; z += step) {
    m.cyl(0.075, wide, WORKS.steel, {
      at: [0, BELT.high - 0.085, z],
      sides: 6,
      turn: [0, 0, PI / 2],
    });
  }

  lamp([0, 0], 2.6, LIGHT, 0.7);
};

/** The arch of light over the end of the belt, and the table with rollers where a pull request waits after it. */
export const reviewPieces = ({ site }: Hall) => {
  const [x, , z] = archIn(site);
  const { gate } = site;
  const wide = gate.columns * TABLE.step;
  const deep = 1.72;

  return [
    {
      build: (kit) => {
        shifted(kit, [x, 0, z], arch);
      },
      d: 0.7,
      key: "scale",
      w: HALF * 2,
      x: x - HALF,
      z: z - 0.35,
    },
    {
      build: (kit) => {
        shifted(kit, [gate.x, 0, gate.z], (own) => {
          table(own, wide, deep);
        });
      },
      d: deep,
      key: `table:${gate.columns}`,
      w: wide,
      x: gate.x - wide / 2,
      z: gate.z - deep / 2,
    },
  ] satisfies readonly Piece<WorksKit>[];
};
