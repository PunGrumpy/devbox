import type { Vec2 } from "@/world/engine/types";
import { SIDE, TILL, WALL } from "@/world/kitchen/floor";
import type { House } from "@/world/kitchen/floor";
import { shifted } from "@/world/kitchen/kit";
import type { HouseKit } from "@/world/kitchen/kit";
import { HOUSE } from "@/world/kitchen/palette";
import { WORDS } from "@/world/kitchen/words";
import { shade } from "@/world/town/ink";
import type { Motion, Piece } from "@/world/town/kit";

const { PI } = Math;
const WIRE = 1.72;

const sways = (at: number) =>
  (({ idle }) => ({
    turn: [0.1 * Math.sin(idle * 1.4 + at * 1.7), 0, 0],
  })) satisfies Motion;

const register = ({ m }: HouseKit, [x, z]: Vec2) => {
  const { high } = TILL;

  m.box([0.62, 0.2, 0.56], HOUSE.blueDeep, { at: [x, high + 0.1, z] });
  m.box([0.66, 0.05, 0.6], HOUSE.brass, { at: [x, high + 0.21, z] });
  m.group({ at: [x, high + 0.24, z - 0.02], turn: [-0.5, 0, 0] }, () => {
    m.box([0.56, 0.1, 0.42], HOUSE.blueDark, { at: [0, 0.12, 0.08] });

    for (let key = 0; key < 9; key += 1) {
      m.cyl(0.05, 0.05, key % 4 === 0 ? HOUSE.amber : HOUSE.bone, {
        at: [
          ((key % 3) - 1) * 0.16,
          0.19,
          (Math.floor(key / 3) - 1) * 0.12 + 0.08,
        ],
        sides: 7,
      });
    }
  });
  m.box([0.5, 0.26, 0.12], HOUSE.blueDeep, { at: [x, high + 0.5, z - 0.2] });
  m.box([0.4, 0.15, 0.02], HOUSE.lit, {
    at: [x, high + 0.51, z - 0.13],
    glow: 0.8,
  });
};

const wire = ({ m, mover }: HouseKit) => {
  const { w } = TILL;
  const back = -0.36;

  for (const side of [-1, 1]) {
    m.box([0.08, WIRE - TILL.high, 0.08], HOUSE.teakDark, {
      at: [side * (w / 2 - 0.08), (WIRE + TILL.high) / 2, back],
    });
  }

  m.bar(
    [-w / 2 + 0.08, WIRE, back],
    [w / 2 - 0.08, WIRE, back],
    0.03,
    HOUSE.steelDark
  );

  for (let index = 0; index < 5; index += 1) {
    const x = (index - 2) * 0.46 + 0.04;

    mover(sways(index), [x, WIRE, back], () => {
      m.box([0.05, 0.12, 0.07], HOUSE.teakPale, { at: [0, -0.02, 0.03] });
      m.box([0.3, 0.42, 0.012], index % 2 === 0 ? HOUSE.bone : 0xf8_e0_98, {
        at: [0, -0.26, 0.03],
        glow: 0.3,
      });

      for (let row = 0; row < 3; row += 1) {
        m.box([0.2 - row * 0.03, 0.025, 0.01], HOUSE.steelDark, {
          at: [-row * 0.015, -0.17 - row * 0.08, 0.038],
        });
      }
    });
  }
};

const counter = ({ blot, m, picture, written }: HouseKit) => {
  const { d, high, w } = TILL;

  blot([0, 0.05], [w + 0.9, d + 0.9], 0.44);
  m.box([w - 0.08, high - 0.08, d - 0.08], HOUSE.teak, {
    at: [0, (high - 0.08) / 2, 0],
    front: shade(HOUSE.teak, 0.92),
  });
  m.box([w, 0.08, d], HOUSE.teakDark, {
    at: [0, high - 0.04, 0],
    bevel: 0.02,
    top: HOUSE.marble,
  });

  for (const x of [-0.88, 0, 0.88]) {
    m.box([0.78, high - 0.32, 0.03], HOUSE.teakPale, {
      at: [x, high / 2 - 0.02, d / 2 - 0.03],
    });
  }

  m.box([1.5, 0.4, 0.04], HOUSE.blueDeep, {
    at: [0, high / 2, d / 2 + 0.01],
    bevel: 0.015,
  });
  written(WORDS.board, {
    at: [0, high / 2, d / 2 + 0.036],
    glow: 0.8,
    high: 0.42,
    ink: HOUSE.lit,
    most: 1.3,
  });
  picture("calendar", [0.56, 0.8], {
    at: [-TILL.x + 0.02, 2.2, -0.62],
    glow: 0.3,
    turn: [0, PI / 2, 0],
  });
};

const clock = ({ m }: HouseKit) => {
  m.group({ turn: [0, PI / 2, 0] }, () => {
    m.cyl(0.42, 0.12, HOUSE.teakDark, {
      at: [0, 0, 0.06],
      sides: 20,
      turn: [PI / 2, 0, 0],
    });
    m.cyl(0.35, 0.02, HOUSE.glaze, {
      at: [0, 0, 0.13],
      glow: 0.4,
      sides: 20,
      turn: [PI / 2, 0, 0],
    });

    for (let hour = 0; hour < 12; hour += 3) {
      const turn = (hour / 12) * PI * 2;

      m.box([0.04, 0.09, 0.01], HOUSE.char, {
        at: [Math.sin(turn) * 0.28, Math.cos(turn) * 0.28, 0.145],
        turn: [0, 0, -turn],
      });
    }

    for (const [turn, long, wide] of [
      [0.04, 0.17, 0.05],
      [0.52, 0.27, 0.035],
    ] as const) {
      m.box([wide, long, 0.012], HOUSE.char, {
        at: [(Math.sin(turn) * long) / 2, (Math.cos(turn) * long) / 2, 0.15],
        turn: [0, 0, -turn],
      });
    }
  });
};

const dishes = ({ halo, m, picture }: HouseKit) => {
  m.box([2.5, 1.62, 0.1], HOUSE.teak, { at: [0, 0, 0.05], bevel: 0.03 });
  picture("dishes", [2.3, 1.44], { at: [0, 0, 0.106], glow: 0.7 });
  halo([0, 0, 0.4], 2.6, 0xff_e0_a0, 0.2);
};

/** The corner with the till, where the work of the Board waits under the wire with the orders. */
export const tillPieces = ({ board }: House) => [
  {
    build: (kit) => {
      shifted(kit, [SIDE.till / 2 + 0.1, 3.5, WALL.d], dishes);
      shifted(kit, [0, 2.4, 2], clock);
    },
    d: 2,
    key: "menu",
    w: SIDE.till,
    x: 0,
    z: 0,
  } satisfies Piece<HouseKit>,
  ...(board === null
    ? []
    : [
        {
          build: (kit) => {
            shifted(kit, [TILL.x, 0, TILL.z], (own) => {
              counter(own);
              register(own, [-0.92, 0.04]);
              wire(own);
              own.pool([0.2, 0.7], 2.2, 0.6);
            });
          },
          d: TILL.d,
          key: "board",
          w: TILL.w,
          x: TILL.x - TILL.w / 2,
          z: TILL.z - TILL.d / 2,
        } satisfies Piece<HouseKit>,
      ]),
];
