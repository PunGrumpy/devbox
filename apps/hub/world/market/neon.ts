import type { MarketAtlas } from "@/world/market/atlas";
import { FONTS } from "@/world/market/fonts";
import type { Tarp, TarpId } from "@/world/market/palette";
import { both, channelsOf, cssOf, inkAt, mix } from "@/world/town/ink";
import type { Toned } from "@/world/town/mesher";
import { linesOf, sizeFor, write } from "@/world/town/pen";
import type { Pen } from "@/world/town/pen";
import type { Light } from "@/world/town/trade";

/** The light of a tube, for each colour a stall can have. */
export const TUBES = {
  blue: 0x4f_8b_ff,
  brown: 0xff_c9_8f,
  green: 0x2e_f0_a0,
  lime: 0xbf_f5_3a,
  orange: 0xff_a1_2b,
  sky: 0x2f_dd_ff,
  violet: 0xa0_78_ff,
  yellow: 0xff_e0_47,
} as const satisfies Record<TarpId, number>;

/** The tubes over what belongs to no machine. */
export const STREET = [0x2f_dd_ff, 0xa0_78_ff] as const;

const SHUTTER = 0x2c_35_55;
const SHUTTER_PALE = 0x36_41_66;

/** The stall of `id` once its shutter is down. */
export const shuttered = (id: TarpId) =>
  ({
    floor: both(0x5a_63_80, 0x2b_31_52),
    letters: TUBES[id],
    plain: SHUTTER_PALE,
    stripe: SHUTTER,
    tube: TUBES[id],
  }) satisfies Tarp;

const DUSK = 0x3a_44_66;
const DARK = 0x16_1a_33;
const LIT = 0.5;

const greyed = (ink: number) => {
  const [red, green, blue] = channelsOf(ink);
  const grey = Math.round(red * 0.3 + green * 0.59 + blue * 0.11);

  return grey * 65_793;
};

const wet = (ink: number, dark: number, by: number) =>
  mix(mix(ink, greyed(ink), 0.45), dark, by);

/** All that gives no light of its own, as it is on a street in the rain. */
export const inRain: Toned = (ink, { glow = 0, shine = 0 }) =>
  glow >= LIT || shine > 0
    ? ink
    : both(
        inkAt(wet(inkAt(ink, false), DUSK, 0.5), false),
        inkAt(wet(inkAt(ink, true), DARK, 0.58), false)
      );

/** What the lots and the road are paved with, wet. */
export const WET = {
  pavers: {
    alt: both(0x5d_66_8a, 0x24_29_4a),
    base: both(0x56_5f_82, 0x20_25_45),
    even: both(0x63_6c_90, 0x2a_30_55),
    joint: both(0x40_48_69, 0x14_18_30),
  },
  road: both(0x47_4e_6e, 0x18_1c_38),
};

export const NEON_LIGHT = {
  day: {
    ambient: 0.3,
    lamp: 1.1,
    rim: 0.3,
    rimInk: 0xb9_c8_ff,
    shadow: 0.45,
    sky: 0xc9_d4_ff,
    skyFrom: 0x8a_84_b8,
    skyPower: 2.2,
    spill: 0x6f_8d_ff,
    sun: 0xe0_e4_ff,
    sunPower: 1.7,
  },
  night: {
    ambient: 0.16,
    lamp: 2.6,
    rim: 0.75,
    rimInk: 0x7f_b4_ff,
    shadow: 0.8,
    sky: 0x8f_98_ff,
    skyFrom: 0x3a_2c_70,
    skyPower: 1.35,
    spill: 0x5f_7d_ff,
    sun: 0xc4_cc_ff,
    sunPower: 1.45,
  },
} as const satisfies Record<string, Light>;

const BACK = "#0c1026";

const glow = (
  pen: Pen,
  text: string,
  at: readonly [number, number],
  { font, ink, size }: { font: string; ink: number; size: number }
) => {
  const css = cssOf(ink);

  pen.save();
  pen.shadowColor = css;

  for (const blur of [size * 0.5, size * 0.22]) {
    pen.shadowBlur = blur;
    write(pen, text, at, {
      font,
      size,
      edge: { ink: css, wide: size * 0.1 },
      ink: css,
    });
  }

  pen.restore();
  write(pen, text, at, {
    font,
    size,
    ink: cssOf(mix(ink, 0xff_ff_ff, 0.82)),
  });
};

/** The signs of the market with their letters bent out of tubes that shine in `ink`. */
export const neonAtlas = (atlas: MarketAtlas, ink: number) => {
  const { cell } = atlas;

  return {
    ...atlas,
    card: (
      key,
      text,
      { font = FONTS.sign, high, size = high * 0.62, under, wide }
    ) =>
      cell(`neon:${key}:${text}:${ink}`, wide, high, (pen) => {
        const middle = high * (under === undefined ? 0.53 : 0.4);

        pen.fillStyle = BACK;
        pen.fillRect(0, 0, wide, high);
        glow(pen, text, [wide / 2, middle], {
          font,
          ink,
          size: sizeFor(pen, text, {
            font,
            most: size * 0.92,
            wide: wide - 44,
          }),
        });

        if (under !== undefined) {
          write(pen, under, [wide / 2, high * 0.79], {
            font,
            ink: cssOf(ink),
            size: sizeFor(pen, under, {
              font,
              most: high * 0.24,
              wide: wide - 30,
            }),
          });
        }
      }),
    gate: (text, isOwn) =>
      cell(`neon-gate:${text}`, 1080, 200, (pen, wide, high) => {
        const font = isOwn ? FONTS.brush : FONTS.sign;

        pen.fillStyle = BACK;
        pen.fillRect(0, 0, wide, high);
        glow(pen, text, [wide / 2, high * 0.53], {
          font,
          ink,
          size: sizeFor(pen, text, { font, most: 138, wide: wide - 130 }),
        });
      }),
    machine: (name, _, isLit) => {
      const lines = linesOf(name);
      const wide = lines.length > 1 || name.length > 10 ? 620 : 420;

      return cell(`neon-machine:${name}:${ink}:${isLit}`, wide, 140, (pen) => {
        const size = Math.min(
          ...lines.map((each) =>
            sizeFor(pen, each, {
              font: FONTS.sign,
              most: lines.length > 1 ? 54 : 88,
              wide: wide - 56,
            })
          )
        );

        pen.fillStyle = isLit ? BACK : "#2a2f45";
        pen.fillRect(0, 0, wide, 140);

        for (const [index, each] of lines.entries()) {
          const at = [
            wide / 2,
            70 + (index - (lines.length - 1) / 2) * size * 1.14,
          ] as const;

          if (isLit) {
            glow(pen, each, at, { font: FONTS.sign, ink, size });
          } else {
            write(pen, each, at, { font: FONTS.sign, ink: "#8f97b5", size });
          }
        }
      });
    },
  } satisfies MarketAtlas;
};
