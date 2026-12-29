import { HUB_PARTS } from "@/components/hub-parts";
import { createPart } from "@/lib/part";

/**
 * The Storage page's own code, which comes after the rest of the hub. It is handed what it shares
 * with other pages, so none of them pays for it.
 */
export const storagePart = createPart(async () => {
  const { storagePage } = await import("@/components/storage-code");

  return storagePage(HUB_PARTS);
});

/** What a machine's own page says of its storage, which no other page does. */
export const roomPart = createPart(async () => {
  const { machineRoom } = await import("@/components/machine-room-code");

  return machineRoom(HUB_PARTS);
});

/**
 * What Clear space needs outside Storage once somebody presses it: what goes, the clear itself, and
 * how it goes. A page that only shows the button pays for no more than that.
 */
export const clearPart = createPart(async () => {
  const { clearCode } = await import("@/components/clear-code");

  return clearCode(HUB_PARTS);
});
