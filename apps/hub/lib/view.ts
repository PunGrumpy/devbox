export const VIEWS = [
  { key: "table", label: "Table" },
  { key: "cards", label: "Cards" },
] as const;

export type View = (typeof VIEWS)[number]["key"];

const KEY = "devbox.view";
const FIRST: View = "table";
const FIRST_NARROW: View = "cards";

const isView = (value: string | null): value is View =>
  VIEWS.some(({ key }) => key === value);

export const createViewPreference = (
  storage: () => Pick<Storage, "getItem" | "setItem">,
  narrow: () => boolean = () => false
) => {
  const listeners = new Set<() => void>();
  let unsaved: View | null = null;

  const saved = () => {
    try {
      const value = storage().getItem(KEY);

      return isView(value) ? value : null;
    } catch {
      return null;
    }
  };

  return {
    choose: (view: View) => {
      try {
        storage().setItem(KEY, view);
        unsaved = null;
      } catch {
        unsaved = view;
      }

      for (const listener of listeners) {
        listener();
      }
    },
    getServerView: () => FIRST,
    getView: () => unsaved ?? saved() ?? (narrow() ? FIRST_NARROW : FIRST),
    subscribe: (listener: () => void) => {
      listeners.add(listener);

      return () => {
        listeners.delete(listener);
      };
    },
  };
};

export const viewPreference = createViewPreference(
  () => localStorage,
  () => !matchMedia("(min-width: 46rem)").matches
);
