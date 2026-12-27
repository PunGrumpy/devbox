import type { ProjectName } from "@/lib/projects";

/** Secrets typed with a new project that its machine does not have, by name. */
export interface Unwritten extends ProjectName {
  readonly secrets: readonly string[];
  readonly why: string;
}

const NONE: readonly Unwritten[] = [];

const isOf = (one: ProjectName, other: ProjectName) =>
  one.machine === other.machine && one.name === other.name;

/**
 * The secrets no machine took, kept until the person has seen them: they are sent after the form's
 * page may be gone, so no page of its own could say it. It holds names and never a value.
 */
export const createUnwrittenStore = () => {
  const listeners = new Set<() => void>();
  let state = NONE;

  const set = (next: readonly Unwritten[]) => {
    state = next;

    for (const listener of listeners) {
      listener();
    }
  };

  return {
    add: (unwritten: Unwritten) => {
      set([...state.filter((each) => !isOf(each, unwritten)), unwritten]);
    },
    drop: (project: ProjectName) => {
      set(state.filter((each) => !isOf(each, project)));
    },
    getServerState: () => NONE,
    getState: () => state,
    wrote: (project: ProjectName, name: string) => {
      set(
        state.flatMap((each) => {
          const secrets = each.secrets.filter((secret) => secret !== name);

          if (!isOf(each, project)) {
            return [each];
          }

          return secrets.length === 0 ? [] : [{ ...each, secrets }];
        })
      );
    },
    subscribe: (listener: () => void) => {
      listeners.add(listener);

      return () => {
        listeners.delete(listener);
      };
    },
  };
};

export const unwrittenStore = createUnwrittenStore();
