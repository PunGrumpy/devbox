import type { Crew } from "@/world/factory/choices";
import { WORKS } from "@/world/factory/palette";

/** How one of the crew looks, so that two of a kind are two. */
export interface Look {
  /** What it wears on its head. */
  readonly extra: number;
  readonly overalls: number;
  readonly size: number;
  readonly wood: number;
}

const look = (wood: number, overalls: number, extra: number, size: number) =>
  ({ extra, overalls, size, wood }) satisfies Look;

const WOOD = {
  beech: 0xec_c4_92,
  birch: 0xf6_dc_b4,
  oak: 0xd4_a0_64,
  walnut: 0x9c_6c_44,
};

const CLOTH = {
  denim: 0x3e_68_a8,
  forest: 0x2e_70_58,
  night: 0x34_44_5c,
  petrol: 0x20_7c_88,
  sand: 0xc4_a4_70,
  slate: 0x5c_70_80,
};

const BLUE = 0x4c_9c_dc;
const LIME = 0x94_c4_3c;
const VIOLET = 0x90_78_d0;

/** Everybody is turned out of plain wood, with overalls on and one spot of colour on its head. */
export const LOOKS = {
  beard: [
    look(WOOD.beech, CLOTH.night, WORKS.ochre, 1.04),
    look(WOOD.walnut, CLOTH.sand, BLUE, 1),
  ],
  cap: [
    look(WOOD.oak, CLOTH.forest, 0x8c_80_60, 1),
    look(WOOD.birch, CLOTH.slate, 0x5c_6c_78, 0.96),
  ],
  goggles: [
    look(WOOD.birch, CLOTH.petrol, WORKS.brass, 1),
    look(WOOD.oak, CLOTH.denim, WORKS.brass, 0.95),
    look(WOOD.beech, CLOTH.night, LIME, 1.03),
    look(WOOD.walnut, CLOTH.forest, WORKS.brass, 0.98),
  ],
  hat: [
    look(WOOD.beech, CLOTH.denim, WORKS.yellow, 1),
    look(WOOD.oak, CLOTH.petrol, WORKS.white, 1.04),
    look(WOOD.birch, CLOTH.night, BLUE, 0.95),
    look(WOOD.walnut, CLOTH.denim, WORKS.yellow, 1.02),
    look(WOOD.beech, CLOTH.forest, WORKS.white, 0.97),
    look(WOOD.birch, CLOTH.slate, WORKS.yellow, 1.05),
    look(WOOD.oak, CLOTH.sand, BLUE, 0.98),
    look(WOOD.walnut, CLOTH.petrol, LIME, 1),
  ],
  muffs: [
    look(WOOD.birch, CLOTH.denim, LIME, 1),
    look(WOOD.beech, CLOTH.slate, BLUE, 0.95),
  ],
  scarf: [
    look(WOOD.beech, CLOTH.denim, 0x34_a8_9c, 1),
    look(WOOD.oak, CLOTH.night, VIOLET, 0.96),
  ],
  welder: [
    look(WOOD.oak, CLOTH.sand, 0x3c_48_50, 1.05),
    look(WOOD.birch, CLOTH.petrol, 0x50_5c_54, 1),
  ],
} as const satisfies Record<Crew, readonly Look[]>;
