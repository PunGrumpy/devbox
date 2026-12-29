import { both } from "@/world/town/ink";
import type { Light } from "@/world/town/trade";

/** What the box of a machine is made of, and what goes with it. */
export interface Board {
  /** The board from inside, where it is not printed. */
  readonly inside: number;
  /** The cutting mat on its floor, and the lines on that. */
  readonly line: number;
  readonly mat: number;
  /** What is written on it. */
  readonly pen: number;
  readonly wall: number;
}

/** The colours of Box works. */
export const WORKS = {
  bark: 0x8a_5c_34,
  blue: 0x3f_82_b8,
  cork: 0xc4_95_62,
  cream: 0xf8_ee_da,
  grey: 0x9a_9c_a2,
  ink: 0x2a_25_21,
  kraft: 0xd8_ab_78,
  kraftDark: 0xab_81_54,
  kraftDeep: 0x7d_54_30,
  kraftPale: 0xee_cb_9c,
  lamp: 0xff_e2_a8,
  mint: 0x7c_c8_a4,
  moss: 0x5f_9a_52,
  orange: 0xf0_9a_2c,
  paper: 0xfb_f7_ee,
  slate: 0x4a_50_58,
  steel: 0xb4_ba_c4,
  tape: both(0xfb_f5_e4, 0xd8_cf_c4),
  yard: both(0xe9_e1_d0, 0x8a_84_8c),
  yellow: 0xf8_c9_3c,
};

const CREAM = 0xf8_ee_da;
const PEN = 0x2a_25_21;

/** The boards that a machine can be made of. */
export const BOARDS = {
  blue: {
    inside: 0x5d_9b_d6,
    line: 0x8d_c4_ee,
    mat: 0x2a_6a_b0,
    pen: CREAM,
    wall: 0x3f_82_c8,
  },
  green: {
    inside: 0x86_c4_86,
    line: 0xa6_dc_a4,
    mat: 0x3c_8a_52,
    pen: CREAM,
    wall: 0x58_a8_62,
  },
  kraft: {
    inside: 0xcb_9b_68,
    line: 0x7c_c4_c8,
    mat: 0x1f_7a_80,
    pen: PEN,
    wall: 0xdc_ae_7a,
  },
  slate: {
    inside: 0x7f_85_98,
    line: 0xf0_cc_7c,
    mat: 0x5a_60_78,
    pen: CREAM,
    wall: 0x5c_62_78,
  },
  teal: {
    inside: 0x4f_b8_b0,
    line: 0xf4_d4_8c,
    mat: 0xd8_9c_38,
    pen: CREAM,
    wall: 0x1f_96_90,
  },
  violet: {
    inside: 0x9c_88_dc,
    line: 0xc4_b8_f2,
    mat: 0x5a_48_b0,
    pen: CREAM,
    wall: 0x7a_64_cc,
  },
  white: {
    inside: 0xe2_dc_ce,
    line: 0xb4_a4_ee,
    mat: 0x6c_58_c4,
    pen: PEN,
    wall: 0xf6_f1_e6,
  },
  yellow: {
    inside: 0xe4_b8_48,
    line: 0xa0_d0_f0,
    mat: 0x34_74_b8,
    pen: PEN,
    wall: 0xf6_c8_48,
  },
} as const satisfies Record<string, Board>;

export type BoardId = keyof typeof BOARDS;

/** The ids of the boards, in the order that a person picks from. */
export const BOARD_IDS = [
  "kraft",
  "white",
  "yellow",
  "green",
  "teal",
  "blue",
  "violet",
  "slate",
] as const satisfies readonly BoardId[];

/** From where the one light with a shadow comes, by day and by night. */
export const SUN = [7.2, 11.8, 6.4] as const;

export const LIGHT = {
  day: {
    ambient: 0.3,
    lamp: 0,
    rim: 0.1,
    rimInk: 0xff_ff_ff,
    shadow: 0.72,
    sky: 0xe6_ee_ff,
    skyFrom: 0xe0_c4_9c,
    skyPower: 2.05,
    spill: 0xff_d8_a0,
    sun: 0xff_f0_d6,
    sunPower: 2.9,
  },
  night: {
    ambient: 0.14,
    lamp: 2.1,
    rim: 0.45,
    rimInk: 0xff_d0_96,
    shadow: 0.9,
    sky: 0x94_a4_ee,
    skyFrom: 0x5c_46_50,
    skyPower: 1.15,
    spill: 0xff_d0_90,
    sun: 0xc8_d4_ff,
    sunPower: 1.35,
  },
} as const satisfies Record<string, Light>;
