import { both } from "@/world/town/ink";
import type { Light } from "@/world/town/trade";

/**
 * The colours of the headquarters: a deep petrol that rules, oak, and two small bright spots, marigold
 * for what leaves and aqua for what is looked at.
 */
export const HOUSE = {
  aqua: 0x5c_d8_d2,
  bark: 0x7a_54_3a,
  coal: 0x2a_36_3e,
  cream: 0xf4_ec_dc,
  floor: both(0xc0_c8_c0, 0x68_78_72),
  glass: both(0xbf_e6_ee, 0x9c_d4_e0),
  leaf: 0x5c_9c_5c,
  leafDark: 0x42_80_52,
  lit: 0xff_dc_9a,
  marigold: 0xff_b3_26,
  oak: both(0xd0_98_60, 0xcc_86_46),
  oakDark: 0x94_64_3c,
  oakPale: both(0xf2_cc_98, 0xf0_ba_78),
  paper: 0xfd_fa_f2,
  petrol: both(0x3e_74_7a, 0x2c_58_60),
  petrolDark: both(0x2a_54_5c, 0x1b_3a_42),
  petrolPale: both(0x8c_b4_b4, 0x4a_7c_80),
  pot: 0xe2_d4_be,
  slate: 0x5a_6c_76,
  steel: 0xb4_c4_cc,
  wall: both(0xe6_e2_d4, 0x9a_a6_a2),
  white: 0xff_ff_ff,
};

/** What the sign and the desk of a machine can be done in. */
export const SUITES = {
  copper: 0xc4_74_3c,
  lagoon: 0x2c_94_8c,
  leaf: 0x5c_9a_4a,
  marigold: 0xd8_98_24,
  mint: 0x5c_b8_94,
  navy: 0x4c_62_a8,
  sky: 0x3c_8c_cc,
  violet: 0x7c_68_c4,
} as const satisfies Record<string, number>;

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
export const SUN = [-6.4, 11, 5.2] as const;

export const LIGHT = {
  day: {
    ambient: 0.45,
    lamp: 0,
    rim: 0,
    rimInk: 0xff_ff_ff,
    shadow: 0.6,
    sky: 0xf0_f6_ff,
    skyFrom: 0xd8_c8_b4,
    skyPower: 1.9,
    sun: 0xff_f4_e2,
    sunPower: 2.5,
  },
  night: {
    ambient: 0.34,
    lamp: 0.7,
    rim: 0.22,
    rimInk: 0xff_e2_bc,
    shadow: 0.7,
    sky: 0xd6_dc_e2,
    skyFrom: 0x5c_62_64,
    skyPower: 1.25,
    sun: 0xff_f6_ea,
    sunPower: 2.2,
  },
} as const satisfies Record<string, Light>;
