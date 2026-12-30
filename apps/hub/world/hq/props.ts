import type { Vec3 } from "@/world/engine/types";
import type { HouseAtlas } from "@/world/hq/atlas";
import { HOUSE } from "@/world/hq/palette";
import { ALARM, both, shade } from "@/world/town/ink";
import { createMesher } from "@/world/town/mesher";
import type { Mesher } from "@/world/town/mesher";

const { PI } = Math;
const COVER = 0x28_74_b6;

const made = (atlas: HouseAtlas, make: (m: Mesher) => void) => {
  const m = createMesher(atlas.white);

  make(m);

  return m.build();
};

/** A piece of work: a stack of folders with a band round it. */
export const parcelGeometry = (atlas: HouseAtlas) =>
  made(atlas, (m) => {
    m.group({ size: 1.36 }, () => {
      for (const [index, [ink, turn]] of (
        [
          [HOUSE.marigold, 0.05],
          [COVER, -0.05],
          [0x2f_9a_84, 0.03],
          [COVER, -0.02],
        ] as const
      ).entries()) {
        m.box([0.46, 0.058, 0.34], ink, {
          at: [0, 0.031 + index * 0.066, 0],
          bevel: index % 3 === 0 ? 0.012 : 0,
          turn: [0, turn, 0],
        });

        if (index > 0) {
          m.box([0.42, 0.02, 0.31], 0xff_ff_ff, {
            at: [0.01, index * 0.066 - 0.002, 0],
            turn: [0, turn, 0],
          });
        }
      }

      m.box([0.07, 0.275, 0.356], HOUSE.marigold, { at: [-0.12, 0.134, 0] });
      m.box([0.12, 0.012, 0.09], HOUSE.paper, { at: [0.09, 0.262, 0.05] });
    });
  });

/** The sign somebody holds over the railing who waits for a person: round, on a stick. */
export const askGeometry = (atlas: HouseAtlas) =>
  made(atlas, (m) => {
    m.cyl(0.53, 0.07, ALARM.signal, {
      at: [0, 0.79, 0],
      shine: 0.6,
      sides: 24,
      turn: [PI / 2, 0, 0],
    });
    m.cyl(0.53, 0.02, 0xff_ff_ff, {
      at: [0, 0.79, 0.034],
      end: 0.53,
      shine: 0.7,
      sides: 24,
      turn: [PI / 2, 0, 0],
    });
    m.cyl(0.465, 0.02, ALARM.signal, {
      at: [0, 0.79, 0.046],
      shine: 0.9,
      sides: 24,
      turn: [PI / 2, 0, 0],
    });
    m.sign(0.5, 0.73, atlas.picture("ask"), {
      at: [0, 0.79, 0.062],
      shine: 0.9,
    });
    m.box([0.11, 0.5, 0.07], HOUSE.oakPale, { at: [0, 0.08, -0.01] });
  });

/** A cloud of its own for whoever failed, with the lightning that comes out of it. */
export const brokeGeometry = (atlas: HouseAtlas) =>
  made(atlas, (m) => {
    const ink = both(0x5c_68_78, 0x6c_7c_92);

    for (const [x, y, z, size, by] of [
      [0, 1.3, 0, 0.32, 1.1],
      [-0.34, 1.2, 0.02, 0.24, 0.94],
      [0.34, 1.22, 0, 0.26, 1],
      [-0.16, 1.42, -0.06, 0.24, 1.2],
      [0.2, 1.4, -0.04, 0.22, 1.24],
      [-0.12, 1.14, 0.1, 0.22, 0.82],
      [0.16, 1.13, 0.1, 0.23, 0.86],
    ] as const) {
      m.ball(size, shade(ink, by), {
        at: [x, y, z],
        glow: 0.22,
        rings: 5,
        scale: [1, 0.82, 0.9],
        sides: 9,
      });
    }

    const bolt = [
      [0.1, 1.1],
      [-0.14, 0.78],
      [0, 0.79],
      [-0.1, 0.46],
      [0.2, 0.86],
      [0.05, 0.86],
      [0.2, 1.1],
    ] as const;

    for (const [side, z] of [
      [1, 0.3],
      [-1, 0.22],
    ] as const) {
      const front = bolt.map(([x, y]) => [x, y, z] satisfies Vec3);

      for (const corners of [
        [front[0], front[1], front[2], front[5], front[6]],
        [front[2], front[3], front[4], front[5]],
      ]) {
        const kept = corners.filter((corner) => corner !== undefined);

        m.face(side > 0 ? kept : kept.toReversed(), ALARM.signal, { shine: 1 });
      }
    }

    for (const [index, [x, y]] of bolt.entries()) {
      const [toX, toY] = bolt[(index + 1) % bolt.length] ?? [0, 0];

      m.face(
        [
          [x, y, 0.22],
          [toX, toY, 0.22],
          [toX, toY, 0.3],
          [x, y, 0.3],
        ],
        ALARM.failed,
        { shine: 0.6 }
      );
    }
  });

