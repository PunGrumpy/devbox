import type { applyMark } from "@/lib/setup";

type Mark = ReturnType<typeof applyMark>;

type Marks = ReadonlyMap<string, Mark>;

const NONE: Marks = new Map();

/**
 * How the last Apply on each machine goes, by its name. The page of a machine follows its own, and
 * says so here for the mark on Users, which the sidebar lists outside that page.
 */
export const createApplying = () => {
  const listeners = new Set<() => void>();
  let marks = NONE;

  return {
    getServerState: () => NONE,
    getState: () => marks,
    note: (machine: string, mark: Mark) => {
      if ((marks.get(machine) ?? null) === mark) {
        return;
      }

      marks = new Map(marks).set(machine, mark);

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

/** The one the page follows. */
export const applyingStore = createApplying();
