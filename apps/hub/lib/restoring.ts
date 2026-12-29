import { followRun } from "@/lib/follow-run";
import type { requestLog } from "@/lib/install";
import { requestMemoryRestore } from "@/lib/memory-ops";
import { markSignedOut } from "@/lib/store";

/** How far a machine is with the backup of agent memory this page asked it to restore. */
export type Restoring =
  | { readonly phase: "asking" }
  | { readonly phase: "done"; readonly run: string }
  | { readonly phase: "failed"; readonly run: string }
  | {
      readonly phase: "going";
      readonly run: string;
      /** Why the page could not read how it goes just now, or null when it could. */
      readonly trouble: string | null;
    }
  | { readonly message: string; readonly phase: "refused" };

interface Hub {
  readonly onSignedOut: () => void;
  readonly read?: typeof requestLog;
  readonly restore: typeof requestMemoryRestore;
}

type Restorings = ReadonlyMap<string, Restoring>;

const NONE: Restorings = new Map();

/** Whether a machine is still at it, so that nothing asks it for another. */
export const isRestoring = (restoring: Restoring | undefined) =>
  restoring?.phase === "asking" || restoring?.phase === "going";

/**
 * The backups of agent memory this page has machines restore, by machine, as a store React can
 * follow. It follows each run wherever in the hub the person goes meanwhile, and keeps how it ended
 * until `forget`, since only that says which folder it is in.
 */
export const createRestoring = (hub: Hub) => {
  const listeners = new Set<() => void>();
  const stops = new Map<string, () => void>();
  let restorings = NONE;

  const set = (next: Restorings) => {
    restorings = next;

    for (const listener of listeners) {
      listener();
    }
  };

  const put = (name: string, restoring: Restoring) => {
    set(new Map([...restorings, [name, restoring]]));
  };

  const forget = (name: string) => {
    set(new Map([...restorings].filter(([known]) => known !== name)));
  };

  const signOut = () => {
    for (const stop of stops.values()) {
      stop();
    }

    stops.clear();
    set(NONE);
    hub.onSignedOut();
  };

  const follow = (machine: string, run: string) => {
    put(machine, { run, phase: "going", trouble: null });

    const stop = followRun({
      onDenied: () => {
        stops.delete(machine);
        forget(machine);
      },
      onEnd: ({ ok }) => {
        stops.delete(machine);
        put(machine, { run, phase: ok ? "done" : "failed" });
      },
      onRead: ({ trouble }) => {
        put(machine, { run, trouble, phase: "going" });
      },
      onSignedOut: signOut,
      read: hub.read,
      machine,
      run,
    });

    stops.set(machine, stop);
  };

  return {
    forget,
    getRestorings: () => restorings,
    restore: async (machine: string, snapshot: string) => {
      if (isRestoring(restorings.get(machine))) {
        return;
      }

      put(machine, { phase: "asking" });

      const outcome = await hub.restore(machine, snapshot);

      if (outcome.ok) {
        follow(machine, outcome.value);
      } else if (outcome.signedOut) {
        signOut();
      } else {
        put(machine, { message: outcome.message, phase: "refused" });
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

export const restoringStore = createRestoring({
  onSignedOut: markSignedOut,
  restore: requestMemoryRestore,
});

export const getServerRestorings = () => NONE;
