import { READINGS } from "@/lib/readings";
import { SPANS } from "@/lib/usage";

/**
 * One choice among `options` that this browser remembers under `key`, as a store React can follow.
 * The first option holds until the person picks another, and a browser that keeps nothing still
 * keeps the choice for as long as the page is open.
 */
export const createPreference = <Key extends string>(
  storage: () => Pick<Storage, "getItem" | "setItem">,
  key: string,
  options: readonly [{ readonly key: Key }, ...{ readonly key: Key }[]]
) => {
  const listeners = new Set<() => void>();
  const [{ key: first }] = options;
  let unsaved: Key | null = null;

  const saved = () => {
    try {
      const value = storage().getItem(key);

      return options.find((option) => option.key === value)?.key ?? null;
    } catch {
      return null;
    }
  };

  return {
    choose: (chosen: Key) => {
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
    get: () => unsaved ?? saved() ?? first,
    getServer: () => first,
    subscribe: (listener: () => void) => {
      listeners.add(listener);

      return () => {
        listeners.delete(listener);
      };
    },
  };
};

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
