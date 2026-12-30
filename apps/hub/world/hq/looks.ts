import type { Staff } from "@/world/hq/choices";
import { HOUSE } from "@/world/hq/palette";

/** What somebody can have on beside its shirt. */
export type WearId = "beanie" | "bucket" | "cap" | "glasses" | "scarf";

/** How one of a kind of animal looks, so that two of them are two. */
export interface Look {
  /** The one spot of colour: its hat or its scarf. */
  readonly extra: number;
  readonly fur: number;
  readonly shirt: number;
  readonly size: number;
  readonly wears: readonly WearId[];
}

const look = (
  fur: number,
  shirt: number,
  extra: number,
  size: number,
  ...wears: Look["wears"]
) => ({ extra, fur, shirt, size, wears }) satisfies Look;

const FUR = {
  brown: 0x8c_64_48,
  cream: 0xf2_e4_cc,
  dark: 0x60_4a_40,
  grey: 0xa4_ac_b4,
  sand: 0xd8_bc_98,
  silver: 0xc8_ce_d2,
  white: 0xf8_f6_f0,
};

const SHIRT = {
  bone: 0xe6_de_ce,
  coal: 0x4c_58_60,
  oat: 0xc8_b8_a0,
  petrol: 0x3c_6c_74,
  slate: 0x7c_8c_94,
};

const LEAF = 0x6c_ac_58;
const NAVY = 0x4c_6c_b4;
const PLUM = 0x8c_74_c8;

/** Everybody has a coat of its own and quiet clothes, with one spot of colour on them. */
export const LOOKS = {
  capybara: [
    look(FUR.brown, SHIRT.bone, HOUSE.aqua, 1.02, "bucket"),
    look(FUR.dark, SHIRT.oat, LEAF, 0.96, "scarf"),
  ],
  cat: [
    look(FUR.cream, SHIRT.petrol, HOUSE.marigold, 1, "scarf"),
    look(FUR.silver, SHIRT.bone, NAVY, 0.95, "cap"),
    look(FUR.sand, SHIRT.coal, HOUSE.aqua, 1.03, "beanie"),
    look(FUR.white, SHIRT.slate, LEAF, 0.98, "glasses", "scarf"),
  ],
  dog: [
    look(FUR.sand, SHIRT.bone, NAVY, 1, "cap"),
    look(FUR.white, SHIRT.coal, HOUSE.marigold, 1.04, "scarf"),
    look(FUR.brown, SHIRT.oat, HOUSE.aqua, 0.94, "beanie"),
  ],
  elephant: [
    look(FUR.grey, SHIRT.bone, HOUSE.marigold, 1.06, "scarf"),
    look(FUR.silver, SHIRT.petrol, LEAF, 1, "cap"),
  ],
  fox: [
    look(FUR.white, SHIRT.petrol, HOUSE.marigold, 1, "scarf"),
    look(FUR.brown, SHIRT.bone, HOUSE.aqua, 1.05, "cap"),
    look(FUR.grey, SHIRT.oat, NAVY, 0.96, "beanie"),
    look(FUR.cream, SHIRT.coal, LEAF, 1.02, "scarf"),
    look(FUR.dark, SHIRT.bone, HOUSE.marigold, 0.97, "beanie"),
    look(FUR.silver, SHIRT.slate, HOUSE.aqua, 1.04, "glasses", "scarf"),
    look(FUR.sand, SHIRT.petrol, HOUSE.cream, 1, "cap"),
    look(FUR.white, SHIRT.oat, PLUM, 0.95, "beanie"),
  ],
  owl: [
    look(FUR.brown, SHIRT.bone, HOUSE.aqua, 1, "scarf"),
    look(FUR.silver, SHIRT.coal, HOUSE.marigold, 0.95, "cap"),
  ],
  rabbit: [
    look(FUR.white, SHIRT.slate, HOUSE.marigold, 1, "scarf"),
    look(FUR.grey, SHIRT.bone, LEAF, 0.96, "cap"),
  ],
} as const satisfies Record<Staff, readonly Look[]>;
