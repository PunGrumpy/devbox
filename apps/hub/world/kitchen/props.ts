import type { HouseAtlas } from "@/world/kitchen/atlas";
import { HOUSE } from "@/world/kitchen/palette";
import { ALARM, both, shade } from "@/world/town/ink";
import { createMesher } from "@/world/town/mesher";
import type { Mesher } from "@/world/town/mesher";

const { PI } = Math;
const FACING = [PI / 2, 0, 0] as const;
const TEA = 0xf0_9c_44;

const made = (atlas: HouseAtlas, make: (m: Mesher) => void) => {
  const m = createMesher(atlas.white);

  make(m);

  return m.build();
};

/** A piece of work: a food carrier of three tins in a frame with a handle, and its label on the lid and before it. */
export const parcelGeometry = (atlas: HouseAtlas) =>
  made(atlas, (m) => {
    const oval = [1.5, 1, 1] as const;

    for (const [at, ink] of [HOUSE.amber, HOUSE.bone, HOUSE.amber].entries()) {
      const y = 0.012 + at * 0.082;

      m.lathe(
        [
          [0.146, 0],
          [0.156, 0.014],
          [0.156, 0.06],
        ],
        16,
        ink,
        { at: [0, y, 0], isOpen: true, scale: oval }
      );
      m.lathe(
        [
          [0.163, 0.058],
          [0.163, 0.08],
          [0.15, 0.082],
        ],
        16,
        HOUSE.blueDark,
        { at: [0, y, 0], isOpen: true, scale: oval }
      );
    }

    m.lathe(
      [
        [0.16, 0],
        [0.15, 0.012],
        [0, 0.014],
      ],
      16,
      HOUSE.amber,
      { at: [0, 0.248, 0], isOpen: true, scale: oval }
    );
    m.box([0.21, 0.21, 0.02], HOUSE.white, { at: [0.03, 0.13, 0.152] });

    for (const side of [-1, 1]) {
      m.box([0.03, 0.4, 0.07], HOUSE.blueDeep, { at: [side * 0.255, 0.2, 0] });
    }

    m.box([0.54, 0.035, 0.07], HOUSE.blueDeep, { at: [0, 0.4, 0] });
    m.cyl(0.036, 0.26, HOUSE.teak, {
      at: [0, 0.41, 0],
      sides: 8,
      turn: [0, 0, PI / 2],
    });
  });

/** The tray that somebody holds up who waits for a person. */
export const askGeometry = (atlas: HouseAtlas) =>
  made(atlas, (m) => {
    const disc = (r: number, z: number, ink: number, shine: number) => {
      m.cyl(r, 0.05, ink, { shine, at: [0, 0.74, z], sides: 26, turn: FACING });
    };

    disc(0.52, 0, ALARM.signal, 0.6);
    disc(0.47, 0.02, HOUSE.white, 0.7);
    disc(0.42, 0.035, ALARM.signal, 0.9);
    m.sign(0.52, 0.7, atlas.picture("ask"), {
      at: [0, 0.74, 0.068],
      shine: 0.9,
    });
  });

/** The lid of a large pot, which whoever failed has before it for a shield. */
export const brokeGeometry = (atlas: HouseAtlas) =>
  made(atlas, (m) => {
    m.lathe(
      [
        [0.44, 0],
        [0.46, 0.02],
        [0.43, 0.05],
        [0.3, 0.09],
      ],
      24,
      HOUSE.steel,
      { at: [0, 0.46, 0], turn: FACING }
    );
    m.cyl(0.37, 0.03, HOUSE.white, {
      at: [0, 0.46, 0.085],
      shine: 0.5,
      sides: 22,
      turn: FACING,
    });
    m.sign(0.46, 0.46, atlas.picture("broke"), {
      at: [0, 0.46, 0.104],
      shine: 0.85,
    });
  });

/** What failed: a pan that is black through and through, on a small stove of its own. */
export const tornGeometry = (atlas: HouseAtlas) =>
  made(atlas, (m) => {
    m.box([0.62, 0.2, 0.46], HOUSE.blueDeep, { at: [0, 0.1, 0], bevel: 0.03 });
    m.box([0.64, 0.03, 0.48], HOUSE.steel, { at: [0, 0.2, 0], bevel: 0.01 });
    m.cyl(0.07, 0.04, HOUSE.amber, {
      at: [0.2, 0.1, 0.24],
      sides: 9,
      turn: FACING,
    });
    m.cyl(0.17, 0.08, HOUSE.char, { at: [-0.04, 0.25, 0], sides: 12 });
    m.lathe(
      [
        [0.24, 0],
        [0.36, 0.13],
        [0.33, 0.13],
        [0.22, 0.05],
        [0, 0.05],
      ],
      18,
      HOUSE.char,
      { at: [-0.04, 0.29, 0], isOpen: true }
    );
    m.bar([0.28, 0.41, 0.06], [0.72, 0.52, 0.16], 0.04, HOUSE.teakDark, {
      end: 0.05,
    });

    for (const [x, z, r] of [
      [-0.12, 0.04, 0.12],
      [0.06, -0.06, 0.1],
      [0.04, 0.12, 0.08],
    ] as const) {
      m.ball(r, 0x18_18_1c, {
        at: [x, 0.36, z],
        isFlat: true,
        rings: 3,
        sides: 6,
      });
    }
  });

