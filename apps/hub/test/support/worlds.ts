import { OWN_CHOICES } from "@/lib/factory-look";
import { boxWorks } from "@/world/boxes";
import { nightMarket } from "@/world/market";

/** Each world a person can open. */
export const SKINS = [
  ["the night market", nightMarket],
  ["Box works", boxWorks],
] as const;

/** Each world in each of its tones. */
export const TOWNS = [
  ["the night market", nightMarket, OWN_CHOICES],
  ["the neon market", nightMarket, { ...OWN_CHOICES, tone: "neon" }],
  ["Box works", boxWorks, OWN_CHOICES],
  ["the blueprint", boxWorks, { ...OWN_CHOICES, tone: "blueprint" }],
] as const;
