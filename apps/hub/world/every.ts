import type { WorldId } from "@/lib/factory-look";
import { BOXES_CHOICES } from "@/world/boxes/choices";
import type { WorldChoices } from "@/world/choices";
import { MARKET_CHOICES } from "@/world/market/choices";

/** What a person can pick in each world. The plan has nothing to pick. */
export const CHOICES = {
  boxes: BOXES_CHOICES,
  market: MARKET_CHOICES,
  plan: null,
} satisfies Record<WorldId, WorldChoices | null>;
