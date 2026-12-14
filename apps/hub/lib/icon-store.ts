import type { Icons } from "@/lib/brand-icons";

let icons: Icons | null = null;
let loading: Promise<void> | null = null;
const listeners = new Set<() => void>();

const load = async () => {
  const { ICONS } = await import("@/lib/brand-icons");

  icons = ICONS;

  for (const listener of listeners) {
    listener();
  }
};

/** Starts loading the simple-icons marks, once, and tells every listener when they arrive. */
export const loadIcons = async () => {
  loading ??= load();
  await loading;
};

export const subscribeIcons = (listener: () => void) => {
  listeners.add(listener);
  void loadIcons();

  return () => {
    listeners.delete(listener);
  };
};

export const iconsNow = () => icons;
