import { useState, useSyncExternalStore } from "react";

import { applyingStore } from "@/lib/applying";
import type { Item } from "@/lib/attention";
import type { Snapshot } from "@/lib/machines";
import { isMissing, NOTHING_PICKED, pickedAt, placesOf } from "@/lib/places";
import type { Picked, ThingRoute } from "@/lib/places";
import type { ProjectsState } from "@/lib/projects-store";
import type { Route } from "@/lib/route";

const usePicked = (route: Route) => {
  const [picked, setPicked] = useState<Picked>(NOTHING_PICKED);
  const next = pickedAt(picked, route);

  if (next !== picked) {
    setPicked(next);
  }

  return next;
};

/** What a person last picked on the machine at `route`, and how to read the places of any one thing. */
export const usePlaces = (
  route: Route,
  items: readonly Item[],
  { projects }: ProjectsState,
  { machines, projectTroubles }: Snapshot
) => {
  const picked = usePicked(route);

  const applying = useSyncExternalStore(
    applyingStore.subscribe,
    applyingStore.getState,
    applyingStore.getServerState
  );

  return {
    picked,
    placesAt: (to: ThingRoute) => {
      const places = placesOf(
        to,
        {
          items,
          machines,
          projects,
          applying: to.kind === "machine" ? applying.get(to.name) : null,
          troubles: projectTroubles,
        },
        picked
      );

      return isMissing(to, { machines, projects })
        ? { ...places, places: [] }
        : places;
    },
  };
};
