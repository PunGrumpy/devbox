import { HasPanel } from "@/components/has";
import { lend } from "@/components/has-hub";
import type { HubParts } from "@/components/hub-parts";

/** What a machine has, for a hub that lends it `parts` of itself. */
export const hasPanel = (parts: HubParts) => {
  lend(parts);

  return HasPanel;
};
