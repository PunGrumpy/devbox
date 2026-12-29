import type { HouseAtlas } from "@/world/hq/atlas";
import { HOUSE } from "@/world/hq/palette";
import { ALARM } from "@/world/town/ink";
import { createMesher } from "@/world/town/mesher";
import type { Mesher } from "@/world/town/mesher";

const { PI } = Math;

const made = (atlas: HouseAtlas, make: (m: Mesher) => void) => {
  const m = createMesher(atlas.white);

  make(m);

  return m.build();
};

/** A piece of work: a stack of folders with a band round it. */
export const parcelGeometry = (atlas: HouseAtlas) =>
  made(atlas, (m) => {
    for (const [index, [ink, turn]] of [
      [0xf2_c8_78, 0.05],
      [0x8c_c8_e8, -0.04],
      [0xf4_d0_84, 0.02],
      [HOUSE.paper, 0],
    ].entries()) {
      m.box([0.44, 0.058, 0.32], ink ?? HOUSE.paper, {
        at: [0, 0.031 + index * 0.066, 0],
        bevel: 0.012,
        turn: [0, turn ?? 0, 0],
      });
      m.box([0.41, 0.02, 0.3], 0xff_ff_ff, {
        at: [0.01, 0.064 + index * 0.066, 0],
        turn: [0, turn ?? 0, 0],
      });
    }

    m.box([0.05, 0.27, 0.332], HOUSE.teal, { at: [-0.15, 0.135, 0] });
  });

/** The sign somebody holds over the railing who waits for a person: round, on a stick. */
export const askGeometry = (atlas: HouseAtlas) =>
  made(atlas, (m) => {
    m.cyl(0.53, 0.07, ALARM.signal, {
      at: [0, 0.72, 0],
      shine: 0.6,
      sides: 24,
      turn: [PI / 2, 0, 0],
    });
    m.cyl(0.53, 0.02, 0xff_ff_ff, {
      at: [0, 0.72, 0.034],
      end: 0.53,
      shine: 0.7,
      sides: 24,
      turn: [PI / 2, 0, 0],
    });
    m.cyl(0.465, 0.02, ALARM.signal, {
      at: [0, 0.72, 0.046],
      shine: 0.6,
      sides: 24,
      turn: [PI / 2, 0, 0],
    });
    m.sign(0.72, 0.82, atlas.picture("ask"), {
      at: [0, 0.72, 0.062],
      shine: 0.9,
    });
    m.bar([0, -0.14, -0.01], [0, 0.24, -0.01], 0.034, HOUSE.oakPale);
  });

/** An old monitor on a trolley that has given up, with the cross on its screen. */
export const brokeGeometry = (atlas: HouseAtlas) =>
  made(atlas, (m) => {
    for (const x of [-0.3, 0.3]) {
      m.box([0.04, 0.5, 0.04], HOUSE.steel, { at: [x, 0.27, 0.16] });
      m.box([0.04, 0.5, 0.04], HOUSE.steel, { at: [x, 0.27, -0.16] });
    }

    m.box([0.74, 0.05, 0.46], HOUSE.slate, { at: [0, 0.53, 0], bevel: 0.012 });
    m.box([0.7, 0.04, 0.42], HOUSE.slate, { at: [0, 0.18, 0] });
    m.group({ at: [0, 0.6, 0], turn: [-0.06, 0, 0.07] }, () => {
      m.box([0.36, 0.08, 0.3], HOUSE.cream, { at: [0, 0.02, -0.02] });
      m.box([0.8, 0.64, 0.4], HOUSE.cream, {
        at: [0, 0.37, -0.03],
        bevel: 0.05,
      });
      m.box([0.52, 0.42, 0.2], 0xd8_ce_b8, {
        at: [0, 0.37, -0.28],
        bevel: 0.05,
      });
      m.sign(0.67, 0.5, atlas.picture("broke"), {
        at: [0, 0.39, 0.176],
        shine: 0.75,
      });
    });
  });

/** What fell when it went wrong: papers, and a cup that is no longer full. */
export const tornGeometry = (atlas: HouseAtlas) =>
  made(atlas, (m) => {
    for (const [x, z, turn] of [
      [-0.3, 0.16, 0.4],
      [0.06, 0.3, -0.3],
      [0.32, 0.1, 0.9],
    ] as const) {
      m.box([0.24, 0.012, 0.32], HOUSE.paper, {
        at: [x, 0.02 + (x + 0.3) * 0.02, z],
        turn: [0, turn, 0],
      });
    }

    m.cyl(0.17, 0.01, HOUSE.coffee, { at: [0.36, 0.022, 0.42], sides: 9 });
    m.cyl(0.055, 0.13, HOUSE.sky, {
      at: [0.24, 0.06, 0.5],
      sides: 8,
      top: HOUSE.coffee,
      turn: [0.3, 0, PI / 2],
    });
  });

