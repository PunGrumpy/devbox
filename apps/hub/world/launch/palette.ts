import { both } from "@/world/town/ink";
import type { Light } from "@/world/town/trade";

/**
 * The colours of the launch site: pale concrete and steel that rule, navy for what is dark, warm sand, and
 * one spot of orange for the tower and for the cases that go up.
 */
export const PORT = {
  amber: 0xff_c2_4a,
  asphalt: both(0x6e_78_80, 0x3c_46_54),
  bone: 0xf4_ef_e2,
  coal: 0x1f_29_35,
  concrete: both(0x9c_a4_a6, 0x56_62_74),
  dirt: both(0x9a_74_52, 0x5a_4a_44),
  dirtDark: both(0x74_56_42, 0x42_38_38),
  glass: both(0xc4_e8_ee, 0xa4_dc_ea),
  leaf: 0x5c_a4_5c,
  lit: 0xff_e6_b4,
  navy: both(0x35_4a_63, 0x26_38_50),
  navyDark: both(0x24_35_4a, 0x18_25_38),
  orange: both(0xf0_86_2c, 0xe8_7c_28),
  orangeDark: both(0xc0_66_20, 0xa4_56_20),
  sand: both(0xe0_c4_90, 0xa4_90_72),
  sandDark: both(0xc8_a8_74, 0x84_72_5c),
  screen: 0x10_1a_26,
  sea: both(0x4c_a0_b0, 0x24_58_6c),
  seaDark: both(0x2f_7c_90, 0x16_3e_52),
  smoke: both(0xb2_ba_be, 0xe8_ee_f6),
  steel: both(0xb4_be_c6, 0x94_a2_b2),
  steelDark: both(0x74_82_90, 0x54_62_74),
  suit: 0xf6_f4_ee,
  wall: both(0xd6_d6_d0, 0x8c_98_a8),
  wallDark: both(0xbc_b8_ac, 0x70_7c_8e),
  white: 0xff_ff_ff,
};

/** What the sign and the ground of a machine can be done in. */
export const BAYS = {
  azure: 0x2f_88_d8,
  green: 0x4a_a0_5a,
  indigo: 0x50_60_c4,
  olive: 0x8a_98_38,
  plum: 0x9c_58_b0,
  teal: 0x1c_9c_9a,
  violet: 0x84_68_d0,
  yellow: 0xd4_a4_20,
} as const satisfies Record<string, number>;

export type BayId = keyof typeof BAYS;

/** The ids of those colours, in the order that a person picks from. */
export const BAY_IDS = [
  "azure",
  "green",
  "violet",
  "yellow",
  "teal",
  "indigo",
  "olive",
  "plum",
] as const satisfies readonly BayId[];

/** From where the one light with a shadow comes, by day and by night. */
export const SUN = [-6.8, 10.4, 5.6] as const;

export const LIGHT = {
  day: {
    ambient: 0.42,
    lamp: 0,
    rim: 0,
    rimInk: 0xff_ff_ff,
    shadow: 0.62,
    sky: 0xee_f6_ff,
    skyFrom: 0xe0_cc_ac,
    skyPower: 1.85,
    sun: 0xff_f2_dc,
    sunPower: 2.6,
  },
  night: {
    ambient: 0.26,
    lamp: 1.15,
    rim: 0.34,
    rimInk: 0xd4_e6_ff,
    shadow: 0.74,
    sky: 0xb8_cc_ec,
    skyFrom: 0x50_58_70,
    skyPower: 0.86,
    sun: 0xe4_ee_ff,
    sunPower: 1.6,
  },
} as const satisfies Record<string, Light>;
