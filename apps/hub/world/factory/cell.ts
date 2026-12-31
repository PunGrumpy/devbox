import { BELT, CELL, FRONT } from "@/world/factory/floor";
import type { Cell } from "@/world/factory/floor";
import { shifted } from "@/world/factory/kit";
import type { WorksKit } from "@/world/factory/kit";
import { WORKS } from "@/world/factory/palette";
import { NAME } from "@/world/factory/plan";
import { TOOLS } from "@/world/factory/tools";
import { WORDS } from "@/world/factory/words";
import { both, mix, shade } from "@/world/town/ink";
import type { Piece } from "@/world/town/kit";
import { layRug, RUG } from "@/world/town/rug";

const EDGE = BELT.z - BELT.w / 2;
const RUG_UNDER = { d: EDGE - 0.02, w: CELL.own, x: 0, z: EDGE / 2 };
const SHEET = both(0xd8_d4_c4, 0x98_9a_90);
const WARM = 0xff_dc_a4;

/** Where the lamp of a cell is, beside its name. */
export const LAMP = { x: 1.52, y: 2.39, z: 0.6 } as const;

const plate = (
  { m, written }: WorksKit,
  name: string,
  {
    at: [x, y, z],
    ink,
    isLit,
  }: { at: readonly [number, number, number]; ink: number; isLit: boolean }
) => {
  m.box([2.66, 0.66, 0.14], WORKS.cream, { at: [x, y, z], bevel: 0.03 });
  m.box([2.52, 0.53, 0.16], isLit ? ink : WORKS.steelDark, {
    at: [x, y, z + 0.01],
    glow: isLit ? 0.5 : 0,
  });
  written(name, {
    at: [x, y, z + 0.096],
    glow: isLit ? 1 : 0.2,
    high: 0.6,
    ink: isLit ? WORKS.white : WORKS.cream,
    most: 2.34,
  });
};

const square = ({ m }: WorksKit, x: number, z: number) => {
  for (const [right, front] of [
    [-1, -1],
    [1, -1],
    [1, 1],
    [-1, 1],
  ] as const) {
    m.box([0.34, 0.012, 0.1], WORKS.yellow, {
      at: [x + right * 0.56, 0.004, z + front * 0.68],
    });
    m.box([0.1, 0.012, 0.34], WORKS.yellow, {
      at: [x + right * 0.68, 0.005, z + front * 0.56],
    });
  }
};

const beacon = ({ m }: WorksKit) => {
  const { x, y, z } = LAMP;

  m.box([0.5, 0.12, 0.14], WORKS.cream, {
    at: [x - 0.16, y - 0.3, z],
    bevel: 0.02,
  });
  m.cyl(0.17, 0.16, WORKS.greenDark, {
    at: [x, y - 0.17, z],
    end: 0.14,
    sides: 10,
  });
  m.ball(0.16, both(0xd8_c8_a4, 0x7c_74_5c), {
    at: [x, y, z],
    rings: 5,
    sides: 10,
  });
};

const covered = ({ blot, m }: WorksKit) => {
  blot([0, 0.9], [3.6, 2.2], 0.4);
  m.lathe(
    [
      [1.62, 0.02],
      [1.5, 0.5],
      [1.36, 1.05],
      [0.72, 1.36],
      [0, 1.4],
    ],
    14,
    SHEET,
    {
      at: [0, 0, 0.95],
      isFlat: true,
      paint: (_, round) =>
        shade(SHEET, Math.floor(round * 14) % 2 === 0 ? 1 : 0.9),
      scale: [1, 1, 0.55],
    }
  );
  m.hang([-1.3, 1.02, 1.42], [1.3, 1.02, 1.42], {
    ink: WORKS.steelDark,
    radius: 0.05,
    sag: 0.14,
    steps: 8,
  });
  m.box([0.42, 0.36, 0.14], WORKS.brass, { at: [0, 0.68, 1.86], bevel: 0.04 });
  m.lathe(
    [
      [0.09, -0.02],
      [0.12, 0],
      [0.09, 0.02],
    ],
    10,
    WORKS.steel,
    {
      at: [0, 0.88, 1.86],
      isOpen: true,
      size: 1.5,
      turn: [Math.PI / 2, 0, 0],
    }
  );
};

const crated = ({ blot, m }: WorksKit) => {
  const [w, high, d] = [2.3, 1.5, 1.1];

  blot([0, 0.7], [3.4, 2], 0.42);
  m.box([w, high, d], WORKS.pine, { at: [0, high / 2 + 0.08, 0.7] });

  for (let board = 0; board < 4; board += 1) {
    m.box([w + 0.04, 0.03, d + 0.04], WORKS.pineDark, {
      at: [0, 0.38 + board * 0.32, 0.7],
    });
  }

  for (const x of [-1, 1]) {
    m.box([0.22, high + 0.06, d + 0.1], WORKS.ochre, {
      at: [x * (w / 2 - 0.14), high / 2 + 0.08, 0.7],
      bevel: 0.02,
    });
  }

  m.box([0.16, 1.9, 0.06], WORKS.ochre, {
    at: [0, high / 2 + 0.08, d + 0.18],
    turn: [0, 0, 0.98],
  });
  m.box([w + 0.16, 0.1, d + 0.16], WORKS.pinePale, {
    at: [0.1, high + 0.2, 0.66],
    bevel: 0.02,
    turn: [0.05, 0.05, -0.05],
  });
  m.group({ at: [1.72, 0.02, 1.1], turn: [0, 0, 0.16] }, () => {
    m.bar([0, 0, 0], [0, 1.2, 0], 0.045, WORKS.steelDark, { sides: 6 });
    m.bar([0, 1.2, 0], [0.2, 1.32, 0], 0.045, WORKS.steelDark, { sides: 6 });
  });
};

const posts = (
  { m }: WorksKit,
  [, y, z]: readonly [number, number, number]
) => {
  for (const side of [-1, 1]) {
    m.box([0.12, y, 0.1], WORKS.greenDark, {
      at: [side * 1.05, y / 2, z - 0.1],
    });
  }
};

/** The cell of one machine, with a tool of its own, or one under a sheet where the machine is off. */
export const cellPiece = (
  { kind, name, x, z }: Cell,
  ink: number,
  tool: number
) =>
  ({
    build: (kit) => {
      shifted(kit, [x, 0, z], (own) => {
        const { blot, lamp } = own;

        if (kind === "open") {
          layRug(own, RUG_UNDER, {
            rim: ink,
            top: mix(WORKS.concrete, ink, 0.42),
            wide: 0.24,
          });
          blot([0, 0.7], [4.6, 2.2], 0.42, RUG);
          (TOOLS[tool % TOOLS.length] ?? TOOLS[0])(own);
          square(own, FRONT[0].x, FRONT[0].z);
          beacon(own);
          posts(own, NAME.open);
          plate(own, name, { ink, at: NAME.open, isLit: true });
          lamp([0, 2.6], 3.4, WARM, 0.5);
        } else if (kind === "off") {
          covered(own);
          posts(own, NAME.off);
          plate(own, name, { at: NAME.off, ink: SHEET, isLit: false });
        } else {
          crated(own);
          posts(own, NAME.free);
          plate(own, WORDS.free, {
            at: NAME.free,
            ink: WORKS.ochreDark,
            isLit: true,
          });
          lamp([0, 2], 2.4, WARM, 0.7);
        }
      });
    },
    d: CELL.d,
    key: `cell:${name}:${kind}`,
    w: CELL.w,
    x: x - CELL.w / 2,
    z,
  }) satisfies Piece<WorksKit>;
