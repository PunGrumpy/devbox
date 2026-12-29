import { READINGS } from "@/lib/readings";
import { SPANS } from "@/lib/usage";

type Keeper = () => Pick<Storage, "getItem" | "setItem">;

const createKept = <Value extends string>(
  storage: Keeper,
  key: string,
  read: (kept: string | null) => Value
) => {
  const listeners = new Set<() => void>();
  let unsaved: Value | null = null;

  const saved = () => {
    try {
      return read(storage().getItem(key));
    } catch {
      return read(null);
    }
  };

  return {
    choose: (chosen: Value) => {
      try {
        storage().setItem(key, chosen);
        unsaved = null;
      } catch {
        unsaved = chosen;
      }

      for (const listener of listeners) {
        listener();
      }
    },
    get: () => unsaved ?? saved(),
    getServer: () => read(null),
    subscribe: (listener: () => void) => {
      listeners.add(listener);

      return () => {
        listeners.delete(listener);
      };
    },
  };
};

/**
 * One choice among `options` that this browser remembers under `key`, as a store React can follow.
 * The first option holds until the person picks another, and a browser that keeps nothing still
 * keeps the choice for as long as the page is open.
 */
export const createPreference = <Key extends string>(
  storage: Keeper,
  key: string,
  options: readonly [{ readonly key: Key }, ...{ readonly key: Key }[]]
) =>
  createKept(
    storage,
    key,
    (kept) => (options.find((option) => option.key === kept) ?? options[0]).key
  );

/** The page's colours: as the system has them, or one of the two whatever the system says. */
export const THEMES = [
  { key: "system", label: "System" },
  { key: "light", label: "Light" },
  { key: "dark", label: "Dark" },
] as const;

export type Theme = (typeof THEMES)[number]["key"];

/** Which of the two themes the page wears. The layout reads the same key before the first paint. */
export const themePreference = createPreference<Theme>(
  () => localStorage,
  "devbox.theme",
  THEMES
);

/** Which reading a machine's Overview charts. */
export const usagePreference = createPreference(
  () => localStorage,
  "devbox.usage",
  READINGS
);

/** How far back that chart looks. */
export const spanPreference = createPreference(
  () => localStorage,
  "devbox.span",
  SPANS
);

/** Whether the sidebar stands beside the page or is folded away, on a window wide enough for it. */
export const sidePreference = createPreference(
  () => localStorage,
  "devbox.side",
  [{ key: "shown" }, { key: "folded" }]
);

/**
 * The addresses of the areas the person took out of the sidebar, with a space between two. The
 * layout reads the same key before the first paint.
 */
export const hiddenAreas = createKept(
  () => localStorage,
  "devbox.hidden",
  (kept) => kept ?? ""
);
