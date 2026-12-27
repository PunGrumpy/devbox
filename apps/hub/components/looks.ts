"use client";

import { useEffect, useRef, useSyncExternalStore } from "react";

import type { Item } from "@/lib/attention";
import { looksOf } from "@/lib/look";
import type { Snapshot } from "@/lib/machines";
import { noticePlacesStore } from "@/lib/notice-places-store";
import type { Project } from "@/lib/projects";

/** Where the hub sends its notices, read again each time it has checked its machines, since that is when it sends any. */
export const useNoticePlaces = (generatedAt: string) => {
  const read = useRef(generatedAt);

  useEffect(() => {
    if (read.current !== generatedAt) {
      read.current = generatedAt;
      void noticePlacesStore.refresh();
    }
  }, [generatedAt]);

  return useSyncExternalStore(
    noticePlacesStore.subscribe,
    noticePlacesStore.getState,
    noticePlacesStore.getServerState
  );
};

/** Everything on the hub that needs a look. */
export const useLooks = (
  { generatedAt, machines, projectTroubles: troubles }: Snapshot,
  items: readonly Item[],
  projects: readonly Project[] | null,
  now: number
) => {
  const { rows } = useNoticePlaces(generatedAt);

  return looksOf({
    items,
    machines,
    now,
    troubles,
    places: rows ?? [],
    projects: projects ?? [],
  });
};
