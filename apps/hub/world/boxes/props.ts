import type { BoxAtlas } from "@/world/boxes/atlas";
import { WORKS } from "@/world/boxes/palette";
import { ALARM } from "@/world/town/ink";
import { createMesher } from "@/world/town/mesher";
import type { Mesher } from "@/world/town/mesher";

const { PI } = Math;

const made = (atlas: BoxAtlas, make: (m: Mesher) => void) => {
  const m = createMesher(atlas.white);

  make(m);

  return m.build();
};

/** A piece of work: a white box with a ribbon round it. */
export const parcelGeometry = (atlas: BoxAtlas) =>
  made(atlas, (m) => {
    m.box([0.42, 0.26, 0.32], WORKS.paper, {
      at: [0, 0.13, 0],
      bevel: 0.025,
    });
    m.box([0.06, 0.268, 0.328], WORKS.blue, { at: [-0.13, 0.131, 0] });
    m.box([0.428, 0.266, 0.04], WORKS.blue, { at: [0, 0.131, -0.11] });

    for (const side of [-1, 1]) {
      m.box([0.1, 0.05, 0.06], WORKS.blue, {
        at: [-0.13 + side * 0.055, 0.29, -0.11],
        turn: [0, 0, side * -0.45],
      });
    }
  });

/** The card somebody holds up who waits for a person: what it would say, on a stick. */
export const askGeometry = (atlas: BoxAtlas) =>
  made(atlas, (m) => {
    m.box([1.04, 0.9, 0.09], ALARM.signal, {
      at: [0, 0.76, 0],
      bevel: 0.035,
      shine: 0.6,
    });
    m.sign(0.94, 0.81, atlas.ask(), { at: [0, 0.76, 0.05], shine: 0.8 });
    m.face(
      [
        [-0.2, 0.33, 0.03],
        [0.02, 0.33, 0.03],
        [-0.22, 0.1, 0.03],
      ]
        .map(([x = 0, y = 0, z = 0]) => [x, y, z] as const)
        .toReversed(),
      ALARM.signal,
      { shine: 0.6 }
    );

    for (const x of [-0.34, 0.34]) {
      m.bar([x, -0.1, -0.02], [x, 0.34, -0.02], 0.026, WORKS.kraftPale);
    }
  });

const TURNS = 6;

/** What sprang out of a box that broke, with the cross on the end of it. */
export const brokeGeometry = (atlas: BoxAtlas) =>
  made(atlas, (m) => {
    for (let index = 0; index < TURNS * 2; index += 1) {
      const side = index % 2 === 0 ? 1 : -1;

      m.bar(
        [-side * 0.1, (index * 0.62) / (TURNS * 2), 0],
        [side * 0.1, ((index + 1) * 0.62) / (TURNS * 2), 0],
        0.022,
        WORKS.steel,
        { sides: 4 }
      );
    }

    m.group({ at: [0, 1.02, 0.02], turn: [0, 0, PI / 4] }, () => {
      m.box([0.68, 0.68, 0.08], ALARM.failed, { bevel: 0.03, shine: 0.5 });
      m.sign(0.6, 0.6, atlas.broke(), { at: [0, 0, 0.045], shine: 0.6 });
    });
  });

/** A box that came apart, with what was in it on the floor. */
export const tornGeometry = (atlas: BoxAtlas) =>
  made(atlas, (m) => {
    m.box([0.44, 0.05, 0.36], WORKS.kraftDeep, {
      at: [0, 0.03, 0],
      turn: [0, 0.3, 0],
    });

    for (let index = 0; index < 4; index += 1) {
      m.group({ turn: [0, 0.3 + (index * PI) / 2, 0] }, () => {
        m.box([0.36, 0.028, 0.24], WORKS.kraft, {
          at: [0, 0.07, 0.29],
          top: WORKS.kraftPale,
          turn: [-0.35 - (index % 2) * 0.3, 0, 0.08],
        });
      });
    }

    for (const [x, z, ink] of [
      [-0.3, 0.4, WORKS.mint],
      [0.32, 0.36, WORKS.yellow],
      [0.08, 0.56, WORKS.blue],
      [0.02, 0.02, WORKS.paper],
    ] as const) {
      m.box([0.13, 0.13, 0.13], ink, {
        at: [x, 0.08, z],
        turn: [0.4, x * 9, 0.3],
      });
    }
  });

/** An upturned box, to stand on and be seen. */
export const crateGeometry = (atlas: BoxAtlas) =>
  made(atlas, (m) => {
    m.box([0.74, 0.31, 0.6], WORKS.kraft, {
      at: [0, 0.16, 0],
      bevel: 0.025,
      top: WORKS.kraftPale,
    });
    m.box([0.13, 0.318, 0.608], WORKS.tape, { at: [0.12, 0.161, 0] });
  });