/** What it fell over: a laptop that lies on its back and says so. */
export const tornGeometry = (atlas: HouseAtlas) =>
  made(atlas, (m) => {
    m.box([0.46, 0.03, 0.3], HOUSE.steel, {
      at: [0, 0.02, 0.16],
      bevel: 0.008,
    });
    m.box([0.4, 0.006, 0.2], HOUSE.slate, { at: [0, 0.036, 0.16] });
    m.group({ at: [0, 0.03, 0.01], turn: [-0.5, 0, 0] }, () => {
      m.box([0.46, 0.32, 0.024], HOUSE.steel, {
        at: [0, 0.16, 0],
        bevel: 0.008,
      });
      m.sign(0.42, 0.28, atlas.picture("broke"), {
        at: [0, 0.165, 0.014],
        shine: 0.85,
      });
    });
  });

/** The block that somebody stands on who wants to be seen. */
export const crateGeometry = (atlas: HouseAtlas) =>
  made(atlas, (m) => {
    m.box([0.62, 0.22, 0.46], HOUSE.oak, { at: [0, 0.11, 0] });
    m.box([0.7, 0.09, 0.54], HOUSE.oakPale, { at: [0, 0.265, 0], bevel: 0.02 });
  });

/** Which things are drawn without a shadow, since nobody would miss it. */
export const SLIGHT = new Set([
  "broken",
  "crates",
  "draft",
  "drop",
  "laptop",
  "pencil",
  "torn",
]);

/** What only the staff of the headquarters have about them, by the names their poses use. */
export const moreThings = (atlas: HouseAtlas) => ({
  draft: () =>
    made(atlas, (m) => {
      m.box([0.62, 0.016, 0.42], HOUSE.aqua, { at: [0, 0.012, 0] });
      m.sign(0.58, 0.387, atlas.picture("board"), {
        at: [0, 0.023, 0],
        glow: 0.35,
        turn: [-PI / 2, 0, 0],
      });
    }),
  drop: () =>
    made(atlas, (m) => {
      m.lathe(
        [
          [0.012, 0],
          [0.026, 0.03],
          [0.002, 0.15],
        ],
        5,
        HOUSE.white,
        { glow: 0.7, tint: 1 }
      );
    }),
  laptop: () =>
    made(atlas, (m) => {
      m.box([0.46, 0.024, 0.3], HOUSE.steel, {
        at: [0, 0.012, 0],
        bevel: 0.008,
      });
      m.box([0.4, 0.004, 0.15], HOUSE.slate, { at: [0, 0.026, -0.04] });
      m.group({ at: [0, 0.02, 0.15], turn: [0.24, 0, 0] }, () => {
        m.box([0.46, 0.31, 0.022], 0xda_e0_ea, {
          at: [0, 0.155, 0],
          bevel: 0.008,
        });
        m.box([0.42, 0.27, 0.006], 0xb8_e4_ff, {
          at: [0, 0.158, -0.014],
          shine: 0.6,
        });
        m.cyl(0.045, 0.008, 0xff_f4_d0, {
          at: [0, 0.17, 0.014],
          shine: 0.6,
          sides: 10,
          turn: [PI / 2, 0, 0],
        });
      });
    }),
  pencil: () =>
    made(atlas, (m) => {
      m.bar([0, 0.05, 0], [0.09, 0.3, -0.09], 0.022, HOUSE.marigold, {
        sides: 6,
      });
      m.bar([0, 0.05, 0], [-0.016, 0.004, 0.016], 0.022, HOUSE.oakPale, {
        end: 0.004,
        sides: 6,
      });
    }),
});
