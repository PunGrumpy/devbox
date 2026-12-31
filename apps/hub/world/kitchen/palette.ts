import { both } from "@/world/town/ink";
import type { Light } from "@/world/town/trade";

/**
 * The colours of the restaurant: the faded blue of old shutters rules, teak is warm, and brass and yellow
 * are the bright spots.
 */
export const HOUSE = {
  amber: 0xf4_b0_2c,
  blue: both(0x74_a4_bc, 0x54_88_a4),
  blueDark: both(0x48_78_94, 0x34_60_7c),
  blueDeep: both(0x2c_50_68, 0x1e_3a_50),
  bluePale: both(0xb4_d0_dc, 0x88_b0_c4),
  bone: 0xf4_ec_dc,
  brass: 0xe0_a4_38,
  char: 0x2a_2c_30,
  coal: 0x3c_40_46,
  cream: both(0xf0_e6_d0, 0xd0_c4_a8),
  curb: both(0xc8_c8_c0, 0x7c_84_88),
  floor: both(0xd4_cc_bc, 0x7c_7c_78),
  glaze: 0xf6_f4_ec,
  leaf: 0x6c_a0_4c,
  leafDark: 0x44_78_40,
  lit: 0xff_dc_94,
  marble: 0xf2_f0_ec,
  path: both(0xc0_c0_b8, 0x6c_72_74),
  road: both(0x98_9c_a0, 0x3a_42_4a),
  roof: both(0xa8_84_60, 0x74_58_40),
  steel: 0xc0_ca_d0,
  steelDark: 0x80_8c_96,
  teak: 0xb4_7c_44,
  teakDark: 0x84_56_30,
  teakPale: 0xd8_a4_68,
  wall: both(0xc4_dc_e2, 0x68_94_a8),
  wallDark: both(0xa4_c4_d0, 0x50_7c_90),
  white: 0xff_ff_ff,
};

/** What the plate of a machine and the mat under it can be done in. */
export const PLATES = {
  bottle: 0x34_8c_5c,
  cobalt: 0x34_68_c4,
  indigo: 0x58_54_a8,
  moss: 0x84_94_38,
  plum: 0x90_60_b4,
  sea: 0x20_94_a0,
  tamarind: 0xa8_70_3c,
  turmeric: 0xd4_94_1c,
} as const satisfies Record<string, number>;

/** The ids of those, in the order that a person picks from. */
export const PLATE_IDS = [
  "turmeric",
  "bottle",
  "cobalt",
  "plum",
  "tamarind",
  "sea",
  "moss",
  "indigo",
] as const satisfies readonly (keyof typeof PLATES)[];

/** From where the one light with a shadow comes. */
export const SUN = [-6.4, 11, 6.2] as const;

export const LIGHT = {
  day: {
    ambient: 0.45,
    lamp: 0,
    rim: 0,
    rimInk: 0xff_ff_ff,
    shadow: 0.6,
    sky: 0xf4_f6_f8,
    skyFrom: 0xdc_cc_b0,
    skyPower: 1.9,
    sun: 0xff_f2_dc,
    sunPower: 2.5,
  },
  night: {
    ambient: 0.32,
    lamp: 0.8,
    rim: 0.24,
    rimInk: 0xff_e6_c4,
    shadow: 0.7,
    sky: 0xd8_e0_e8,
    skyFrom: 0x6c_60_4c,
    skyPower: 1.2,
    sun: 0xff_f0_dc,
    sunPower: 2.1,
  },
} as const satisfies Record<string, Light>;
