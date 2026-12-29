import type { ControlAtlas } from "@/world/control/atlas";
import { ROOM } from "@/world/control/palette";
import { ALARM, shade } from "@/world/town/ink";
import { createMesher } from "@/world/town/mesher";
import type { Mesher } from "@/world/town/mesher";

const { PI } = Math;
const WHITE = 0xff_ff_ff;

const made = (atlas: ControlAtlas, make: (m: Mesher) => void) => {
  const m = createMesher(atlas.white);

  make(m);

  return m.build();
};

/** A piece of work: a case for something that flies, with its corners and its two clasps. */
export const parcelGeometry = (atlas: ControlAtlas) =>
  made(atlas, (m) => {
    m.box([0.44, 0.25, 0.32], ROOM.ivory, { at: [0, 0.13, 0], bevel: 0.025 });
    m.box([0.446, 0.03, 0.326], ROOM.walnut, { at: [0, 0.16, 0] });

    for (const x of [-0.2, 0.2]) {
      m.box([0.05, 0.262, 0.33], ROOM.amber, { at: [x, 0.13, 0], bevel: 0.01 });
    }

    m.box([0.13, 0.03, 0.03], ROOM.walnutDark, { at: [-0.06, 0.275, 0] });
  });

/** The paddle somebody holds up who waits for a person: large, round and lit. */
export const askGeometry = (atlas: ControlAtlas) =>
  made(atlas, (m) => {
    m.cyl(0.56, 0.08, 0xc8_10_40, {
      at: [0, 0.74, 0],
      shine: 0.45,
      sides: 28,
      turn: [PI / 2, 0, 0],
    });
    m.cyl(0.56, 0.02, WHITE, {
      at: [0, 0.74, 0.042],
      shine: 0.75,
      sides: 28,
      turn: [PI / 2, 0, 0],
    });
    m.cyl(0.49, 0.02, ALARM.signal, {
      at: [0, 0.74, 0.056],
      shine: 0.7,
      sides: 28,
      turn: [PI / 2, 0, 0],
    });
    m.sign(0.72, 0.82, atlas.picture("ask"), {
      at: [0, 0.74, 0.07],
      shine: 0.95,
    });
    m.bar([0, -0.16, -0.01], [0, 0.22, -0.01], 0.038, ROOM.walnutPale);
  });

/** The unit that has given up: pulled out of its console, open, black inside, with the cross on it. */
export const brokeGeometry = (atlas: ControlAtlas) =>
  made(atlas, (m) => {
    m.group({ turn: [0, 0, 0.05] }, () => {
      m.box([0.84, 1, 0.58], ROOM.sage, { at: [0, 0.52, 0], bevel: 0.04 });
      m.box([0.7, 0.34, 0.03], ROOM.coal, { at: [0, 0.24, 0.29] });

      for (const [x, y, ink] of [
        [-0.2, 0.3, ROOM.amber],
        [-0.05, 0.18, 0x7c_c8_e8],
        [0.12, 0.28, ROOM.mint],
        [0.24, 0.16, ROOM.amber],
      ] as const) {
        m.bar([x, 0.36, 0.3], [x + 0.05, y - 0.06, 0.42], 0.016, ink, {
          sides: 4,
        });
      }

      m.group({ at: [0, 1.04, -0.02], turn: [-0.32, 0, 0] }, () => {
        m.box([0.84, 0.5, 0.34], ROOM.sage, { at: [0, 0.12, 0], bevel: 0.05 });
        m.box([0.72, 0.42, 0.02], ROOM.coal, { at: [0, 0.13, 0.172] });
        m.sign(0.64, 0.37, atlas.picture("broke"), {
          at: [0, 0.13, 0.186],
          shine: 0.85,
        });
      });
      m.box([0.46, 0.03, 0.34], shade(ROOM.sage, 0.8), {
        at: [0.62, 0.02, 0.34],
        turn: [0, 0.6, 0],
      });
      m.ball(1, ROOM.coal, {
        at: [0.12, 1.3, -0.06],
        rings: 4,
        scale: [0.2, 0.06, 0.12],
        sides: 7,
      });
    });
  });

