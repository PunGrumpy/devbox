import { READINGS } from "@/lib/readings";
import { restWhile } from "@/lib/rest";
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

/** How a folded sidebar stands: slid back over the page, slid away again, or never brought back. */
export type Peek = "open" | "shut" | null;

const peekListeners = new Set<() => void>();
const NO_PEEK: Peek = null;
let peekNow: Peek = NO_PEEK;

/**
 * Whether a folded sidebar has slid back over the page, for a pointer that rests on the window's
 * left edge. It lasts no longer than the page does.
 */
export const sidePeek = {
  get: () => peekNow,
  getServer: () => NO_PEEK,
  set: (peek: Peek) => {
    if (peek !== peekNow) {
      peekNow = peek;

      for (const listener of peekListeners) {
        listener();
      }
    }
  },
  subscribe: (listener: () => void) => {
    peekListeners.add(listener);

    return () => {
      peekListeners.delete(listener);
    };
  },
};

/** Folds the sidebar away when it shows, and shows it when it is folded. */
export const toggleSide = () => {
  void restWhile(() => {
    sidePeek.set(null);
    sidePreference.choose(
      sidePreference.get() === "folded" ? "shown" : "folded"
    );
  });
};
