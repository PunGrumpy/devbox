import type { SetRow } from "@/lib/dotfiles";

type Names = ReadonlyMap<string, string>;

const FIRST: Names = new Map([["devbox", "devbox"]]);

/**
 * What each set is called, for the top bar and the title of a page. The page of the sets fills it once
 * it knows, since only that page asks the hub for them.
 */
export const createSetNames = () => {
  const listeners = new Set<() => void>();
  let names = FIRST;

  return {
    getServerState: () => FIRST,
    getState: () => names,
    know: (sets: readonly Pick<SetRow, "id" | "name">[]) => {
      const now = new Map([
        ...FIRST,
        ...sets.map(({ id, name }) => [id, name] as const),
      ]);

      if (
        now.size === names.size &&
        [...now].every(([id, name]) => names.get(id) === name)
      ) {
        return;
      }

      names = now;

      for (const listener of listeners) {
        listener();
      }
    },
    subscribe: (listener: () => void) => {
      listeners.add(listener);

      return () => {
        listeners.delete(listener);
      };
    },
  };
};

export const setNames = createSetNames();
