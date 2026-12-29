import type { EntryId } from "@/lib/market-ids";

/**
 * How far a form in the add dialog is. `going` waits for an answer, `stopped` got one that says no,
 * and `held` shows something the hub never shows again, which only a press on its button puts away.
 */
export type AddPhase = "done" | "going" | "held" | "idle" | "stopped";

/** One entry somebody adds. */
export interface Adding {
  /**
   * Where its dialog is: `open` over the page, `hidden` with a form in it that waits for an answer or
   * got a no since, or `leaving`, which it is while it fades out.
   */
  readonly at: "hidden" | "leaving" | "open";
  /** The machine it was asked for, or null where the person picks. */
  readonly machine: string | null;
  readonly phase: AddPhase;
  /** Which opening it is, so that a dialog opened anew starts empty. */
  readonly turn: number;
}

type Addings = ReadonlyMap<EntryId, Adding>;

const NONE: Addings = new Map();

/**
 * What a person is adding, by entry, as a store React can follow. One dialog is open at a time. One
 * closed while its form waits for an answer stays hidden, so that the answer is not lost: it goes
 * once that is a yes, and waits for the person where it is a no.
 */
export const createAdding = () => {
  const listeners = new Set<() => void>();
  let addings = NONE;
  let turns = 0;

  const set = (next: Addings) => {
    addings = next;

    for (const listener of listeners) {
      listener();
    }
  };

  const put = (id: EntryId, adding: Adding) => {
    set(new Map([...addings, [id, adding]]));
  };

  const drop = (id: EntryId) => {
    set(new Map([...addings].filter(([each]) => each !== id)));
  };

  const close = () => {
    for (const [id, adding] of addings) {
      if (adding.at === "open") {
        put(id, {
          ...adding,
          at: adding.phase === "going" ? "hidden" : "leaving",
        });
      }
    }
  };

  return {
    close,
    clear: () => {
      if (addings.size > 0) {
        set(NONE);
      }
    },
    getAddings: () => addings,
    getServerAddings: () => NONE,
    gone: (id: EntryId) => {
      if (addings.get(id)?.at === "leaving") {
        drop(id);
      }
    },
    open: (id: EntryId, machine: string | null = null) => {
      close();

      const waiting = addings.get(id);

      if (waiting?.at === "hidden") {
        put(id, { ...waiting, at: "open" });

        return;
      }

      turns += 1;
      put(id, { machine, at: "open", phase: "idle", turn: turns });
    },
    report: (id: EntryId, phase: AddPhase) => {
      const adding = addings.get(id);

      if (adding === undefined || adding.phase === phase) {
        return;
      }

      if (adding.at === "hidden" && (phase === "done" || phase === "idle")) {
        drop(id);
      } else {
        put(id, { ...adding, phase });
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

export const addingStore = createAdding();
