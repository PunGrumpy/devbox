import type { Vec3 } from "@/world/engine/types";
import { BELT, beltAt, CHUTE } from "@/world/factory/floor";
import type { WorksKit } from "@/world/factory/kit";
import { WORKS } from "@/world/factory/palette";
import { chuteMiddle } from "@/world/factory/plan";
import { WORDS } from "@/world/factory/words";
import type { Piece } from "@/world/town/kit";

const { PI } = Math;
const [X, Z] = chuteMiddle;
const STEPS = 20;
const ROUNDS = (CHUTE.high - BELT.high - 0.75) / CHUTE.round;
const INNER = CHUTE.mid - 0.42;
const OUTER = CHUTE.mid + 0.44;
const LIP = 0.24;
const THICK = 0.09;

const at = (turn: number, radius: number, up: number) =>
  [
    X - Math.sin(turn) * radius,
    BELT.high - 0.03 + (turn / (PI * 2)) * CHUTE.round + up,
    Z + Math.cos(turn) * radius,
  ] satisfies Vec3;

const spiral = ({ m }: WorksKit) => {
  const count = Math.round(ROUNDS * STEPS);

  for (let step = 0; step < count; step += 1) {
    const [low, high] = [
      (step / STEPS) * PI * 2,
      ((step + 1) / STEPS) * PI * 2,
    ];

    const strip = (
      from: readonly [number, number],
      to: readonly [number, number],
      ink: number
    ) => {
      m.face(
        [
          at(low, from[0], from[1]),
          at(low, to[0], to[1]),
          at(high, to[0], to[1]),
          at(high, from[0], from[1]),
        ],
        ink
      );
    };

    strip([OUTER, 0], [INNER, 0.05], WORKS.steel);
    strip([OUTER, LIP], [OUTER, 0], WORKS.green);
    strip([OUTER + 0.07, LIP], [OUTER, LIP], WORKS.yellow);
    strip([OUTER + 0.07, LIP - 0.1], [OUTER + 0.07, LIP], WORKS.yellow);
    strip([OUTER + 0.05, -THICK], [OUTER + 0.05, LIP - 0.08], WORKS.green);
  }
};

const hopper = ({ m }: WorksKit) => {
  const { high } = CHUTE;

  m.cyl(0.34, BELT.high + 0.1, WORKS.greenDeep, {
    at: [X, (BELT.high + 0.1) / 2, Z],
    end: 0.26,
    sides: 12,
  });
  m.cyl(0.2, high - 0.7, WORKS.cream, { at: [X, high / 2, Z], sides: 10 });
  m.lathe(
    [
      [0.3, high - 1.15],
      [1.02, high - 0.42],
      [1.02, high - 0.12],
      [1.1, high - 0.12],
      [1.1, high],
      [0.94, high],
      [0.9, high - 0.3],
      [0.2, high - 0.7],
    ],
    20,
    WORKS.green,
    {
      at: [X, 0, Z],
      isFlat: true,
      isOpen: true,
      paint: (up) => {
        if (up > 0.36 && up < 0.72) {
          return WORKS.yellow;
        }

        return up > 0.72 ? WORKS.greenDeep : WORKS.green;
      },
    }
  );
};

const foot = ({ blot, m, written }: WorksKit) => {
  const wide = CHUTE.tray + 0.5;

  blot([X, Z], [3.6, 3.2], 0.5);
  blot([X + 0.7, beltAt(0)], [2.6, 1.5], 0.3);

  for (const turn of [0.9, 2.5, 4.1, 5.5]) {
    const out = OUTER - 0.1;

    m.bar(
      [X - Math.sin(turn) * out, 0, Z + Math.cos(turn) * out],
      at(turn, out, -THICK),
      0.06,
      WORKS.greenDark,
      { sides: 6 }
    );
  }

  m.box([wide, 0.02, 0.98], WORKS.steel, {
    at: [X + wide / 2 - 0.1, BELT.high - 0.03, beltAt(0)],
  });
  m.box([1.76, 0.46, 0.08], WORKS.yellow, {
    at: [X + 0.86, BELT.high - 0.34, beltAt(0) + 0.66],
    bevel: 0.02,
  });
  m.box([1.66, 0.36, 0.02], WORKS.greenDeep, {
    at: [X + 0.86, BELT.high - 0.34, beltAt(0) + 0.7],
  });
  written(WORDS.board, {
    at: [X + 0.86, BELT.high - 0.34, beltAt(0) + 0.72],
    glow: 0.7,
    high: 0.36,
    ink: WORKS.cream,
    isOneLine: true,
    most: 1.5,
  });
};

/** The spiral chute that new work comes down from above. */
export const chutePiece = () =>
  ({
    build: (kit) => {
      spiral(kit);
      hopper(kit);
      foot(kit);
    },
    d: OUTER * 2,
    key: "board",
    w: OUTER * 2,
    x: X - OUTER,
    z: Z - OUTER,
  }) satisfies Piece<WorksKit>;
