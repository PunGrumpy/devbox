import { seedOf } from "@/world/engine/motion";

const PLAIN = 2 ** 24;

const partOf = (hex: number, at: number) => Math.floor(hex / 256 ** at) % 256;

/**
 * One colour by day and another once it is dark, in one number. A plain `0xrrggbb` is the same at both,
 * so whatever takes a colour takes either.
 */
export const both = (day: number, night: number) => day + (night + 1) * PLAIN;

/** The colour of `ink` by day or once it is dark. */
export const inkAt = (ink: number, isNight: boolean) =>
  isNight && ink >= PLAIN ? Math.floor(ink / PLAIN) - 1 : ink % PLAIN;

/** Red, green and blue of a colour, each from 0 to 255. */
export const channelsOf = (hex: number) =>
  [partOf(hex, 2), partOf(hex, 1), partOf(hex, 0)] as const;

const changed = (change: (isNight: boolean, at: number) => number) => {
  const hexOf = (isNight: boolean) => {
    let hex = 0;

    for (const at of [2, 1, 0]) {
      const value = Math.round(change(isNight, at));

      hex = hex * 256 + Math.min(255, Math.max(0, value));
    }

    return hex;
  };

  const day = hexOf(false);
  const night = hexOf(true);

  return day === night ? day : both(day, night);
};

/** `ink` made lighter, by more than 1, or darker, by less. */
export const shade = (ink: number, by: number) =>
  changed((isNight, at) => partOf(inkAt(ink, isNight), at) * by);

/** The colour at `by` of the way from one to another. */
export const mix = (one: number, other: number, by: number) =>
  changed(
    (isNight, at) =>
      partOf(inkAt(one, isNight), at) * (1 - by) +
      partOf(inkAt(other, isNight), at) * by
  );

/** `hex` as CSS has it. */
export const cssOf = (hex: number) => `#${hex.toString(16).padStart(6, "0")}`;

/** The cloth over a stall: a colour in stripes with white, as it is sold, and what goes with it. */
export interface Tarp {
  /** The boards of its floor. */
  readonly floor: number;
  /** The letters on its sign. */
  readonly letters: number;
  readonly plain: number;
  readonly stripe: number;
}

/**
 * Every colour of the market. Red and pink are kept for one thing alone, that somebody needs you or
 * failed, so they are only in `signal` and `failed`. A test holds the rest to that.
 */
export const MARKET = {
  amber: 0xf3_a7_2e,
  bed: both(0x8f_85_7a, 0x35_3a_5e),
  black: 0x15_16_1f,
  bluePlastic: 0x3b_82_e6,
  bulb: 0xff_df_9c,
  canvas: both(0xdf_d6_c2, 0x35_50_7c),
  concrete: both(0xc4_bd_b0, 0x9a_9d_b5),
  cream: 0xff_f1_d6,
  crossing: both(0xff_fd_f6, 0xc9_bf_c4),
  dark: 0x20_24_3a,
  earth: both(0x6d_65_5f, 0x23_27_4a),
  failed: 0xe3_17_3f,
  glass: both(0xdf_e8_ee, 0x8e_a0_c4),
  greenPlastic: 0x2a_a3_7d,
  ink: 0x1f_24_38,
  kraft: 0xcf_9a_5f,
  leaf: 0x57_b1_3f,
  leafDark: 0x3c_8b_3f,
  line: both(0xe0_a4_2a, 0xd9_b0_55),
  lip: both(0xb9_b1_a4, 0x6b_71_94),
  marigold: 0xff_a2_1f,
  masonry: both(0xb0_82_60, 0x5b_52_78),
  paper: 0xf7_f3_e6,
  pavers: {
    alt: both(0xc9_a5_8c, 0x6a_52_79),
    base: both(0xd2_c7_b4, 0x4f_4d_7c),
    even: both(0xd9_d2_c2, 0x43_4a_7c),
    joint: both(0xb0_a7_97, 0x39_37_59),
  },
  puddle: both(0x9a_a8_b5, 0x5a_66_a8),
  puddleLight: both(0xb4_c2_cc, 0xa9_87_7e),
  road: both(0x8f_8b_8d, 0x3f_41_64),
  shelf: 0xbf_c7_da,
  signal: 0xff_1f_57,
  steel: 0x8b_97_b4,
  steelDark: 0x55_60_7e,
  teal: 0x17_a0_8c,
  tube: 0xfd_fb_ff,
  white: 0xf5_f3_ee,
  wire: both(0x8c_80_78, 0x1a_1b_2c),
  wood: 0xb9_7b_45,
  woodDark: 0x7d_4d_2c,
  woodPale: 0xd9_a5_66,
  yellow: 0xff_cb_3d,
};

export type Palette = typeof MARKET;

const CLOTH = 0xf6_f1_e4;

