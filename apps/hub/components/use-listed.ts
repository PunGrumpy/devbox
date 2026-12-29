"use client";

import { useSyncExternalStore } from "react";

import { isListed } from "@/lib/nav";
import { router } from "@/lib/route";
import type { Route } from "@/lib/route";
import { hiddenAreas } from "@/lib/view";

/**
 * Tells whether the sidebar lists an area while `route` shows. Settings changes nothing of that, so
 * the list that leaves for it, and comes back after it, is the one of the page behind it.
 */
export const useListed = (route: Route) => {
  const hidden = useSyncExternalStore(
    hiddenAreas.subscribe,
    hiddenAreas.get,
    hiddenAreas.getServer
  );

  const outside = useSyncExternalStore(
    router.subscribe,
    router.getOutside,
    router.getServerRoute
  );

  const open = route.kind === "settings" ? outside : route;

  return (to: Route) => isListed(to, hidden, open);
};
