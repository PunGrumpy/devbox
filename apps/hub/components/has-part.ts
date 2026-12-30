import { HUB_PARTS } from "@/components/hub-parts";
import { createPart } from "@/lib/part";

/**
 * What a machine has, on its Users tab. It comes after the rest of the hub, so no other page pays
 * for it.
 */
export const hasPart = createPart(async () => {
  const { hasPanel } = await import("@/components/has-code");

  return hasPanel(HUB_PARTS);
});