/** The tarpaulins that a stall can have. */
export const TARPS = {
  blue: {
    floor: both(0xa9_c1_e6, 0x57_68_ad),
    letters: 0x1d_57_bd,
    plain: CLOTH,
    stripe: 0x24_68_d6,
  },
  green: {
    floor: both(0xa5_cc_c0, 0x54_81_7f),
    letters: 0x0b_7a_5e,
    plain: CLOTH,
    stripe: 0x11_9a_78,
  },
  orange: {
    floor: both(0xf0_cf_a0, 0x90_74_66),
    letters: 0xa8_59_00,
    plain: CLOTH,
    stripe: 0xf2_9a_1f,
  },
  violet: {
    floor: both(0xc6_ba_ec, 0x71_67_9d),
    letters: 0x5b_3f_c4,
    plain: CLOTH,
    stripe: 0x7a_5c_e0,
  },
  sky: {
    floor: both(0xb4_dc_ea, 0x55_7f_9c),
    letters: 0x0e_6a_88,
    plain: CLOTH,
    stripe: 0x35_ad_d4,
  },
  lime: {
    floor: both(0xd8_dc_a2, 0x79_80_5c),
    letters: 0x5c_6b_12,
    plain: CLOTH,
    stripe: 0x9d_b4_2e,
  },
  yellow: {
    floor: both(0xf2_e2_a8, 0x8e_85_62),
    letters: 0x7a_5f_00,
    plain: CLOTH,
    stripe: 0xf0_c8_22,
  },
  brown: {
    floor: both(0xdc_c4_ae, 0x7d_6a_6a),
    letters: 0x6b_42_1f,
    plain: CLOTH,
    stripe: 0x8f_5e_36,
  },
} as const satisfies Record<string, Tarp>;

export type TarpId = keyof typeof TARPS;

/** The ids of the tarpaulins, in the order that a person picks from. */
export const TARP_IDS = [
  "blue",
  "sky",
  "green",
  "lime",
  "yellow",
  "orange",
  "brown",
  "violet",
] as const satisfies readonly TarpId[];

const APPS = new Map(
  Object.entries({
    cursor: 0xe0_dc_cf,
    herdr: 0x2c_8f_63,
    orca: 0x1f_86_b8,
    rex: 0x8a_5b_d1,
    t3: 0x24_30_4f,
    terminal: 0x4c_56_70,
    tmux: 0x2f_9d_8f,
    vscode: 0x2c_7b_d0,
    warp: 0x5a_78_d8,
    zellij: 0xd9_9a_25,
  })
);

const OTHER_APPS = [0x3f_7d_6a, 0x7d_6b_b0, 0xb9_8a_3a, 0x3f_6f_a8];

/** The cloth of a bench and the apron of whoever works at it, by the app they run in. */
export const appInk = (host: string) =>
  APPS.get(host) ??
  OTHER_APPS[Math.floor(seedOf(host) * OTHER_APPS.length)] ??
  0x4c_56_70;

const DRINKS = new Map(
  Object.entries({
    agy: 0xff_d2_4a,
    claude: 0xff_8b_2b,
    codex: 0x6b_56_e0,
    devin: 0x4f_c3_a0,
    grok: 0xf5_b5_2e,
    opencode: 0x9a_d1_4f,
  })
);

/** What is in the jar of an account: a drink for each agent. */
export const drinkInk = (app: string) => DRINKS.get(app) ?? 0xcf_d6_e0;

/** How the market is lit at one time of the day. */
export interface Light {
  readonly ambient: number;
  readonly halo: number;
  readonly lamp: number;
  readonly rim: number;
  readonly rimInk: number;
  readonly shadow: number;
  readonly sky: number;
  readonly skyFrom: number;
  readonly skyPower: number;
  readonly sun: number;
  readonly sunPower: number;
}

/** From where the one light with a shadow comes, by day and by night. */
export const SUN = [-7.5, 11.5, 6.2] as const;

export const LIGHT = {
  day: {
    ambient: 0.25,
    halo: 0,
    lamp: 0,
    rim: 0.12,
    rimInk: 0xff_ff_ff,
    shadow: 0.8,
    sky: 0xdf_ea_ff,
    skyFrom: 0xd8_bf_a0,
    skyPower: 2.1,
    sun: 0xff_f0_d2,
    sunPower: 2.9,
  },
  night: {
    ambient: 0.12,
    halo: 1,
    lamp: 2,
    rim: 0.6,
    rimInk: 0xff_c9_8a,
    shadow: 0.9,
    sky: 0x9a_a2_f2,
    skyFrom: 0x5a_3a_56,
    skyPower: 1.25,
    sun: 0xd8_dc_ff,
    sunPower: 1.75,
  },
} as const satisfies Record<string, Light>;