/** What came out of it: a coil of wire, a spring that got away and two screws. */
export const tornGeometry = (atlas: ControlAtlas) =>
  made(atlas, (m) => {
    for (let step = 0; step < 22; step += 1) {
      const at = (index: number) => {
        const angle = index * 0.86;
        const far = 0.13 + index * 0.006;

        return [
          Math.sin(angle) * far,
          0.03 + (index % 3) * 0.012,
          0.16 + Math.cos(angle) * far * 0.8,
        ] as const;
      };

      m.bar(at(step), at(step + 1), 0.016, ROOM.amber, { sides: 4 });
    }

    m.box([0.07, 0.05, 0.05], ROOM.brass, { at: [0.4, 0.03, 0.3] });
    m.box([0.05, 0.05, 0.07], ROOM.brass, { at: [-0.32, 0.03, 0.34] });
  });

/** A box to stand on, to be seen over the rail. */
export const crateGeometry = (atlas: ControlAtlas) =>
  made(atlas, (m) => {
    m.box([0.7, 0.3, 0.54], ROOM.walnut, {
      at: [0, 0.16, 0],
      bevel: 0.03,
      top: ROOM.walnutPale,
    });
    m.box([0.708, 0.05, 0.548], ROOM.amber, { at: [0, 0.16, 0] });
  });

/** What only the staff of mission control have about them, by the names their poses use. */
export const moreThings = (atlas: ControlAtlas) => ({
  cup: () =>
    made(atlas, (m) => {
      m.cyl(0.075, 0.15, WHITE, {
        at: [0, 0.075, 0],
        end: 0.085,
        sides: 10,
        tint: 1,
        top: ROOM.coffee,
      });
      m.box([0.05, 0.08, 0.02], WHITE, { at: [0.1, 0.08, 0], tint: 1 });
    }),
  cushion: () =>
    made(atlas, (m) => {
      m.ball(1, WHITE, {
        at: [0, 0.09, 0],
        rings: 6,
        scale: [0.44, 0.11, 0.38],
        sides: 12,
        tint: 1,
      });
    }),
  lead: () =>
    made(atlas, (m) => {
      m.bar([0, 0, 0], [0, 1, 0], 0.02, ROOM.coal, { sides: 5 });
    }),
  paper: () =>
    made(atlas, (m) => {
      m.box([0.34, 0.24, 0.015], ROOM.paper, { turn: [-0.5, 0, 0] });

      for (let row = 0; row < 3; row += 1) {
        m.box([0.26, 0.018, 0.02], ROOM.dark, {
          at: [0, 0.06 - row * 0.055, 0.004 - 0.03 * row],
          turn: [-0.5, 0, 0],
        });
      }
    }),
  plug: () =>
    made(atlas, (m) => {
      m.box([0.17, 0.2, 0.13], ROOM.amber, { bevel: 0.03 });
      m.cyl(0.05, 0.1, ROOM.coal, { at: [0, -0.14, 0], sides: 7 });

      for (const side of [-1, 1]) {
        m.box([0.03, 0.13, 0.05], ROOM.steel, { at: [side * 0.045, 0.16, 0] });
      }
    }),
  puff: () =>
    made(atlas, (m) => {
      m.ball(0.15, WHITE, { glow: 0.3, rings: 5, sides: 8, tint: 1 });
      m.ball(0.1, WHITE, {
        at: [0.12, 0.05, 0.03],
        glow: 0.3,
        rings: 4,
        sides: 7,
        tint: 1,
      });
    }),
  stool: () =>
    made(atlas, (m) => {
      m.cyl(0.24, 0.09, ROOM.amber, { at: [0, 0.29, 0], sides: 12 });
      m.cyl(0.035, 0.24, ROOM.steel, { at: [0, 0.14, 0], sides: 6 });
      m.cyl(0.19, 0.03, ROOM.coal, { at: [0, 0.02, 0], sides: 10 });
    }),
});
