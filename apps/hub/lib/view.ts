import { SPANS, USAGES } from "@/lib/usage";

export const VIEWS = [
  { key: "table", label: "Table" },
  { key: "cards", label: "Cards" },
] as const;

export type View = (typeof VIEWS)[number]["key"];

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

export const createViewPreference = (
  storage: () => Pick<Storage, "getItem" | "setItem">
) => createPreference(storage, "devbox.view", VIEWS);

export const viewPreference = createViewPreference(() => localStorage);

/** Which reading the Usage chart on a machine's page shows. */
export const usagePreference = createPreference(
  () => localStorage,
  "devbox.usage",
  USAGES
);

/** How far back the Usage chart on a machine's page looks. */
export const spanPreference = createPreference(
  () => localStorage,
  "devbox.span",
  SPANS
);

const WIDE = "(min-width: 46rem)";

/**
 * Whether the page is wide enough for its sidebar, as a store React can follow. Narrower, the
 * machine list is one row of two lines for each machine, whatever view was chosen.
 */
export const wideScreen = {
  getServerWide: () => true,
  getWide: () => matchMedia(WIDE).matches,
  subscribe: (listener: () => void) => {
    const query = matchMedia(WIDE);
    query.addEventListener("change", listener);

    return () => {
      query.removeEventListener("change", listener);
    };
  },
};
