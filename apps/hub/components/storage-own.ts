import { hub } from "@/components/storage-hub";
import { storageOps } from "@/lib/storage-ops";
import { createStorageStore } from "@/lib/storage-store";

let made: ReturnType<typeof createStorageStore> | null = null;

/** The one store of what a person chose and asked for on Storage, wherever in the hub that was. */
export const storageStore = () => {
  const { followRun, markSignedOut: onSignedOut, newestRun, until } = hub();

  made ??= createStorageStore({
    ...storageOps(hub()),
    followRun,
    newestRun,
    onSignedOut,
    until,
  });

  return made;
};
