import type { Staff } from "@/world/hq/choices";
import { HOUSE } from "@/world/hq/palette";

/** What somebody can have before its eyes, which is drawn with its face. */
export type EyeId = "glasses" | "shades";

/** What somebody can have on beside its shirt. */
export type WearId =
  | "apron"
  | "beanie"
  | "bow"
  | "bucket"
  | "cap"
  | "flower"
  | "headset"
  | "hood"
  | "scarf"
  | "straw"
  | "stripes"
  | "tie";

/** How one of a kind of animal looks, so that two of them are two. */
export interface Look {
  /** The colour of its hat, its scarf or its tie. */
  readonly extra: number;
  readonly fur: number;
  readonly shirt: number;
  readonly size: number;
  readonly wears: readonly (EyeId | WearId)[];
}

const look = (
  fur: number,
  shirt: number,
  extra: number,
  size: number,
  ...wears: Look["wears"]
) => ({ extra, fur, shirt, size, wears }) satisfies Look;

const NAVY = 0x2f_4a_78;
const MOSS = 0x6a_8a_4a;
const PLUM = 0x6c_54_9c;
const SAND = 0xe8_cc_98;

export const LOOKS = {
  capybara: [
    look(0x9a_6a_3e, HOUSE.aqua, HOUSE.cream, 1.02, "bucket"),
    look(0x84_5a_38, HOUSE.cream, MOSS, 0.96, "scarf"),
  ],
  cat: [
    look(0xf2_e2_c4, HOUSE.teal, HOUSE.marigold, 1, "tie"),
    look(0xe4_cc_a6, PLUM, HOUSE.cream, 0.95, "glasses", "hood"),
    look(0xf8_ee_da, HOUSE.marigold, NAVY, 1.03, "beanie"),
    look(0xd8_c4_a8, NAVY, HOUSE.aqua, 0.98, "stripes", "headset"),
  ],
  dog: [
    look(0xd8_a0_58, HOUSE.sky, HOUSE.marigold, 1, "cap"),
    look(0xf0_e0_c4, MOSS, HOUSE.cream, 1.04, "scarf"),
    look(0x7c_5a_40, HOUSE.cream, HOUSE.teal, 0.94, "stripes"),
  ],
  elephant: [
    look(0x92_a4_bc, HOUSE.marigold, NAVY, 1.06, "tie"),
    look(0xa8_b4_bc, MOSS, HOUSE.cream, 1, "straw"),
  ],
  fox: [
    look(0xf0_86_24, HOUSE.cream, HOUSE.teal, 1, "apron"),
    look(0xd9_6c_1e, NAVY, HOUSE.marigold, 1.06, "beanie"),
    look(0xf4_a2_4c, HOUSE.teal, HOUSE.cream, 0.95, "glasses", "hood"),
    look(0xe6_dc_d0, PLUM, HOUSE.aqua, 1, "scarf"),
    look(0xf0_90_34, HOUSE.sky, HOUSE.coal, 1.02, "headset", "stripes"),
    look(0x5e_5a_62, HOUSE.marigold, HOUSE.cream, 0.98, "shades"),
    look(0xe8_78_20, MOSS, SAND, 1.04, "straw"),
    look(0xf6_b2_6a, HOUSE.cream, NAVY, 0.92, "stripes", "bow"),
    look(0xc8_78_3c, HOUSE.aqua, HOUSE.cream, 1, "cap"),
    look(0xf0_86_24, 0x3c_50_58, HOUSE.marigold, 1.05, "tie", "glasses"),
    look(0xf8_c8_90, HOUSE.marigold, HOUSE.white, 0.96, "flower"),
    look(0xda_74_28, HOUSE.oakPale, HOUSE.teal, 1.02, "bucket"),
  ],
  owl: [
    look(0x8a_64_40, HOUSE.cream, HOUSE.teal, 1, "tie"),
    look(0xc8_b4_94, NAVY, HOUSE.marigold, 0.95, "scarf"),
  ],
  rabbit: [
    look(0xf4_ee_e6, HOUSE.teal, HOUSE.marigold, 1, "bow"),
    look(0xb4_a4_98, HOUSE.marigold, HOUSE.cream, 0.96, "hood"),
  ],
} as const satisfies Record<Staff, readonly Look[]>;
