import { useSyncExternalStore } from "react";

import type { Topology } from "@/components/topology";

type Page = typeof Topology | "failed" | null;

let page: Page = null;
let loading: Promise<void> | null = null;
const listeners = new Set<() => void>();

const settle = (next: Page) => {
  page = next;

  for (const listener of listeners) {
    listener();
  }
};

const load = async () => {
  try {
    const loaded = await import("@/components/topology");

    settle(loaded.Topology);
  } catch {
    loading = null;
    settle("failed");
  }
};

/**
 * Loads the page of the map, once, and again after it failed. The map comes on its own, as it is
 * larger than every other page and most people open another one.
 */
export const loadTopology = async () => {
  loading ??= load();
  await loading;
};

const subscribe = (listener: () => void) => {
  listeners.add(listener);

  return () => {
    listeners.delete(listener);
  };
};

const now = () => page;

/** The page of the map as it is loaded now. */
export const useTopologyPage = () => useSyncExternalStore(subscribe, now, now);
