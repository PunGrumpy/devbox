import { HUB_PARTS } from "@/components/hub-parts";
import { createPart } from "@/lib/part";

/**
 * What a new machine gets, on New machine. It comes after the rest of the hub, so no other page pays
 * for it.
 */
export const getsPart = createPart(async () => {
  const { newGets } = await import("@/components/gets-code");

  return newGets(HUB_PARTS);
});
