import type { HubParts } from "@/components/hub-parts";
import { MachineRoom } from "@/components/machine-room";
import { lend } from "@/components/storage-hub";

/** What a machine's own page says of its storage, for a hub that lends it `parts` of itself. */
export const machineRoom = (parts: HubParts) => {
  lend(parts);

  return MachineRoom;
};
