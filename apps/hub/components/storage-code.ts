import type { HubParts } from "@/components/hub-parts";
import { lend } from "@/components/storage-hub";
import { StoragePage } from "@/components/storage-page";

/** The Storage page, for a hub that lends it `parts` of itself. */
export const storagePage = (parts: HubParts) => {
  lend(parts);

  return StoragePage;
};
