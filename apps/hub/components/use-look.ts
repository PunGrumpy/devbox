import { useSyncExternalStore } from "react";

import { factoryLook } from "@/lib/factory-look";

/** How this browser has the Factory drawn, as it is now. */
export const useLook = () =>
  useSyncExternalStore(factoryLook.subscribe, factoryLook.get, factoryLook.get);
