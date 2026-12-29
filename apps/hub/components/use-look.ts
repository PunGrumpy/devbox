import { useSyncExternalStore } from "react";

import { factoryLook } from "@/lib/factory-look";

/** How this browser has the Factory drawn, as it is now. */
export const useLook = () =>
  useSyncExternalStore(factoryLook.subscribe, factoryLook.get, factoryLook.get);

/** The look a person has, whatever they point at now, and whether there is a change to take back. */
export const useKeptLook = () => ({
  canUndo: useSyncExternalStore(
    factoryLook.subscribe,
    factoryLook.canUndo,
    factoryLook.canUndo
  ),
  kept: useSyncExternalStore(
    factoryLook.subscribe,
    factoryLook.kept,
    factoryLook.kept
  ),
});
