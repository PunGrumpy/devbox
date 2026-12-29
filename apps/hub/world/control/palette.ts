import { both } from "@/world/town/ink";
import type { Light } from "@/world/town/trade";

/** The colours of mission control: petrol that rules, walnut, and the light of lamps and of screens. */
export const ROOM = {
  amber: 0xff_b2_2e,
  brass: 0xd8_a5_46,
  carpet: both(0xd9_7f_3a, 0xa8_5c_30),
  carpetPale: both(0xf0_b8_74, 0xcf_8c_50),
  coal: 0x22_2b_33,
  coffee: 0x5e_3a_22,
  cushion: 0xf0_c0_6a,
  dark: both(0x2c_57_64, 0x1b_3a_48),
  darker: both(0x21_44_50, 0x12_2a_36),
  floor: both(0x8f_b2_b4, 0x34_58_67),
  glass: both(0xc4_e8_f2, 0x9a_c8_ff),
  ivory: both(0xf8_ee_db, 0xc8_c2_b4),
  joint: both(0x72_98_9c, 0x22_40_4d),
  leaf: 0x5c_a0_58,
  leafDark: 0x3a_78_48,
  lit: 0xff_dc_9a,
  mint: 0x7c_f2_d4,
  paper: 0xfd_fa_f2,
  sage: both(0xb4_d2_c4, 0x6e_9a_96),
  sageDark: both(0x86_ab_a0, 0x45_6e_70),
  screen: 0x0c_2c_36,
  sofa: both(0xe8_a0_4a, 0xc8_78_38),
  steel: both(0xc6_d0_d6, 0x9a_aa_b6),
  walnut: 0xb6_75_40,
  walnutDark: 0x84_50_2c,
  walnutPale: 0xd8_a0_66,
};

/** The colour of a machine: that of its rug, its lamp and its name. */
export interface Suite {
  readonly lamp: number;
  readonly rug: number;
}

export const SUITES = {
  copper: { lamp: 0xff_b0_78, rug: 0xc8_7c_42 },
  lagoon: { lamp: 0x6c_ee_dc, rug: 0x28_9c_94 },
  leaf: { lamp: 0xb4_ee_7c, rug: 0x68_a8_48 },
  marigold: { lamp: 0xff_d0_54, rug: 0xe8_a4_28 },
  mint: { lamp: 0xa4_f6_d4, rug: 0x6c_c8_a4 },
  navy: { lamp: 0x9c_b4_ff, rug: 0x44_5c_a8 },
  sky: { lamp: 0x8c_d0_ff, rug: 0x3c_8c_d8 },
  violet: { lamp: 0xc4_b0_ff, rug: 0x7c_64_cc },
} as const satisfies Record<string, Suite>;

export type SuiteId = keyof typeof SUITES;

/** The ids of the colours, in the order that a person picks from. */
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
export const SUN = [-8.2, 11, 3.4] as const;

export const LIGHT = {
  day: {
    ambient: 0.3,
    lamp: 0.3,
    rim: 0.12,
    rimInk: 0xff_ff_ff,
    shadow: 0.78,
    sky: 0xe2_f0_ff,
    skyFrom: 0xe0_c8_a8,
    skyPower: 1.9,
    spill: 0xff_e4_b4,
    sun: 0xff_f0_d4,
    sunPower: 3,
  },
  night: {
    ambient: 0.14,
    lamp: 2.5,
    rim: 0.55,
    rimInk: 0xff_d2_96,
    shadow: 0.9,
    sky: 0x8c_b0_e4,
    skyFrom: 0x30_4c_58,
    skyPower: 0.95,
    spill: 0xff_c4_78,
    sun: 0xb4_d0_ff,
    sunPower: 1.25,
  },
} as const satisfies Record<string, Light>;
