import { both } from "@/world/town/ink";
import type { Light } from "@/world/town/trade";

/** What the corner of a machine is done in. */
export interface Suite {
  readonly blind: number;
  readonly floor: number;
  /** The joints in its carpet. */
  readonly joint: number;
  readonly wall: number;
}

/**
 * The colours of the headquarters: a deep petrol that rules, teak, and two accents, marigold and aqua. Its
 * stone is lighter by day.
 */
export const HOUSE = {
  aqua: 0x4f_d0_cc,
  brass: 0xe0_ac_4c,
  coal: 0x20_2c_34,
  coffee: 0x5c_3c_28,
  cream: 0xfa_f1_de,
  deck: both(0xd8_9c_62, 0xa8_74_4c),
  floor: both(0x35_66_6e, 0x1f_48_54),
  frame: both(0x24_46_50, 0x14_30_3a),
  glass: both(0xbf_e6_ee, 0x7f_c4_e0),
  leaf: 0x4f_9a_52,
  leafDark: 0x2f_74_4a,
  leafPale: 0x8c_c4_62,
  lit: 0xff_dc_9a,
  marigold: 0xff_b3_26,
  oak: 0xc8_8a_52,
  oakDark: 0x8c_5a_36,
  oakPale: 0xe6_b8_80,
  paper: 0xfd_fa_f2,
  pot: 0xe8_dc_c8,
  sky: 0x4a_9c_dc,
  slate: 0x4a_5c_68,
  steel: 0xb4_c4_cc,
  stone: both(0x2c_56_60, 0x16_36_42),
  stoneDark: both(0x20_42_4c, 0x0e_26_30),
  teal: 0x2f_a0_98,
  white: 0xff_ff_ff,
  yellow: 0xff_c8_38,
};

/** What a corner can be done in. */
export const SUITES = {
  copper: {
    blind: 0xd8_96_50,
    floor: 0xc0_80_46,
    joint: 0xd2_98_62,
    wall: 0xf2_d8_ba,
  },
  lagoon: {
    blind: 0x3c_b0_a6,
    floor: 0x2a_90_8a,
    joint: 0x46_a8_a0,
    wall: 0xb4_e0_d8,
  },
  leaf: {
    blind: 0x86_c0_5e,
    floor: 0x68_a2_4c,
    joint: 0x82_b8_64,
    wall: 0xd6_ea_c0,
  },
  marigold: {
    blind: 0xf4_bc_40,
    floor: 0xdc_a0_34,
    joint: 0xec_b8_54,
    wall: 0xf8_e4_b0,
  },
  mint: {
    blind: 0x90_dc_bc,
    floor: 0x74_c2_a0,
    joint: 0x90_d4_b4,
    wall: 0xd8_f2_e6,
  },
  navy: {
    blind: 0x54_6a_ae,
    floor: 0x3e_52_90,
    joint: 0x56_6a_a8,
    wall: 0xc0_cc_ea,
  },
  sky: {
    blind: 0x62_aa_e6,
    floor: 0x46_8e_d0,
    joint: 0x60_a4_e2,
    wall: 0xc6_e0_f6,
  },
  violet: {
    blind: 0x96_80_dc,
    floor: 0x78_62_c2,
    joint: 0x8e_7a_d4,
    wall: 0xda_d0_f6,
  },
} as const satisfies Record<string, Suite>;

export type SuiteId = keyof typeof SUITES;

/** The ids of the suites, in the order that a person picks from. */
export const SUITE_IDS = [
  "sky",
  "leaf",
  "violet",
  "copper",
  "mint",
  "navy",
  "lagoon",
  "marigold",
] as const satisfies readonly SuiteId[];

/** From where the one light with a shadow comes, by day and by night. */
export const SUN = [-7.2, 11, 6.4] as const;

export const LIGHT = {
  day: {
    ambient: 0.3,
    lamp: 0.12,
    rim: 0.1,
    rimInk: 0xff_ff_ff,
    shadow: 0.78,
    sky: 0xe2_f0_ff,
    skyFrom: 0xe0_c4_a0,
    skyPower: 2,
    spill: 0xff_e4_b4,
    sun: 0xff_f0_d4,
    sunPower: 2.9,
  },
  night: {
    ambient: 0.14,
    lamp: 2.3,
    rim: 0.55,
    rimInk: 0xff_d2_96,
    shadow: 0.88,
    sky: 0x8c_b4_e4,
    skyFrom: 0x2c_4a_5c,
    skyPower: 1.1,
    spill: 0xff_c8_7c,
    sun: 0xb8_d4_ff,
    sunPower: 1.35,
  },
} as const satisfies Record<string, Light>;
