import type { PortKit } from "@/world/launch/kit";
import { shifted } from "@/world/launch/kit";
import { PORT } from "@/world/launch/palette";
import { CLOCK, SIGN, signIn } from "@/world/launch/plan";
import { WORDS } from "@/world/launch/words";
import { HALL, RACK } from "@/world/launch/yard";
import { both, shade } from "@/world/town/ink";
import type { Motion, Piece } from "@/world/town/kit";
import { linesOf } from "@/world/town/pen";

const { PI } = Math;
const DOOR = { high: 2.75, w: 3.1 } as const;
const HEADER = { high: 0.46, up: 0.78 } as const;
const HALF = HALL.w / 2;
const NAMED = both(0xff_ff_ff, 0xff_f2_d8);

const blows: Motion = ({ idle }) => ({
  turn: [
    0,
    0.5 + 0.16 * Math.sin(idle * 0.9) + 0.06 * Math.sin(idle * 2.3),
    0.06 * Math.sin(idle * 1.7),
  ],
});

const shell = ({ m }: PortKit) => {
  const { d, high, w } = HALL;

  m.box([w, high, d], PORT.wall, {
    at: [0, high / 2, d / 2],
    bevel: 0.05,
    top: PORT.steelDark,
  });
  m.box([w + 0.24, 0.24, d + 0.24], PORT.navy, {
    at: [0, high + 0.06, d / 2],
    bevel: 0.05,
    top: shade(PORT.navy, 1.12),
  });
  m.box([w + 0.12, 0.34, d + 0.12], PORT.navy, { at: [0, 0.17, d / 2] });

  for (const side of [-1, 1]) {
    m.box([0.3, high - 0.1, 0.3], PORT.steel, {
      at: [side * (w / 2 - 0.08), high / 2, d - 0.08],
      bevel: 0.03,
    });
  }

  for (let rib = 0; rib < 5; rib += 1) {
    m.box([0.1, high - 0.6, 0.12], PORT.wallDark, {
      at: [-w / 2 - 0.03, high / 2, 0.35 + rib * 0.52],
    });
  }

  m.box([0.04, 1.5, 2.1], PORT.navy, { at: [-w / 2 - 0.09, 4.9, d / 2] });
  m.box([0.05, 1.3, 1.9], PORT.lit, {
    at: [-w / 2 - 0.1, 4.9, d / 2],
    glow: 0.75,
  });

  for (const at of [-0.48, 0, 0.48]) {
    m.box([0.08, 1.5, 0.07], PORT.navy, {
      at: [-w / 2 - 0.12, 4.9, d / 2 + at],
    });
  }
};

const door = ({ lamp, m }: PortKit) => {
  const { d } = HALL;

  m.box([DOOR.w + 0.36, DOOR.high + 0.2, 0.16], PORT.navy, {
    at: [0, DOOR.high / 2 + 0.1, d + 0.02],
    bevel: 0.03,
  });
  m.box([DOOR.w, DOOR.high, 0.1], PORT.screen, {
    at: [0, DOOR.high / 2, d + 0.07],
  });
  m.box([DOOR.w - 0.2, 0.12, 0.06], PORT.lit, {
    at: [0, DOOR.high - 0.82, d + 0.13],
    shine: 0.8,
  });

  for (let slat = 0; slat < 4; slat += 1) {
    m.box([DOOR.w, 0.16, 0.09], shade(PORT.steel, slat % 2 === 0 ? 1 : 0.88), {
      at: [0, DOOR.high - 0.09 - slat * 0.165, d + 0.13],
    });
  }

  for (const [x, y, wide] of [
    [-0.9, 0.36, 0.9],
    [0.2, 0.36, 0.9],
    [-0.4, 1, 0.8],
  ] as const) {
    m.box([wide, 0.6, 0.06], PORT.orangeDark, { at: [x, y, d + 0.12] });
  }

  lamp([0, d + 1], 3, PORT.lit, 0.6);
};

