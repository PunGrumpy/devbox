import type { Fruit } from "@/world/market/choices";
import { MARKET } from "@/world/market/palette";

/** What a fruit can have on its head: a straw hat, a cloth tied round it, or a flower. */
export type WearId = "cloth" | "flower" | "hat";

/** How one of a kind of fruit looks, so that two of them are two. */
export interface Look {
  /** The colour of the cloth. */
  readonly ink: number;
  readonly size: number;
  readonly wears: WearId | null;
}

const look = (
  size: number,
  wears: WearId | null = null,
  ink: number = MARKET.cream
) => ({ ink, size, wears }) satisfies Look;

/**
 * Each look is one more thing to draw, so only the fruit there is most of has three. Those with a crown or a
 * cap of their own have no room for a hat.
 */
export const LOOKS = {
  coconut: [look(1, "flower"), look(0.94, "cloth", MARKET.teal)],
  durian: [look(1), look(0.94, "hat")],
  mango: [look(1), look(0.94, "cloth", MARKET.teal)],
  mangosteen: [look(1), look(0.93, "cloth", MARKET.yellow)],
  melon: [look(1), look(0.94, "hat")],
  orange: [look(1), look(1.05, "hat"), look(0.92, "cloth", MARKET.teal)],
  pineapple: [look(1), look(0.94, "cloth", MARKET.teal)],
} satisfies Record<Fruit, readonly [Look, ...Look[]]>;
