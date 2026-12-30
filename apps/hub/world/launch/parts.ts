import type { Vec3 } from "@/world/engine/types";
import type { PortKit } from "@/world/launch/kit";
import { PORT } from "@/world/launch/palette";
import { both, shade } from "@/world/town/ink";

const { PI } = Math;

const ALONG = [0, 0, -PI / 2] as const satisfies Vec3;

const PANEL = both(0x3c_68_a8, 0x34_60_a4);

const saddles = ({ m }: PortKit, xs: readonly number[], high: number) => {
  for (const x of xs) {
    m.box([0.22, high, 1.1], PORT.navy, { at: [x, high / 2, 0], bevel: 0.03 });
    m.box([0.3, 0.1, 1.24], PORT.navyDark, { at: [x, 0.05, 0] });
  }
};

const ring = (
  { m }: PortKit,
  x: number,
  y: number,
  radius: number,
  wide: number,
  ink: number
) => {
  m.cyl(radius, wide, ink, { at: [x, y, 0], sides: 18, turn: ALONG });
};

/** What a bay can build, each as one sees it from the front: on its cradle, about 2.6 wide and 1.5 high. */
export const PARTS = {
  capsule: (kit) => {
    const { m } = kit;

    m.cyl(0.98, 0.2, PORT.navy, { at: [0, 0.1, 0], sides: 18 });
    m.lathe(
      [
        [0.86, 0],
        [0.94, 0.14],
        [0.5, 1.02],
        [0.42, 1.12],
      ],
      18,
      PORT.bone,
      {
        at: [0, 0.2, 0],
        paint: (up) => (up < 0.16 ? PORT.steelDark : PORT.bone),
      }
    );
    m.cyl(0.3, 0.2, PORT.orange, { at: [0, 1.42, 0], end: 0.24, sides: 14 });
    m.group({ at: [0, 0.66, 0], turn: [0, -0.34, 0] }, () => {
      m.cyl(0.24, 0.1, PORT.steel, {
        at: [0, 0.03, 0.66],
        sides: 14,
        turn: [PI / 2 - 0.44, 0, 0],
      });
      m.cyl(0.17, 0.12, PORT.lit, {
        at: [0, 0.03, 0.67],
        glow: 0.9,
        sides: 14,
        turn: [PI / 2 - 0.44, 0, 0],
      });
    });
  },
  dish: (kit) => {
    const { m } = kit;

    saddles(kit, [0], 0.42);
    m.box([0.86, 0.72, 0.74], PORT.amber, { at: [0, 0.78, 0], bevel: 0.05 });

    for (const side of [-1, 1]) {
      m.box([0.12, 0.1, 0.1], PORT.steel, { at: [side * 0.48, 0.78, 0] });

      for (const at of [0.78, 1.18]) {
        m.box([0.36, 0.76, 0.05], PANEL, {
          at: [side * at, 0.78, 0.02],
          bevel: 0.01,
          turn: [-0.3, 0, 0],
        });
      }
    }

    m.lathe(
      [
        [0.06, 0],
        [0.3, 0.1],
        [0.46, 0.26],
      ],
      14,
      PORT.bone,
      { at: [0, 1.18, 0.12], isOpen: true, turn: [0.62, 0, 0] }
    );
    m.lathe(
      [
        [0.46, 0.26],
        [0.29, 0.11],
        [0, 0.04],
      ],
      14,
      PORT.steel,
      { at: [0, 1.18, 0.12], isOpen: true, turn: [0.62, 0, 0] }
    );
    m.bar([0, 1.24, 0.16], [0, 1.52, 0.38], 0.03, PORT.navy);
  },
  engine: (kit) => {
    const { m } = kit;

    saddles(kit, [-0.5, 0.42], 0.52);
    m.group({ at: [-1.02, 0.86, 0], turn: ALONG }, () => {
      m.lathe(
        [
          [0.3, 0],
          [0.36, 0.5],
          [0.24, 0.84],
          [0.34, 1.06],
          [0.56, 1.44],
          [0.7, 1.98],
        ],
        18,
        PORT.steel,
        {
          isOpen: true,
          paint: (up) => {
            if (up > 0.86) {
              return PORT.orangeDark;
            }

            return up > 0.5 ? shade(PORT.steel, 1.08) : PORT.steelDark;
          },
        }
      );
      m.lathe(
        [
          [0.7, 1.98],
          [0.5, 1.4],
          [0, 1.1],
        ],
        18,
        PORT.coal,
        { isOpen: true }
      );
    });
    m.ball(0.3, PORT.amber, { at: [-0.72, 1.24, 0.12], rings: 6, sides: 10 });
    m.bar([-0.72, 1.3, 0.2], [-0.05, 1.14, 0.34], 0.06, PORT.bone);
    m.bar([-1.1, 0.86, 0.3], [-0.3, 0.6, 0.42], 0.05, PORT.navy);
  },
  fins: (kit) => {
    const { m } = kit;

    saddles(kit, [-0.74, 0.74], 0.36);
    ring(kit, 0, 0.86, 0.52, 2.2, PORT.bone);
    ring(kit, 1.04, 0.86, 0.54, 0.16, PORT.navy);
    ring(kit, -1.06, 0.86, 0.46, 0.14, PORT.steelDark);

    for (const turn of [-0.86, 0.86]) {
      m.group({ at: [-0.42, 0.86, 0], turn: [turn, 0, 0] }, () => {
        const outline = [
          [-0.78, 0.46],
          [0.46, 0.46],
          [-0.1, 0.94],
          [-0.86, 0.94],
        ] as const;

        for (const side of [-1, 1]) {
          const seen = outline.map(
            ([x, y]) => [x, y, side * 0.05] satisfies Vec3
          );

          m.face(side > 0 ? seen : seen.toReversed(), PORT.orange);
        }

        for (const [index, [x, y]] of outline.entries()) {
          const [toX, toY] = outline[(index + 1) % outline.length] ?? [0, 0];

          m.face(
            [
              [x, y, -0.05],
              [toX, toY, -0.05],
              [toX, toY, 0.05],
              [x, y, 0.05],
            ],
            PORT.orangeDark
          );
        }
      });
    }
  },
  nose: (kit) => {
    const { m } = kit;

    saddles(kit, [-0.7, 0.36], 0.4);
    m.lathe(
      [
        [0.62, 0],
        [0.64, 0.5],
        [0.6, 1.1],
        [0.46, 1.7],
        [0.24, 2.2],
        [0, 2.5],
      ],
      18,
      PORT.orange,
      {
        at: [-1.16, 0.92, 0],
        paint: (up) => (up < 0.4 ? PORT.bone : PORT.orange),
        turn: ALONG,
      }
    );
    ring(kit, -1.1, 0.92, 0.67, 0.14, PORT.navy);
    ring(kit, -0.3, 0.92, 0.65, 0.07, PORT.navy);
  },
  tank: (kit) => {
    const { m } = kit;

    saddles(kit, [-0.66, 0.66], 0.42);
    m.lathe(
      [
        [0, 0],
        [0.4, 0.09],
        [0.6, 0.34],
        [0.62, 0.6],
        [0.62, 1.9],
        [0.6, 2.16],
        [0.4, 2.41],
        [0, 2.5],
      ],
      18,
      PORT.steel,
      { at: [-1.25, 0.92, 0], turn: ALONG }
    );

    for (const x of [-0.66, 0, 0.66]) {
      ring(kit, x, 0.92, 0.655, 0.12, x === 0 ? PORT.amber : PORT.bone);
    }

    m.bar([-1, 1.5, 0.08], [1, 1.5, 0.08], 0.05, PORT.navy);
  },
} satisfies Record<string, (kit: PortKit) => void>;

export type PartId = keyof typeof PARTS;

/** The ids of all that a bay can build. No bay builds what the one beside it does. */
export const PART_IDS = [
  "engine",
  "nose",
  "capsule",
  "tank",
  "dish",
  "fins",
] as const satisfies readonly PartId[];
