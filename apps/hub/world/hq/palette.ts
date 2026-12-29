import { both } from "@/world/town/ink";
import type { Light } from "@/world/town/trade";

/** What the storey of a machine is done in. */
export interface Suite {
  readonly blind: number;
  readonly floor: number;
  /** The joints in its carpet. */
  readonly joint: number;
  readonly wall: number;
}

/** The colours of the headquarters. The house is white by day and dark blue once it is night. */
export const HOUSE = {
  brass: 0xd9_a7_4a,
  brick: 0xc8_9a_66,
  coal: 0x2c_30_3c,
  coffee: 0x6a_44_2a,
  cream: 0xfa_f3_e4,
  glass: both(0xbf_e2_f2, 0x7f_a4_ff),
  leaf: 0x4f_9a_52,
  leafDark: 0x35_78_44,
  leafPale: 0x8c_c4_62,
  lit: 0xff_dc_9a,
  marigold: 0xf7_a8_1c,
  night: both(0x9a_d2_f2, 0x26_36_78),
  oak: 0xd9_ac_74,
  oakDark: 0xa8_7a_4c,
  oakPale: 0xee_cf_a2,
  paper: 0xfd_fa_f2,
  pavement: both(0xd8_d3_c8, 0x62_68_8c),
  pot: 0xe6_e0_d4,
  shade: both(0xdd_d8_cc, 0x44_4e_80),
  sky: 0x4a_9c_dc,
  slate: 0x5a_62_74,
  steel: 0xc2_ca_d6,
  street: both(0xbc_ba_b4, 0x46_4e_82),
  teal: 0x2f_a0_98,
  tube: both(0xc4_ec_e2, 0x6c_f0_cc),
  wall: both(0xf8_f5_ee, 0x58_64_9c),
  yellow: 0xfa_ce_3c,
};

/** What a storey can be done in. */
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
  "marigold",
  "lagoon",
  "violet",
  "leaf",
  "copper",
  "navy",
  "mint",
] as const satisfies readonly SuiteId[];

/** From where the one light with a shadow comes, by day and by night. */
export const SUN = [6.4, 9.6, 9.2] as const;

export const LIGHT = {
  day: {
    ambient: 0.35,
    lamp: 0.25,
    rim: 0.1,
    rimInk: 0xff_ff_ff,
    shadow: 0.62,
    sky: 0xe4_f0_ff,
    skyFrom: 0xf0_dc_c0,
    skyPower: 2.1,
    spill: 0xff_e4_b4,
    sun: 0xff_f2_da,
    sunPower: 2.7,
  },
  night: {
    ambient: 0.12,
    lamp: 2.6,
    rim: 0.5,
    rimInk: 0xff_d2_96,
    shadow: 0.85,
    sky: 0x8a_98_e4,
    skyFrom: 0x3c_40_78,
    skyPower: 0.95,
    spill: 0xff_c8_7c,
    sun: 0xa8_bc_ff,
    sunPower: 1.05,
  },
} as const satisfies Record<string, Light>;