const roof = ({ halo, m, mover }: PortKit) => {
  const top = HALL.high + 0.18;

  m.box([1.3, 0.5, 1], PORT.steel, { at: [0.9, top + 0.25, 1.1], bevel: 0.04 });
  m.cyl(0.32, 0.12, PORT.steelDark, { at: [0.9, top + 0.55, 1.1], sides: 12 });
  m.cyl(0.05, 1.5, PORT.bone, { at: [-1.75, top + 0.75, 0.5], sides: 6 });
  m.ball(0.1, PORT.amber, {
    at: [-1.75, top + 1.55, 0.5],
    rings: 4,
    shine: 0.9,
    sides: 8,
  });
  halo([-1.75, top + 1.55, 0.5], 1.3, PORT.amber, 0.7);
  mover(blows, [-1.75, top + 1.3, 0.5], () => {
    m.group({ turn: [0, 0, -PI / 2 - 0.16] }, () => {
      for (let band = 0; band < 4; band += 1) {
        const [from, to] = [0.24 - band * 0.034, 0.206 - band * 0.034];

        m.lathe(
          [
            [from, 0.1 + band * 0.3],
            [to, 0.4 + band * 0.3],
          ],
          9,
          band % 2 === 0 ? PORT.orange : PORT.bone,
          { isFlat: true, isOpen: true }
        );
      }

      m.cyl(0.1, 0.02, PORT.orangeDark, { at: [0, 1.29, 0], sides: 9 });
    });
  });
};

const cut = (sign: string) => {
  const words = sign.trim().split(/\s+/u);
  const middle = Math.ceil(words.length / 2);

  return words.length === 1
    ? linesOf(sign.trim())
    : [words.slice(0, middle).join(" "), words.slice(middle).join(" ")];
};

const front = ({ lamp, m, written }: PortKit, sign: string) => {
  const z = HALL.d + 0.1;
  const lines = cut(sign);
  const high = lines.length === 1 ? 1.5 : 1.28;

  for (const [index, words] of lines.entries()) {
    written(words, {
      high,
      at: [0, SIGN.y + ((lines.length - 1) / 2 - index) * 0.98, z + 0.12],
      deep: 0.1,
      glow: 0.9,
      ink: index === 0 ? NAMED : PORT.orange,
      isOneLine: true,
      most: SIGN.wide,
    });
  }

  m.box([CLOCK.wide + 0.26, CLOCK.high + 0.26, 0.14], PORT.navy, {
    at: [0, CLOCK.y, z],
    bevel: 0.04,
  });
  m.box([CLOCK.wide, CLOCK.high, 0.1], PORT.screen, {
    at: [0, CLOCK.y, z + 0.05],
  });

  lamp([0, HALL.d + 0.6], 3.4, 0xdc_ec_ff, 0.5);
};

/** The tall hall that work comes out of, with the name of the place and the clock on it. */
export const hallPiece = (sign: string) =>
  ({
    build: (kit) => {
      shifted(kit, [HALL.x + HALF, 0, HALL.z], (own) => {
        own.blot([0.2, HALL.d / 2 + 0.3], [HALL.w + 1.6, HALL.d + 1.4], 0.4);
        shell(own);
        door(own);
        roof(own);
        front(own, sign);
      });
    },
    d: HALL.d,
    key: "hall",
    w: HALL.w,
    x: HALL.x,
    z: HALL.z,
  }) satisfies Piece<PortKit>;

/** The rack before the hall, with a case on it for all that waits on the Board. */
export const rackPiece = () =>
  ({
    build: ({ blot, m, written }) => {
      const { d, tier, tiers, w, x, z } = RACK;

      blot([x, z], [w + 0.7, d + 0.8], 0.45);

      for (let shelf = 0; shelf < tiers; shelf += 1) {
        m.box([w, 0.08, d], PORT.steel, {
          at: [x, 0.16 + shelf * tier, z],
          front: PORT.amber,
        });
      }

      for (const across of [-1, 1]) {
        for (const deep of [-1, 1]) {
          const high = tier * tiers + (deep < 0 ? HEADER.up : 0.18);

          m.box([0.1, high, 0.1], PORT.navy, {
            at: [
              x + across * (w / 2 - 0.02),
              high / 2,
              z + deep * (d / 2 - 0.03),
            ],
          });
        }
      }

      const [y, back] = [tier * tiers + HEADER.up - 0.2, z - d / 2 + 0.03];

      m.box([w + 0.1, HEADER.high, 0.1], PORT.navy, {
        at: [x, y, back],
        bevel: 0.03,
      });
      written(WORDS.board, {
        at: [x, y, back + 0.06],
        high: 0.52,
        ink: PORT.white,
        isOneLine: true,
        most: w - 0.5,
        shine: 0.5,
      });
    },
    d: RACK.d,
    key: "board",
    w: RACK.w,
    x: RACK.x - RACK.w / 2,
    z: RACK.z - RACK.d / 2,
  }) satisfies Piece<PortKit>;

/** Where the clock hangs, for what changes on it. */
export const clockIn = () => {
  const [x, , z] = signIn();

  return [x, CLOCK.y, z + 0.13] as const;
};
