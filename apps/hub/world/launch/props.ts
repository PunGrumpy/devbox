import type { Vec3 } from "@/world/engine/types";
import type { PortAtlas } from "@/world/launch/atlas";
import { PORT } from "@/world/launch/palette";
import { ALARM, both, shade } from "@/world/town/ink";
import { createMesher } from "@/world/town/mesher";
import type { Mesher } from "@/world/town/mesher";

const { PI } = Math;
const SACK = both(0xc8_b0_80, 0xa0_8c_6c);

const made = (atlas: PortAtlas, make: (m: Mesher) => void) => {
  const m = createMesher(atlas.white);

  make(m);

  return m.build();
};

/** A piece of work: a hard case for something that goes up, with its label between two broad ends. */
export const parcelGeometry = (atlas: PortAtlas) =>
  made(atlas, (m) => {
    m.box([0.62, 0.262, 0.322], PORT.orangeDark, { at: [0, 0.131, 0] });
    m.box([0.6, 0.06, 0.4], PORT.navy, { at: [0, 0.03, 0] });

    for (const side of [-1, 1]) {
      m.box([0.21, 0.35, 0.44], PORT.orange, {
        at: [side * 0.27, 0.175, 0],
        bevel: 0.03,
      });
      m.box([0.06, 0.36, 0.45], PORT.navy, { at: [side * 0.24, 0.177, 0] });
    }
  });

/** The sign somebody holds up who waits for a person: it stands on its point, on a stick. */
export const askGeometry = (atlas: PortAtlas) =>
  made(atlas, (m) => {
    const plate = (size: number, z: number, ink: number, shine: number) => {
      m.box([size, size, 0.05], ink, {
        shine,
        at: [0, 0.8, z],
        bevel: 0.02,
        turn: [0, 0, PI / 4],
      });
    };

    plate(0.86, 0, ALARM.signal, 0.6);
    plate(0.84, 0.03, PORT.white, 0.7);
    plate(0.74, 0.05, ALARM.signal, 0.9);
    m.sign(0.48, 0.64, atlas.picture("ask"), {
      at: [0, 0.8, 0.079],
      shine: 0.9,
    });
    m.box([0.1, 0.5, 0.07], PORT.bone, { at: [0, 0.06, -0.01] });
  });

/** The sandbags that whoever failed sits behind. */
export const brokeGeometry = (atlas: PortAtlas) =>
  made(atlas, (m) => {
    for (const [x, y, z, turn, by] of [
      [-0.42, 0.09, 0, 0.1, 1],
      [0, 0.09, 0.05, -0.06, 0.93],
      [0.42, 0.09, 0, -0.14, 1.03],
      [-0.21, 0.25, 0.01, 0.05, 1.06],
      [0.22, 0.25, 0.02, -0.08, 0.98],
    ] as const) {
      m.ball(1, shade(SACK, by), {
        at: [x, y, z],
        rings: 5,
        scale: [0.25, 0.105, 0.17],
        sides: 9,
        turn: [0, turn, 0],
      });
    }
  });

/** What failed: a small engine on its test stand, with a cross on a board. */
export const tornGeometry = (atlas: PortAtlas) =>
  made(atlas, (m) => {
    m.box([0.62, 0.08, 0.5], PORT.steelDark, { at: [0, 0.04, 0] });

    for (const side of [-1, 1]) {
      m.box([0.08, 0.72, 0.1], PORT.navy, { at: [side * 0.27, 0.42, 0] });
    }

    m.box([0.62, 0.09, 0.14], PORT.navy, { at: [0, 0.76, 0] });
    m.lathe(
      [
        [0.24, 0.14],
        [0.17, 0.32],
        [0.09, 0.48],
        [0.13, 0.54],
        [0.13, 0.74],
      ],
      11,
      PORT.steel,
      { isOpen: true, paint: (up) => (up < 0.3 ? PORT.coal : PORT.steel) }
    );
    m.box([0.5, 0.5, 0.05], PORT.white, {
      at: [0, 1.06, 0.02],
      bevel: 0.015,
      shine: 0.5,
    });
    m.sign(0.42, 0.42, atlas.picture("broke"), {
      at: [0, 1.06, 0.05],
      shine: 0.85,
    });
  });

/** The step that somebody stands on who wants to be seen. */
export const crateGeometry = (atlas: PortAtlas) =>
  made(atlas, (m) => {
    m.box([0.72, 0.31, 0.54], PORT.navy, { at: [0, 0.155, 0], bevel: 0.02 });
    m.box([0.74, 0.06, 0.56], PORT.steel, { at: [0, 0.285, 0], bevel: 0.015 });

    for (let at = 0; at < 4; at += 1) {
      const x = -0.27 + at * 0.18;

      m.face(
        [
          [x - 0.06, 0.05, 0.273],
          [x + 0.02, 0.05, 0.273],
          [x + 0.08, 0.23, 0.273],
          [x, 0.23, 0.273],
        ],
        PORT.amber
      );
    }
  });

/** Which things are drawn without a shadow, since nobody would miss it. */
export const SLIGHT = new Set([
  "broken",
  "crates",
  "puff",
  "roller",
  "spark",
  "torch",
  "torn",
  "wrench",
]);

/** What only the crew have about them, by the names their poses use. */
export const moreThings = (atlas: PortAtlas) => ({
  puff: () =>
    made(atlas, (m) => {
      m.ball(1, both(0xd8_dc_e0, 0x98_a4_b4), {
        isFlat: true,
        rings: 4,
        sides: 7,
      });
    }),
  roller: () =>
    made(atlas, (m) => {
      m.bar([0, 0, 0], [0, 0.34, 0], 0.03, PORT.navy);
      m.bar([0, 0.34, 0], [0.16, 0.4, 0], 0.02, PORT.steel);
      m.cyl(0.075, 0.32, PORT.white, {
        at: [0, 0.46, 0],
        sides: 9,
        tint: 1,
        turn: [0, 0, PI / 2],
      });
    }),
  spark: () =>
    made(atlas, (m) => {
      for (const turn of [0, PI / 3, (PI * 2) / 3]) {
        for (const side of [0, PI]) {
          m.group({ turn: [0, side, turn] }, () => {
            m.face(
              [
                [-0.5, 0, 0],
                [0, -0.09, 0],
                [0.5, 0, 0],
                [0, 0.09, 0],
              ] satisfies Vec3[],
              0xe8_f6_ff,
              { shine: 1 }
            );
          });
        }
      }
    }),
  torch: () =>
    made(atlas, (m) => {
      m.bar([0, 0, 0], [0, 0.24, 0], 0.045, PORT.navy);
      m.bar([0, 0.24, 0], [0, 0.42, 0.08], 0.03, PORT.amber, { end: 0.018 });
    }),
  wrench: () =>
    made(atlas, (m) => {
      m.bar([0, -0.05, 0], [0, 0.36, 0], 0.038, PORT.steelDark);
      m.lathe(
        [
          [0.05, -0.03],
          [0.12, -0.03],
          [0.12, 0.03],
          [0.05, 0.03],
        ],
        8,
        PORT.steelDark,
        { arc: 4.7, at: [0, 0.45, 0], isFlat: true, turn: [PI / 2, 0, 0] }
      );
    }),
});
