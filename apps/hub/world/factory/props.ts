import type { WorksAtlas } from "@/world/factory/atlas";
import { WORKS } from "@/world/factory/palette";
import { ALARM, both, shade } from "@/world/town/ink";
import { createMesher } from "@/world/town/mesher";
import type { Mesher } from "@/world/town/mesher";
import { RUG } from "@/world/town/rug";

const { PI } = Math;

const made = (atlas: WorksAtlas, make: (m: Mesher) => void) => {
  const m = createMesher(atlas.white);

  make(m);

  return m.build();
};

/** A piece of work: a small wooden crate. */
export const parcelGeometry = (atlas: WorksAtlas) =>
  made(atlas, (m) => {
    m.box([0.46, 0.22, 0.28], WORKS.pine, {
      at: [0, 0.13, 0],
      top: WORKS.pinePale,
    });

    for (const z of [-0.145, 0.145]) {
      for (const y of [0.045, 0.215]) {
        m.box([0.5, 0.07, 0.025], WORKS.pinePale, { at: [0, y, z] });
      }

      for (const x of [-0.225, 0.225]) {
        m.box([0.06, 0.25, 0.035], WORKS.ochre, { at: [x, 0.13, z] });
      }
    }

    for (const x of [-0.225, 0.225]) {
      m.box([0.062, 0.035, 0.32], WORKS.ochre, { at: [x, 0.245, 0] });
    }
  });

const diamond = (
  m: Mesher,
  half: number,
  z: number,
  ink: number,
  shine: number
) => {
  m.box([half * Math.SQRT2, half * Math.SQRT2, 0.05], ink, {
    shine,
    at: [0, 0.79, z],
    bevel: 0.02,
    turn: [0, 0, PI / 4],
  });
};

/** The sign that somebody holds up who waits for a person: the shape of a warning, on a long pole. */
export const askGeometry = (atlas: WorksAtlas) =>
  made(atlas, (m) => {
    diamond(m, 0.7, 0, ALARM.signal, 0.6);
    diamond(m, 0.7, 0.02, WORKS.white, 0.7);
    diamond(m, 0.61, 0.036, ALARM.signal, 0.9);
    m.sign(0.5, 0.73, atlas.picture("ask"), {
      at: [0, 0.79, 0.066],
      shine: 0.9,
    });
    m.bar([0, 0.2, -0.03], [0, -1.02, -0.03], 0.038, WORKS.pinePale, {
      sides: 6,
    });
  });

/** The board that says something failed: a red tag on a stand, as one hangs on a machine that is out of order. */
export const brokeGeometry = (atlas: WorksAtlas) =>
  made(atlas, (m) => {
    for (const side of [-1, 1]) {
      m.bar(
        [side * 0.2, 0, 0.04],
        [side * 0.12, 0.6, 0],
        0.03,
        WORKS.greenDark,
        {
          sides: 5,
        }
      );
    }

    m.box([0.62, 0.52, 0.05], ALARM.failed, {
      at: [0, 0.72, 0.03],
      bevel: 0.02,
      shine: 0.6,
    });
    m.sign(0.52, 0.4, atlas.picture("broke"), {
      at: [0, 0.72, 0.062],
      shine: 0.9,
    });
  });

/** What stands still with somebody that failed: a gearbox with its lid off and a spring out of it. */
export const tornGeometry = (atlas: WorksAtlas) =>
  made(atlas, (m) => {
    m.box([0.46, 0.26, 0.36], WORKS.green, {
      at: [0, 0.13, 0],
      bevel: 0.03,
      top: WORKS.coal,
    });
    m.box([0.46, 0.04, 0.36], WORKS.greenDark, {
      at: [-0.36, 0.13, 0.02],
      bevel: 0.01,
      turn: [0, 0, 1],
    });
    m.cyl(0.13, 0.05, WORKS.brass, {
      at: [0.08, 0.3, 0.04],
      sides: 8,
      turn: [0.4, 0, 0.2],
    });

    for (let index = 0; index < 5; index += 1) {
      m.cyl(0.07, 0.02, WORKS.steel, {
        at: [-0.1 - index * 0.022, 0.29 + index * 0.05, -0.04],
        sides: 8,
        turn: [0, 0, 0.3],
      });
    }
  });

/** The block somebody stands on who wants to be seen. */
export const crateGeometry = (atlas: WorksAtlas) =>
  made(atlas, (m) => {
    m.box([0.64, 0.24, 0.48], WORKS.greenDark, { at: [0, 0.12, 0] });
    m.box([0.72, 0.08, 0.56], WORKS.yellow, { at: [0, 0.27, 0], bevel: 0.02 });
  });

/** Which things are drawn without a shadow, since nobody would miss it. */
export const SLIGHT = new Set([
  "beam",
  "beacon",
  "broken",
  "brush",
  "crates",
  "cup",
  "hammer",
  "puff",
  "spanner",
  "torch",
  "torn",
]);

/** What only the crew of the factory have about them, by the names their poses use. */
export const moreThings = (atlas: WorksAtlas) => ({
  beacon: () =>
    made(atlas, (m) => {
      m.ball(0.21, ALARM.signal, { rings: 6, shine: 1, sides: 12 });
    }),
  brush: () =>
    made(atlas, (m) => {
      m.bar([0, 0.1, 0], [0, 0.34, 0], 0.024, WORKS.pine, { sides: 5 });
      m.box([0.14, 0.07, 0.05], WORKS.brass, { at: [0, 0.08, 0] });
      m.box([0.13, 0.09, 0.04], WORKS.white, { at: [0, 0.01, 0], tint: 1 });
    }),
  cup: () =>
    made(atlas, (m) => {
      m.cyl(0.055, 0.11, WORKS.steel, { sides: 9, top: 0x5a_3c_28 });
    }),
  hammer: () =>
    made(atlas, (m) => {
      m.bar([0, -0.02, 0], [0, 0.38, 0], 0.026, WORKS.pine, { sides: 5 });
      m.box([0.11, 0.12, 0.27], WORKS.steelDark, {
        at: [0, 0.4, 0.02],
        bevel: 0.02,
      });
    }),
  mat: () =>
    made(atlas, (m) => {
      m.box([1.16, RUG, 1.24], WORKS.white, {
        at: [0, RUG / 2, 0],
        bevel: 0.02,
        tint: 1,
      });
      m.box([0.9, 0.01, 0.98], WORKS.concrete, {
        at: [0, RUG, 0],
        tint: 0.42,
      });
    }),
  puff: () =>
    made(atlas, (m) => {
      m.ball(1, both(0x8c_90_8e, 0x74_7a_7a), {
        glow: 0.12,
        rings: 5,
        sides: 8,
      });
    }),
  spanner: () =>
    made(atlas, (m) => {
      m.box([0.055, 0.42, 0.03], WORKS.steel, { at: [0, 0.16, 0] });

      for (const y of [-0.05, 0.38]) {
        m.cyl(0.075, 0.04, WORKS.steel, {
          at: [0, y, 0],
          sides: 6,
          turn: [PI / 2, 0, 0],
        });
      }
    }),
  torch: () =>
    made(atlas, (m) => {
      m.bar([0, 0, -0.16], [0, 0, 0.1], 0.045, WORKS.yellow, { sides: 7 });
      m.bar([0, 0, 0.1], [0, 0, 0.17], 0.05, shade(WORKS.coal, 1.2), {
        end: 0.075,
        sides: 8,
      });
      m.cyl(0.062, 0.01, WORKS.white, {
        at: [0, 0, 0.176],
        shine: 1,
        sides: 8,
        turn: [PI / 2, 0, 0],
      });
    }),
});
