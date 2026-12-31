import type { WorldId } from "@/lib/factory-look";
import type { WorldChoices } from "@/world/choices";
import { HQ_CHOICES } from "@/world/hq/choices";
import { LAUNCH_CHOICES } from "@/world/launch/choices";
import { MARKET_CHOICES } from "@/world/market/choices";

/** What a person can pick in each world. */
export const CHOICES = {
  hq: HQ_CHOICES,
  launch: LAUNCH_CHOICES,
  market: MARKET_CHOICES,
} satisfies Record<WorldId, WorldChoices>;
