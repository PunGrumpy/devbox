import type { PortKit } from "@/world/launch/kit";
import { shifted } from "@/world/launch/kit";
import { pointGround } from "@/world/launch/land";
import { PORT } from "@/world/launch/palette";
import { POINT } from "@/world/launch/yard";
import type { Yard } from "@/world/launch/yard";
import type { Motion, Piece } from "@/world/town/kit";

const TILT = 0.84;

const listens: Motion = ({ idle }) => ({
  turn: [0, 0.75 + 0.3 * Math.sin(idle * 0.12), 0],
});

const dish = ({ blot, m, mover }: PortKit) => {
  blot([0, 0], [2.6, 2.4], 0.42);
  m.cyl(0.86, 0.24, PORT.wallDark, { at: [0, 0.12, 0], sides: 14 });
  m.cyl(0.5, 1.2, PORT.wall, { at: [0, 0.8, 0], end: 0.36, sides: 12 });
  m.cyl(0.42, 0.14, PORT.navy, { at: [0, 1.46, 0], sides: 12 });
  mover(listens, [0, 1.52, 0], () => {
    for (const side of [-1, 1]) {
      m.box([0.12, 0.72, 0.34], PORT.navy, { at: [side * 0.42, 0.32, 0] });
    }

    m.group({ at: [0, 0.6, 0], turn: [TILT, 0, 0] }, () => {
      m.lathe(
        [
          [0.12, -0.08],
          [0.8, 0.12],
          [1.3, 0.5],
          [1.34, 0.56],
        ],
        20,
        PORT.steel,
        { isOpen: true }
      );
      m.lathe(
        [
          [1.34, 0.56],
          [1.24, 0.5],
          [0.76, 0.18],
          [0, 0.04],
        ],
        20,
        PORT.wallDark,
        { isOpen: true }
      );

      for (const turn of [0, 2.1, 4.2]) {
        m.bar(
          [Math.sin(turn) * 1, 0.34, Math.cos(turn) * 1],
          [0, 1.24, 0],
          0.035,
          PORT.steel,
          { sides: 4 }
        );
      }

      m.cyl(0.14, 0.24, PORT.orange, { at: [0, 1.24, 0], sides: 10 });
    });
  });
};

const sphere = ({ blot, m }: PortKit) => {
  blot([0, 0], [2, 2], 0.42);

  for (let leg = 0; leg < 6; leg += 1) {
    const turn = (leg / 6) * Math.PI * 2;

    m.bar(
      [Math.sin(turn) * 0.66, 0, Math.cos(turn) * 0.66],
      [Math.sin(turn) * 0.72, 1, Math.cos(turn) * 0.72],
      0.055,
      PORT.steelDark
    );
  }

  m.ball(0.82, PORT.wall, { at: [0, 1.16, 0], rings: 9, sides: 16 });
  m.cyl(0.835, 0.1, PORT.orange, { at: [0, 1.16, 0], sides: 18 });
  m.cyl(0.16, 0.14, PORT.steel, { at: [0, 2.02, 0], sides: 10 });
  m.hang([0, 2.06, 0], [-1.2, 0.04, 0.5], {
    ink: PORT.steelDark,
    radius: 0.045,
    sag: -0.3,
    steps: 5,
  });
};

/** The point at the back on the right, with the great dish that listens and the tank of the rocket. */
export const pointPiece = ({ site: { main } }: Yard) =>
  ({
    build: (kit) => {
      shifted(kit, [main.w, 0, 0], (own) => {
        pointGround(own);
        shifted(own, [POINT.w - 1.3, 0, 1.4], dish);
        shifted(own, [POINT.w - 1.25, 0, 3.5], sphere);
      });
    },
    d: POINT.d,
    key: "point",
    w: POINT.w,
    x: main.w,
    z: 0,
  }) satisfies Piece<PortKit>;