/** A step, to be seen over the railing. */
export const crateGeometry = (atlas: HouseAtlas) =>
  made(atlas, (m) => {
    m.box([0.68, 0.06, 0.5], HOUSE.oakPale, { at: [0, 0.28, 0], bevel: 0.015 });

    for (const side of [-1, 1]) {
      m.box([0.05, 0.27, 0.44], HOUSE.oak, { at: [side * 0.27, 0.135, 0] });
    }

    m.box([0.54, 0.05, 0.08], HOUSE.oak, { at: [0, 0.12, 0.18] });
  });

/** What only the staff of the headquarters have about them, by the names their poses use. */
export const moreThings = (atlas: HouseAtlas) => ({
  bag: () =>
    made(atlas, (m) => {
      m.lathe(
        [
          [0.36, 0],
          [0.48, 0.1],
          [0.46, 0.24],
          [0.36, 0.33],
          [0, 0.3],
        ],
        11,
        0xff_ff_ff,
        { tint: 1 }
      );
      m.ball(1, 0xff_ff_ff, {
        at: [0, 0.38, -0.26],
        rings: 5,
        scale: [0.42, 0.4, 0.2],
        sides: 10,
        tint: 1,
      });
    }),
  board: () =>
    made(atlas, (m) => {
      m.box([0.24, 0.03, 0.18], 0x2c_8a_5c, { at: [0, 0.03, 0] });

      for (const [x, z, ink] of [
        [-0.06, 0.03, HOUSE.coal],
        [0.05, -0.03, HOUSE.coal],
        [0.07, 0.05, HOUSE.brass],
      ] as const) {
        m.box([0.055, 0.03, 0.045], ink, { at: [x, 0.055, z] });
      }

      m.cyl(0.07, 0.03, HOUSE.slate, { at: [0.32, 0.015, -0.02], sides: 9 });
      m.bar([0.32, 0.02, -0.02], [0.28, 0.2, 0.04], 0.014, HOUSE.steel);
    }),
  cup: () =>
    made(atlas, (m) => {
      m.lathe(
        [
          [0.035, 0],
          [0.09, 0.06],
          [0.08, 0.2],
          [0.02, 0.25],
        ],
        7,
        HOUSE.coffee,
        { isFlat: true, paint: (up) => (up > 0.62 ? 0xe8_f0_f4 : 0x7a_48_28) }
      );
      m.bar([0, 0.15, 0], [0.05, 0.38, -0.02], 0.014, HOUSE.leafPale);
    }),
  draft: () =>
    made(atlas, (m) => {
      m.box([0.62, 0.016, 0.42], HOUSE.sky, { at: [0, 0.012, 0] });
      m.sign(0.58, 0.387, atlas.picture("board"), {
        at: [0, 0.023, 0],
        glow: 0.35,
        turn: [-PI / 2, 0, 0],
      });
    }),
  iron: () =>
    made(atlas, (m) => {
      m.bar([0, 0, 0], [0.09, 0.16, -0.05], 0.022, HOUSE.teal);
      m.bar([-0.035, -0.06, 0.02], [0, 0, 0], 0.009, HOUSE.steel);
      m.ball(0.02, HOUSE.lit, {
        at: [-0.035, -0.06, 0.02],
        rings: 3,
        shine: 1,
        sides: 5,
      });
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
      m.bar([0, 0.05, 0], [0.09, 0.3, -0.09], 0.022, HOUSE.yellow, {
        sides: 6,
      });
      m.bar([0, 0.05, 0], [-0.016, 0.004, 0.016], 0.022, HOUSE.oakPale, {
        end: 0.004,
        sides: 6,
      });
    }),
  puff: () =>
    made(atlas, (m) => {
      m.ball(0.15, 0xff_ff_ff, { glow: 0.35, rings: 4, sides: 7, tint: 1 });
      m.ball(0.1, 0xff_ff_ff, {
        at: [0.12, 0.05, 0.03],
        glow: 0.35,
        rings: 3,
        sides: 6,
        tint: 1,
      });
    }),
});
