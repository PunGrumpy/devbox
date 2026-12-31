import type { WorldId } from "@/lib/factory-look";
import type { WorldChoices } from "@/world/choices";
import { FACTORY_CHOICES } from "@/world/factory/choices";
import { HQ_CHOICES } from "@/world/hq/choices";
import { KITCHEN_CHOICES } from "@/world/kitchen/choices";
import { LAUNCH_CHOICES } from "@/world/launch/choices";
import { MARKET_CHOICES } from "@/world/market/choices";

/** What a person can pick in each world. */
export const CHOICES = {
  hq: HQ_CHOICES,
  market: MARKET_CHOICES,
  factory: FACTORY_CHOICES,
  restaurant: KITCHEN_CHOICES,
  launch: LAUNCH_CHOICES,
} satisfies Record<WorldId, WorldChoices>;