/** The crate that somebody stands on who wants to be seen. */
export const crateGeometry = (atlas: HouseAtlas) =>
  made(atlas, (m) => {
    m.box([0.74, 0.31, 0.56], HOUSE.amber, { at: [0, 0.155, 0], bevel: 0.02 });
    m.box([0.76, 0.05, 0.58], shade(HOUSE.amber, 0.84), { at: [0, 0.29, 0] });
    m.box([0.76, 0.05, 0.58], shade(HOUSE.amber, 0.84), { at: [0, 0.03, 0] });

    for (const x of [-0.24, 0, 0.24]) {
      m.box([0.17, 0.13, 0.01], HOUSE.teakDark, { at: [x, 0.16, 0.281] });
    }

    for (const z of [-0.13, 0.13]) {
      m.box([0.01, 0.13, 0.18], HOUSE.teakDark, { at: [0.371, 0.16, z] });
    }
  });

/** Which things are drawn without a shadow, since nobody would miss it. */
export const SLIGHT = new Set([
  "broken",
  "cleaver",
  "crates",
  "fan",
  "glass",
  "ladle",
  "mug",
  "pestle",
  "puff",
  "spatula",
  "stream",
  "torn",
]);

/** What only the crew have about them, by the names their poses use. */
export const moreThings = (atlas: HouseAtlas) => ({
  cleaver: () =>
    made(atlas, (m) => {
      m.bar([0, 0, -0.16], [0, 0, 0.04], 0.035, HOUSE.teakDark);
      m.box([0.025, 0.17, 0.3], HOUSE.steel, { at: [0, -0.04, 0.18] });
    }),
  fan: () =>
    made(atlas, (m) => {
      m.bar([0, -0.05, 0], [0, 0.2, 0], 0.026, HOUSE.teakDark);
      m.ball(1, 0xe4_b8_68, {
        at: [0, 0.38, 0],
        isFlat: true,
        rings: 5,
        scale: [0.24, 0.22, 0.02],
        sides: 12,
      });
      m.ball(1, HOUSE.blueDark, {
        at: [0, 0.38, 0],
        rings: 4,
        scale: [0.12, 0.11, 0.028],
        sides: 10,
      });
    }),
  glass: () =>
    made(atlas, (m) => {
      m.cyl(0.095, 0.26, TEA, { at: [0, 0.13, 0], end: 0.115, sides: 11 });
      m.cyl(0.118, 0.07, 0xfc_ee_d4, { at: [0, 0.25, 0], sides: 11 });
      m.bar([0.02, 0.26, 0], [0.09, 0.46, 0.02], 0.018, HOUSE.blueDark);
    }),
  ladle: () =>
    made(atlas, (m) => {
      m.bar([0, 0.02, 0], [0, 0.62, 0.02], 0.026, HOUSE.steelDark);
      m.lathe(
        [
          [0, -0.07],
          [0.09, -0.05],
          [0.13, 0.03],
        ],
        10,
        HOUSE.steel,
        { at: [0, 0, 0.09] }
      );
    }),
  mug: () =>
    made(atlas, (m) => {
      m.cyl(0.13, 0.24, HOUSE.steel, { at: [0, 0, 0], end: 0.15, sides: 11 });
      m.cyl(0.135, 0.02, TEA, { at: [0, 0.115, 0], sides: 10 });
      m.box([0.03, 0.16, 0.1], HOUSE.steelDark, { at: [0, 0, -0.18] });
    }),
  pestle: () =>
    made(atlas, (m) => {
      m.cyl(0.075, 0.2, HOUSE.teakDark, { at: [0, 0.1, 0], sides: 9 });
      m.cyl(0.05, 0.5, HOUSE.teak, { at: [0, 0.42, 0], end: 0.06, sides: 9 });
    }),
  puff: () =>
    made(atlas, (m) => {
      m.ball(1, both(0x8c_90_94, 0x9c_a4_a8), {
        isFlat: true,
        rings: 4,
        sides: 7,
      });
    }),
  spatula: () =>
    made(atlas, (m) => {
      m.bar([0, 0.1, 0], [0, 0.6, 0], 0.026, HOUSE.teak);
      m.box([0.15, 0.2, 0.02], HOUSE.steel, { at: [0, 0, 0] });
    }),
  stream: () =>
    made(atlas, (m) => {
      m.cyl(0.04, 1, TEA, { sides: 7 });
    }),
});
