import { both } from "@/world/town/ink";
import type { Light } from "@/world/town/trade";

/**
 * The colours of the factory: the pale green of old machine tools rules, ochre and wood are warm, and
 * safety yellow is the one bright spot, so the line of the belt is what one sees first.
 */
export const WORKS = {
  belt: both(0x4a_52_4e, 0x34_3a_38),
  beltLine: both(0x66_70_6a, 0x4c_54_50),
  brass: 0xe0_a8_3c,
  clay: both(0xd4_b4_94, 0x9c_80_68),
  coal: 0x2c_32_30,
  concrete: both(0xc4_ca_be, 0x62_70_6a),
  cream: 0xf2_ea_d6,
  dado: both(0x94_b8_a0, 0x64_8c_78),
  green: both(0xa8_cc_b2, 0x8c_b4_9c),
  greenDark: both(0x5c_84_70, 0x3e_62_54),
  greenDeep: both(0x3a_5c_50, 0x24_40_38),
  greenPale: both(0xc6_de_cc, 0xa8_ca_b4),
  lit: 0xff_e2_a0,
  ochre: 0xd8_9a_44,
  ochreDark: 0xa8_74_34,
  pine: 0xec_c4_88,
  pineDark: 0xc0_90_54,
  pinePale: 0xfa_de_ac,
  plinth: both(0x98_a0_94, 0x42_4e_48),
  rail: both(0x74_80_7e, 0xa0_ac_a8),
  steel: 0xb8_c4_c0,
  steelDark: 0x74_80_7e,
  wall: both(0xee_e8_d8, 0xa8_a8_98),
  white: 0xff_ff_ff,
  yellow: 0xff_c8_1c,
};

/** What the plate and the floor of a machine can be done in. */
export const PAINTS = {
  bottle: 0x3c_8c_5c,
  brick: 0xb8_74_40,
  cobalt: 0x3c_70_c4,
  ink: 0x50_60_98,
  moss: 0x80_94_38,
  plum: 0x88_64_b8,
  sea: 0x2c_94_a4,
  straw: 0xc8_94_28,
} as const satisfies Record<string, number>;

export type PaintId = keyof typeof PAINTS;

/** The ids of the paints, in the order that a person picks from. */
export const PAINT_IDS = [
  "cobalt",
  "brick",
  "plum",
  "sea",
  "straw",
  "ink",
  "moss",
  "bottle",
] as const satisfies readonly PaintId[];

/** From where the one light with a shadow comes. */
export const SUN = [-6.4, 11, 5.6] as const;

export const LIGHT = {
  day: {
    ambient: 0.45,
    lamp: 0,
    rim: 0,
    rimInk: 0xff_ff_ff,
    shadow: 0.6,
    sky: 0xf4_f6_f4,
    skyFrom: 0xdc_cc_b0,
    skyPower: 1.9,
    sun: 0xff_f2_dc,
    sunPower: 2.5,
  },
  night: {
    ambient: 0.34,
    lamp: 0.7,
    rim: 0.22,
    rimInk: 0xff_e6_c4,
    shadow: 0.7,
    sky: 0xde_e0_d8,
    skyFrom: 0x68_62_54,
    skyPower: 1.25,
    sun: 0xff_f4_e4,
    sunPower: 2.2,
  },
} as const satisfies Record<string, Light>;
