import { lend } from "@/components/has-hub";
import type { HubParts } from "@/components/hub-parts";
import { NewGets } from "@/components/new-gets";

/** What a new machine gets, for a hub that lends it `parts` of itself. */
export const newGets = (parts: HubParts) => {
  lend(parts);

  return NewGets;
};
