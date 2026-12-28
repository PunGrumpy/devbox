"use client";

import { useEffect, useMemo, useRef, useSyncExternalStore } from "react";

import type { Waiting } from "@/lib/access";
import { accessStore } from "@/lib/access-store";
import type { Item } from "@/lib/attention";
import { looksOf } from "@/lib/look";
import type { Snapshot } from "@/lib/machines";
import { noticePlacesStore } from "@/lib/notice-places-store";
import type { ProjectsState } from "@/lib/projects-store";
import { may } from "@/lib/roles";
import type { Role } from "@/lib/roles";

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

const subscribeNothing = () => () => null;

const NOBODY: readonly Waiting[] = [];

const useRequests = (role: Role | undefined) =>
  useSyncExternalStore(
    may(role, "accept-request") ? accessStore.subscribe : subscribeNothing,
    () => accessStore.getState().rows?.requests ?? NOBODY,
    () => NOBODY
  );

/** Everything on the hub that needs a look from somebody with `role`. */
export const useLooks = (
  { generatedAt, machines, projectTroubles: troubles }: Snapshot,
  items: readonly Item[],
  { phase, projects }: ProjectsState,
  { now, role }: { readonly now: number; readonly role: Role | undefined }
) => {
  const requests = useRequests(role);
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
        requests: may(role, "accept-request") ? requests : NOBODY,
      }),
    [isWhole, items, machines, now, places, projects, requests, role, troubles]
  );
};
