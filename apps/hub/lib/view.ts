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

const OPEN_OR_SHUT = [{ key: "open" }, { key: "shut" }] as const;

/** Whether each of the sidebar's groups shows its pages. */
export const groupPreferences = {
  integrations: createPreference(
    () => localStorage,
    "devbox.side.integrations",
    OPEN_OR_SHUT
  ),
  machines: createPreference(
    () => localStorage,
    "devbox.side.machines",
    OPEN_OR_SHUT
  ),
  projects: createPreference(
    () => localStorage,
    "devbox.side.projects",
    OPEN_OR_SHUT
  ),
};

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
