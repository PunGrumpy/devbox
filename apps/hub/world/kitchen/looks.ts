import type { MaskId } from "@/world/kitchen/atlas";
import type { Crew } from "@/world/kitchen/choices";

/** What somebody has on the head, if anything. */
export type Hat = "band" | "cap" | "none" | "wrap";

/** How one of the crew looks, so that two of them are two. */
export interface Look {
  readonly apron: number;
  readonly hat: Hat;
  readonly mask?: MaskId;
  readonly size: number;
  /** The colour of its skin, and of what is over it, such as the cap of a mushroom. */
  readonly skin: number;
  readonly top: number;
}

const APRON = {
  blue: 0x3c_74_a4,
  denim: 0x4c_5c_84,
  green: 0x4c_8c_5c,
  mustard: 0xe0_a0_2c,
  sea: 0x34_98_98,
  slate: 0x50_5c_64,
  teak: 0x98_64_38,
  violet: 0x80_64_b0,
};

const look = (
  apron: keyof typeof APRON,
  [skin, top]: readonly [number, number],
  size: number,
  hat: Hat = "none",
  mask?: MaskId
) => ({ apron: APRON[apron], hat, mask, size, skin, top }) satisfies Look;

const STEM = 0xf8_ea_d0;
const BULB = 0xf8_f4_e8;

/** Everybody is in a white shirt, with a skin, an apron and something on the head of their own. */
export const LOOKS = {
  chilli: [
    look("mustard", [0x74_ac_44, 0x4c_80_34], 1, "band"),
    look("blue", [0x94_b8_4c, 0x5c_88_34], 1.03, "none", "moustache"),
  ],
  corn: [
    look("green", [0xf8_d8_68, 0x8c_b0_4c], 1),
    look("denim", [0xfc_e4_94, 0x7c_a4_48], 0.97, "band", "glasses"),
  ],
  egg: [
    look("blue", [0xfc_f0_dc, 0xfc_f0_dc], 1, "band"),
    look("mustard", [0xe8_c0_94, 0xe8_c0_94], 1.03, "none", "moustache"),
    look("sea", [0xd4_e4_e0, 0xd4_e4_e0], 0.97, "cap"),
    look("violet", [0xf4_dc_b8, 0xf4_dc_b8], 1, "wrap", "glasses"),
  ],
  garlic: [
    look("teak", [BULB, 0xe0_d4_b8], 1, "band"),
    look("sea", [0xf4_ea_e4, 0xc0_a8_c8], 1.03, "none", "freckles"),
  ],
  lime: [
    look("denim", [0x9c_c4_4c, 0x4c_84_38], 1),
    look("mustard", [0xb8_d0_5c, 0x5c_90_3c], 0.97, "band", "glasses"),
  ],
  mushroom: [
    look("blue", [STEM, 0xa8_74_48], 1),
    look("mustard", [STEM, 0x78_5c_4c], 1.02, "none", "moustache"),
    look("green", [STEM, 0xe4_b0_60], 0.97),
    look("violet", [0xf4_e0_c0, 0x90_9c_a4], 1, "none", "glasses"),
    look("sea", [STEM, 0xf0_e4_d0], 1.03),
    look("denim", [0xf4_e0_c0, 0xc8_8c_4c], 0.96, "none", "freckles"),
    look("teak", [STEM, 0x5c_70_80], 1),
  ],
  shallot: [
    look("green", [0xb4_88_b8, 0x8c_60_98], 1),
    look("mustard", [0xc4_a0_c4, 0x98_70_a4], 0.97, "band", "freckles"),
  ],
} as const satisfies Record<Crew, readonly Look[]>;
