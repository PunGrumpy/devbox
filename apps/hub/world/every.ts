import type { WorldId } from "@/lib/factory-look";
import { BOXES_CHOICES } from "@/world/boxes/choices";
import type { WorldChoices } from "@/world/choices";
import { HQ_CHOICES } from "@/world/hq/choices";
import { MARKET_CHOICES } from "@/world/market/choices";

/** What a person can pick in each world. */
export const CHOICES = {
  boxes: BOXES_CHOICES,
  hq: HQ_CHOICES,
  market: MARKET_CHOICES,
} satisfies Record<WorldId, WorldChoices>;
