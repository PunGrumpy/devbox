import { HUB_PARTS } from "@/components/hub-parts";
import { createPart } from "@/lib/part";

/**
 * The Factory page's own code, which comes after the rest of the hub. It is handed what it shares
 * with other pages, so none of them pays for it.
 */
export const factoryPart = createPart(async () => {
  const { factoryPage } = await import("@/components/factory-code");

  return factoryPage(HUB_PARTS);
});
