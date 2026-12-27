"use client";

import { useEffect, useRef, useSyncExternalStore } from "react";

import { noticePlacesStore } from "@/lib/notice-places-store";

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
