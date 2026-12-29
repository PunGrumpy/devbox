import { lend } from "@/components/factory-hub";
import { FactoryPage } from "@/components/factory-page";
import type { HubParts } from "@/components/hub-parts";

/** The Factory page, for a hub that lends it `parts` of itself. */
export const factoryPage = (parts: HubParts) => {
  lend(parts);

  return FactoryPage;
};
