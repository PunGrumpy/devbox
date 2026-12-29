import type { SetRow, Shelf, VersionRow } from "@/lib/dotfiles";

interface JustSaved extends Pick<SetRow, "id" | "name"> {
  readonly version: VersionRow;
}

const withVersion = (row: SetRow, { name, version }: JustSaved) =>
  ({
    ...row,
    name,
    versions: [version, ...row.versions.filter(({ n }) => n < version.n)],
  }) satisfies SetRow;

/** `shelf` with a version the hub kept after it said what it has. */
export const withSaved = (shelf: Shelf, saved: JustSaved) => {
  const { id, name, version } = saved;
  const isKnown = shelf.sets.some((row) => row.id === id);

  return {
    ...shelf,
    sets: isKnown
      ? shelf.sets.map((row) => (row.id === id ? withVersion(row, saved) : row))
      : [...shelf.sets, { id, name, kind: "own", versions: [version] }],
  } satisfies Shelf;
};

/**
 * What the hub keeps, as the page last heard it with what was saved since on top, so a save shows at
 * once. The next list the hub gives is right by itself, and takes the place of the two.
 */
export const createSaves = () => {
  const listeners = new Set<() => void>();
  let on: { readonly over: Shelf; readonly shelf: Shelf } | null = null;

  return {
    add: (over: Shelf | null, saved: JustSaved) => {
      if (over !== null) {
        const from = on?.over === over ? on.shelf : over;
        on = { over, shelf: withSaved(from, saved) };

        for (const listener of listeners) {
          listener();
        }
      }
    },
    getState: () => on,
    subscribe: (listener: () => void) => {
      listeners.add(listener);

      return () => {
        listeners.delete(listener);
      };
    },
  };
};
