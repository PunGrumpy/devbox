"use client";

import { useEffect, useMemo, useRef, useSyncExternalStore } from "react";

import type { Item } from "@/lib/attention";
import { looksOf } from "@/lib/look";
import type { Snapshot } from "@/lib/machines";
import { noticePlacesStore } from "@/lib/notice-places-store";
import type { ProjectsState } from "@/lib/projects-store";

/** Where the hub sends its notices, and whether it can save another address. Read again each time it has checked its machines, since that is when it sends any. */
export const useNoticePlaces = (generatedAt: string) => {
  const read = useRef(generatedAt);

  useEffect(() => {
    if (read.current !== generatedAt) {
      read.current = generatedAt;
      void noticePlacesStore.refresh();
    }
  }, [generatedAt]);

  const { rows, why } = useSyncExternalStore(
    noticePlacesStore.subscribe,
    noticePlacesStore.getState,
    noticePlacesStore.getServerState
  );

  return {
    canSave: rows?.canSave ?? true,
    places: rows?.places ?? null,
    why,
  };
};

/** Everything on the hub that needs a look. */
export const useLooks = (
  { generatedAt, machines, projectTroubles: troubles }: Snapshot,
  items: readonly Item[],
  { phase, projects }: ProjectsState,
  now: number
) => {
  const { places } = useNoticePlaces(generatedAt);

  const isWhole = phase === "ready";

  return useMemo(
    () =>
      looksOf({
        isWhole,
        items,
        machines,
        now,
        troubles,
        places: places ?? [],
        projects: projects ?? [],
      }),
    [isWhole, items, machines, now, places, projects, troubles]
  );
};
