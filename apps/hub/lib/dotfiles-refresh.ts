import { shelfStore } from "@/lib/dotfiles-store";
import { setupsStore } from "@/lib/setups-store";

/** Asks again for the files the hub keeps and the setups that hold them, which a save changes both of. */
export const refreshFiles = async () => {
  await Promise.all([shelfStore.refresh(), setupsStore.refresh()]);
};
