import type { MaskId } from "@/world/launch/atlas";
import type { Crew } from "@/world/launch/choices";

/** How one of the crew looks, so that two of them are two. */
export interface Look {
  readonly hair: number;
  readonly mask?: MaskId;
  readonly size: number;
  readonly skin: number;
  /** The one patch of colour, on the helmet, on the pack and round the neck. */
  readonly spot: number;
  readonly suit: number;
}

const SUIT = {
  bone: 0xf0_e8_d8,
  ice: 0xe0_ea_f0,
  white: 0xf8_f6_f0,
};

const SKIN = {
  brown: 0xb4_7c_54,
  dark: 0x94_62_44,
  light: 0xfc_d8_b4,
  tan: 0xe8_b4_88,
};

const HAIR = {
  black: 0x2c_28_30,
  blond: 0xe8_c0_64,
  brown: 0x6c_48_34,
  ginger: 0xc8_74_34,
  grey: 0xc4_c8_cc,
};

const SPOT = {
  amber: 0xf4_a8_28,
  aqua: 0x34_b4_b4,
  blue: 0x3c_84_d4,
  green: 0x54_a8_58,
  navy: 0x40_54_80,
  orange: 0xf0_80_30,
  violet: 0x88_6c_cc,
};

const look = (
  suit: number,
  spot: number,
  skin: number,
  hair: number,
  size: number,
  mask?: MaskId
) => ({ hair, mask, size, skin, spot, suit }) satisfies Look;

/** Everybody is in a pale suit, with a face, hair and one patch of colour of their own. */
export const LOOKS = {
  commander: [
    look(SUIT.white, SPOT.orange, SKIN.light, HAIR.brown, 1, "moustache"),
    look(SUIT.white, SPOT.blue, SKIN.brown, HAIR.black, 1.03),
    look(SUIT.bone, SPOT.green, SKIN.light, HAIR.ginger, 0.96, "freckles"),
    look(SUIT.ice, SPOT.amber, SKIN.tan, HAIR.black, 1, "glasses"),
    look(SUIT.white, SPOT.violet, SKIN.light, HAIR.blond, 0.97),
    look(SUIT.bone, SPOT.aqua, SKIN.dark, HAIR.black, 1.04),
    look(SUIT.ice, SPOT.navy, SKIN.light, HAIR.grey, 1, "greyBeard"),
  ],
  cook: [
    look(SUIT.white, SPOT.aqua, SKIN.light, HAIR.brown, 1.02, "moustache"),
    look(SUIT.bone, SPOT.violet, SKIN.brown, HAIR.black, 0.97),
  ],
  diver: [
    look(SUIT.bone, SPOT.amber, SKIN.tan, HAIR.black, 1.04, "beard"),
    look(SUIT.white, SPOT.aqua, SKIN.light, HAIR.ginger, 0.98),
  ],
  engineer: [
    look(SUIT.bone, SPOT.amber, SKIN.light, HAIR.brown, 1.02, "beard"),
    look(SUIT.ice, SPOT.blue, SKIN.dark, HAIR.black, 0.98),
  ],
  gardener: [
    look(SUIT.white, SPOT.green, SKIN.light, HAIR.ginger, 0.98, "freckles"),
    look(SUIT.bone, SPOT.amber, SKIN.brown, HAIR.black, 1.02),
  ],
  navigator: [
    look(SUIT.ice, SPOT.violet, SKIN.light, HAIR.black, 0.98, "glasses"),
    look(SUIT.white, SPOT.orange, SKIN.brown, HAIR.brown, 1.02),
  ],
  pilot: [
    look(SUIT.white, SPOT.aqua, SKIN.tan, HAIR.black, 1),
    look(SUIT.bone, SPOT.orange, SKIN.light, HAIR.blond, 0.97, "freckles"),
    look(SUIT.ice, SPOT.violet, SKIN.dark, HAIR.black, 1.03),
    look(SUIT.white, SPOT.green, SKIN.light, HAIR.grey, 1, "moustache"),
  ],
} as const satisfies Record<Crew, readonly Look[]>;
