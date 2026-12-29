"use client";

import { useSyncExternalStore } from "react";

import { Retry } from "@/components/list";
import { StorageSkeleton } from "@/components/skeleton-storage";
import type { StoragePage } from "@/components/storage-page";
import { createPart } from "@/lib/part";

const page = createPart(async () => await import("@/components/storage-page"));

/** Storage, in a file of its own, so a visitor of any other page pays nothing for it. */
export const Storage = (props: Parameters<typeof StoragePage>[0]) => {
  const state = useSyncExternalStore(
    page.subscribe,
    page.getState,
    page.getServerState
  );

  if (state.kind === "failed") {
    return (
      <Retry
        onRetry={() => {
          void page.again();
        }}
      >
        Storage did not load.
      </Retry>
    );
  }

  return state.kind === "there" ? (
    <state.part.StoragePage {...props} />
  ) : (
    <div aria-busy="true" inert>
      <StorageSkeleton />
    </div>
  );
};
