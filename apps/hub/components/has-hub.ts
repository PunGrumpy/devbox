import type { HubParts } from "@/components/hub-parts";

let lent: HubParts | null = null;

/** Takes the parts of the hub that this panel uses, before any of it is drawn. */
export const lend = (parts: HubParts) => {
  lent = parts;
};

/** The parts of the hub that this panel uses. Its files do not import these themselves. */
export const hub = () => {
  if (lent === null) {
    throw new Error("What a machine has got no parts of the hub yet.");
  }

  return lent;
};
