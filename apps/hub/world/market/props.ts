import type { MarketAtlas } from "@/world/market/atlas";
import { MARKET } from "@/world/market/palette";
import { ALARM, shade } from "@/world/town/ink";
import { createMesher } from "@/world/town/mesher";
import type { Mesher } from "@/world/town/mesher";

const { PI } = Math;

const made = (atlas: MarketAtlas, make: (m: Mesher) => void) => {
  const m = createMesher(atlas.white);

  make(m);

  return m.build();
};

/** A box of work, tied with green string. */
export const parcelGeometry = (atlas: MarketAtlas) =>
  made(atlas, (m) => {
    m.box([0.42, 0.26, 0.32], MARKET.kraft, {
      at: [0, 0.13, 0],
      bevel: 0.03,
      top: 0xdc_ae_74,
    });
    m.box([0.43, 0.268, 0.025], 0x4f_a3_5a, { at: [-0.11, 0.131, 0] });
    m.box([0.025, 0.268, 0.33], 0x4f_a3_5a, { at: [-0.11, 0.131, 0] });
    m.box([0.03, 0.27, 0.332], 0xe9_d2_5a, { at: [0.155, 0.131, 0] });
  });

/** The sign somebody holds up who waits for a person. */
export const askGeometry = (atlas: MarketAtlas) =>
  made(atlas, (m) => {
    m.box([1.12, 0.98, 0.1], 0xff_f3_d6, {
      at: [0, 0.74, 0],
      bevel: 0.04,
      shine: 0.55,
    });
    m.sign(1, 0.862, atlas.ask(), { at: [0, 0.74, 0.056], shine: 0.8 });

    for (const x of [-0.36, 0.36]) {
      m.bar([x, -0.1, -0.02], [x, 0.3, -0.02], 0.028, 0xf0_ea_d8);
    }
  });

/** The crossed sign beside somebody whose work failed. It stands on a corner, so its outline is another. */
export const brokeGeometry = (atlas: MarketAtlas) =>
  made(atlas, (m) => {
    m.bar([0, 0, 0], [0, 0.72, 0], 0.028, 0x6b_6f_86);
    m.group({ at: [0, 1.02, 0.02], turn: [0, 0, PI / 4] }, () => {
      m.box([0.66, 0.66, 0.07], ALARM.failed, { bevel: 0.03, shine: 0.5 });
      m.sign(0.6, 0.6, atlas.broke(), { at: [0, 0, 0.04], shine: 0.6 });
    });
  });

const FLAP = [
  [-0.17, 0.03, 0.18],
  [0.17, 0.03, 0.18],
  [0.12, 0.2, 0.36],
  [0.02, 0.14, 0.33],
  [-0.1, 0.24, 0.35],
] as const;

/** A parcel that broke, with its papers on the floor. */
export const tornGeometry = (atlas: MarketAtlas) =>
  made(atlas, (m) => {
    const dark = 0xa8_74_42;

    m.box([0.46, 0.05, 0.36], dark, { at: [0, 0.03, 0], turn: [0, 0.3, 0] });

    for (let index = 0; index < 4; index += 1) {
      m.group({ turn: [0, 0.3 + (index * PI) / 2, 0] }, () => {
        m.face(FLAP, index % 2 === 0 ? 0xb9_82_4a : MARKET.kraft);
        m.group({ at: [0, -0.002, 0] }, () => {
          m.face(FLAP.toReversed(), 0x8f_5f_36);
        });
      });
    }

    for (const [x, z, turn, y] of [
      [-0.28, 0.42, 0.4, 0.012],
      [0.34, 0.36, -0.5, 0.016],
      [0.1, 0.62, 1.1, 0.02],
      [0.02, 0.02, 0.2, 0.09],
    ] as const) {
      m.box([0.24, 0.012, 0.3], MARKET.paper, {
        at: [x, y, z],
        turn: [0.05, turn, 0.06],
      });
    }
  });

/** An upturned bottle crate, which is what one stands on to be seen in a market. */
export const crateGeometry = (atlas: MarketAtlas) =>
  made(atlas, (m) => {
    const ink = 0xff_c6_2e;

    m.box([0.74, 0.05, 0.6], ink, {
      at: [0, 0.29, 0],
      bevel: 0.02,
      top: 0xff_d8_60,
    });

    for (const y of [0.05, 0.17]) {
      for (const side of [-1, 1]) {
        m.box([0.72, 0.07, 0.05], shade(ink, 0.86), {
          at: [0, y, side * 0.27],
        });
        m.box([0.05, 0.07, 0.56], shade(ink, 0.76), {
          at: [side * 0.335, y, 0],
        });
      }
    }

    for (const x of [-0.335, 0, 0.335]) {
      for (const z of [-0.27, 0.27]) {
        m.box([0.06, 0.27, 0.055], shade(ink, 0.92), { at: [x, 0.135, z] });
      }
    }

    m.box([0.6, 0.2, 0.46], 0x7a_54_10, { at: [0, 0.13, 0] });
  });
