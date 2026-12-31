import type { Vec3 } from "@/world/engine/types";
import { DEEP, PAD } from "@/world/hq/floor";
import type { Floor, Site } from "@/world/hq/floor";
import { shifted } from "@/world/hq/kit";
import type { HouseKit } from "@/world/hq/kit";
import { HOUSE } from "@/world/hq/palette";
import { both } from "@/world/town/ink";
import type { Piece } from "@/world/town/kit";

const { PI } = Math;
const SIDES = 40;
const TAGS = { across: 5, pitch: 0.38 } as const;

/** How high the landing pad is over the floor. */
export const DECK = 0.05;

const band = (
  { m }: HouseKit,
  [from, to]: readonly [number, number],
  ink: number,
  glow = 0
) => {
  for (let step = 0; step < SIDES; step += 1) {
    const [one, other] = [
      (PI * 2 * step) / SIDES,
      (PI * 2 * (step + 1)) / SIDES,
    ];

    m.face(
      [
        [Math.sin(one) * to, 0, Math.cos(one) * to],
        [Math.sin(other) * to, 0, Math.cos(other) * to],
        [Math.sin(other) * from, 0, Math.cos(other) * from],
        [Math.sin(one) * from, 0, Math.cos(one) * from],
      ],
      ink,
      { glow }
    );
  }
};

const deck = (kit: HouseKit) => {
  const { m } = kit;
  const { r } = PAD;

  m.lathe(
    [
      [r * 0.42, DEEP],
      [r * 0.5, -0.9],
      [r - 0.3, -0.5],
      [r, -0.46],
      [r, DECK - 0.05],
      [r - 0.05, DECK],
    ],
    SIDES,
    HOUSE.petrolDark,
    { isFlat: true }
  );
  m.lathe(
    [
      [r + 0.02, -0.14],
      [r + 0.02, -0.02],
    ],
    SIDES,
    HOUSE.marigold,
    { glow: 0.5, isFlat: true, isOpen: true }
  );

  for (const [up, from, to, ink, glow] of [
    [0.002, 0, r - 0.05, both(0x6c_84_88, 0x40_5c_64), 0],
    [0.008, r - 0.44, r - 0.18, HOUSE.marigold, 0.3],
  ] as const) {
    m.group({ at: [0, DECK + up, 0] }, () => {
      band(kit, [from, to], ink, glow);
    });
  }

  m.group({ at: [0, DECK + 0.014, 0], turn: [0, -1.02, 0] }, () => {
    for (const side of [-1, 1]) {
      m.box([0.36, 0.01, 2], HOUSE.cream, {
        at: [side * 0.62, 0, 0],
        glow: 0.25,
      });
    }

    m.box([1, 0.01, 0.36], HOUSE.cream, { glow: 0.25 });
  });
};

const lights = ({ lamp, m }: HouseKit) => {
  for (let index = 0; index < 8; index += 1) {
    const turn = ((index + 0.5) / 8) * PI * 2;

    m.cyl(0.1, 0.12, HOUSE.lit, {
      at: [
        Math.sin(turn) * (PAD.r - 0.1),
        DECK + 0.05,
        Math.cos(turn) * (PAD.r - 0.1),
      ],
      end: 0.07,
      shine: 0.8,
      sides: 8,
    });
  }

  lamp([0, 0], 3, 0xff_e4_b4, 0.5);
};

/** The landing pad on the edge of the tower, from where merged work goes. */
export const padPiece = ({ site: { pad } }: Floor) =>
  ({
    build: (kit) => {
      shifted(kit, [pad.x, 0, pad.z], (own) => {
        deck(own);
        lights(own);
      });
    },
    d: PAD.r * 2,
    key: "bay",
    w: PAD.r * 2,
    x: pad.x - PAD.r,
    z: pad.z - PAD.r,
  }) satisfies Piece<HouseKit>;

const boardIn = ({ main, pad, steps }: Site) =>
  [(steps.w + pad.x - PAD.r) / 2 + 0.1, -0.78, main.d + 0.06] satisfies Vec3;

/** The board with a tag for all that was merged. */
export const boardPiece = ({ site }: Floor) => {
  const [x, y, z] = boardIn(site);

  return {
    build: ({ m }) => {
      m.box([TAGS.pitch * TAGS.across + 0.3, 1, 0.14], HOUSE.oak, {
        at: [x, y, z],
        bevel: 0.03,
        front: HOUSE.petrol,
        top: HOUSE.oakPale,
      });
    },
    d: 0.2,
    key: "slips",
    w: 2.2,
    x: x - 1.1,
    z,
  } satisfies Piece<HouseKit>;
};

/** Where the tag of merged work `index` hangs. */
export const slipAt = ({ site }: Floor, index: number) => {
  const [x, y, z] = boardIn(site);

  return [
    x + ((index % TAGS.across) - 2) * TAGS.pitch,
    y + 0.2 - Math.floor(index / TAGS.across) * 0.4,
    z + 0.09,
  ] satisfies Vec3;
};
