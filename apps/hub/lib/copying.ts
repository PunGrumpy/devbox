import { requestApply, requestCopy } from "@/lib/actions";
import type { ActionOutcome } from "@/lib/actions";
import { newestRun } from "@/lib/activity";
import { followRun } from "@/lib/follow-run";
import type { requestLog } from "@/lib/install";
import { machineNamed } from "@/lib/machines";
import type { Machine } from "@/lib/machines";
import { markSignedOut, until } from "@/lib/store";

import {
  waitsForRestart,
  whyStopped,
} from "../../../packages/machine/src/run-tail";

type Keys = ReadonlySet<string>;

/**
 * How far a machine is with a copy. `keys` are the rows it brings, none for a copy this page did not
 * ask for. `done` ended well by its log, and the machine has not said yet what it has now. `ended` is
 * by the machine's own report, which then says it too.
 */
export type Copying =
  | {
      /** Whether this page asks for another part once this one is done. */
      readonly hasMore: boolean;
      readonly keys: Keys;
      readonly phase: "asking";
    }
  | {
      readonly hasMore: boolean;
      readonly keys: Keys;
      /** The last line it printed, or null before the first. */
      readonly line: string | null;
      readonly phase: "going";
      readonly run: string;
      /** Why the page could not read how it goes just now, or null when it could. */
      readonly trouble: string | null;
    }
  | {
      readonly keys: Keys;
      readonly message: string;
      readonly phase: "refused";
    }
  | {
      readonly keys: Keys;
      readonly phase: "stopped";
      readonly run: string;
      /** Whether it waits for a yes to restart T3 Code, with agent sessions open in it. */
      readonly waits: boolean;
      readonly why: string | null;
    }
  | { readonly keys: Keys; readonly phase: "done"; readonly run: string }
  | {
      readonly at: string | null;
      readonly keys: Keys;
      readonly phase: "ended";
      readonly run: string;
    };

/** The rows that a copy brings, and the machine it goes to. */
export interface CopyBrings {
  readonly keys: readonly string[];
  readonly to: string;
}

/** A copy to start: the requests that carry it, one after the other. */
export interface CopyAsked<Ask> extends CopyBrings {
  readonly asks: readonly Ask[];
}

interface Seen {
  readonly line: string | null;
  readonly run: string;
}

interface Part {
  readonly hasMore: boolean;
  readonly keys: Keys;
}

interface Hub<Ask> {
  readonly copy: (to: string, ask: Ask) => Promise<ActionOutcome>;
  readonly onSignedOut: () => void;
  readonly read?: typeof requestLog;
  /** Reads the machines again until `to` reports that `run` ended, or that it took none. */
  readonly refresh: (to: string, run: string | null) => void;
}

type Copyings = ReadonlyMap<string, Copying>;

const NONE: Copyings = new Map();
const NO_KEYS: Keys = new Set();

/** Whether the machine is still at it, so that nothing asks it again. */
export const isCopying = (copying: Copying | null | undefined) =>
  copying?.phase === "asking" || copying?.phase === "going";

const runOf = (copying: Copying) => ("run" in copying ? copying.run : null);

/**
 * The copies this page asks for, or the changes to a machine's lists, by the machine they go to, as a
 * store React can follow. A copy goes on wherever in the hub the person goes meanwhile. One too big
 * for a request is asked for in turn: the next part goes once the one before it ended well, and none
 * after one that did not. One whose log the person may no longer read is let go of, and the machine's
 * reports say the rest. `join` follows one that runs there already, asked for before a reload or by
 * another page: a machine reports now and then, and its log tells each line and the end as they come.
 *
 * A copy that the hub sends by itself is told of here too. `expect` says that the hub was asked, and
 * whether the machine was free for it, and then `went`, `letGo` or `refuse` says what the hub made of it.
 */
export const createCopying = <Ask>(hub: Hub<Ask>) => {
  const listeners = new Set<() => void>();
  const stops = new Map<string, () => void>();
  const unreadable = new Set<string>();
  let copyings = NONE;

  const set = (next: Copyings) => {
    copyings = next;

    for (const listener of listeners) {
      listener();
    }
  };

  const put = (to: string, copying: Copying) => {
    set(new Map([...copyings, [to, copying]]));
  };

  const forget = (to: string) => {
    stops.delete(to);
    set(new Map([...copyings].filter(([name]) => name !== to)));
  };

  const signOut = () => {
    for (const stop of stops.values()) {
      stop();
    }

    stops.clear();
    unreadable.clear();
    set(NONE);
    hub.onSignedOut();
  };

  const follow = (
    to: string,
    { hasMore, keys }: Part,
    { line, run }: Seen,
    onDone: () => void
  ) => {
    put(to, { hasMore, keys, line, run, phase: "going", trouble: null });

    const stop = followRun({
      machine: to,
      onDenied: () => {
        unreadable.add(run);
        forget(to);
        hub.refresh(to, run);
      },
      onEnd: ({ log: { lines }, ok }) => {
        stops.delete(to);

        if (ok) {
          onDone();
        } else {
          put(to, {
            keys,
            run,
            phase: "stopped",
            waits: waitsForRestart(lines),
            why: whyStopped(lines),
          });
        }

        hub.refresh(to, run);
      },
      onRead: ({ lines, live, trouble }) => {
        put(to, {
          hasMore,
          keys,
          run,
          trouble,
          line: live ?? lines.at(-1) ?? null,
          phase: "going",
        });
      },
      onSignedOut: signOut,
      read: hub.read,
      run,
    });

    stops.set(to, stop);
  };

  const send = async (
    to: string,
    keys: Keys,
    [ask, ...later]: readonly Ask[]
  ) => {
    if (ask === undefined) {
      return;
    }

    const { message, ok, run, signedOut } = await hub.copy(to, ask);

    if (!isCopying(copyings.get(to))) {
      return;
    }

    if (signedOut) {
      signOut();
    } else if (!ok || run === null) {
      put(to, { keys, message, phase: "refused" });
      hub.refresh(to, null);
    } else {
      const hasMore = later.length > 0;

      follow(to, { hasMore, keys }, { run, line: null }, () => {
        if (hasMore) {
          void send(to, keys, later);
        } else {
          put(to, { keys, run, phase: "done" });
        }
      });
    }
  };

  return {
    expect: ({ keys, to }: CopyBrings) => {
      const isFree = !isCopying(copyings.get(to));

      if (isFree) {
        put(to, { hasMore: false, keys: new Set(keys), phase: "asking" });
      }

      return isFree;
    },
    forgetRefused: (to: string) => {
      if (copyings.get(to)?.phase === "refused") {
        forget(to);
      }
    },
    getCopyings: () => copyings,
    join: (to: string, seen: Seen) => {
      const followed = copyings.get(to);

      if (
        unreadable.has(seen.run) ||
        isCopying(followed) ||
        (followed !== undefined && runOf(followed) === seen.run)
      ) {
        return;
      }

      follow(to, { hasMore: false, keys: NO_KEYS }, seen, () => {
        put(to, { keys: NO_KEYS, phase: "done", run: seen.run });
      });
    },
    letGo: (to: string) => {
      if (copyings.get(to)?.phase === "asking") {
        forget(to);
      }
    },
    refuse: ({ keys, to }: CopyBrings, message: string) => {
      if (copyings.get(to)?.phase !== "going") {
        put(to, { message, keys: new Set(keys), phase: "refused" });
        hub.refresh(to, null);
      }
    },
    start: ({ asks, keys, to }: CopyAsked<Ask>) => {
      if (asks.length > 0 && !isCopying(copyings.get(to))) {
        const brought = new Set(keys);

        put(to, {
          hasMore: asks.length > 1,
          keys: brought,
          phase: "asking",
        });
        void send(to, brought, asks);
      }
    },
    subscribe: (listener: () => void) => {
      listeners.add(listener);

      return () => {
        listeners.delete(listener);
      };
    },
    went: ({ keys, to }: CopyBrings, run: string) => {
      if (copyings.get(to)?.phase === "asking") {
        const brought = new Set(keys);

        follow(
          to,
          { hasMore: false, keys: brought },
          { run, line: null },
          () => {
            put(to, { run, keys: brought, phase: "done" });
          }
        );
      }
    },
  };
};

type What = "apply" | "copy";

const reported = (to: Machine, what: What) => {
  const newest = newestRun(to);

  if (newest?.what !== what) {
    return null;
  }

  const { endedAt, id: run, status, tail } = newest;

  if (status === "running") {
    return {
      run,
      hasMore: false,
      keys: NO_KEYS,
      line: tail.at(-1) ?? null,
      phase: "going",
      trouble: null,
    } satisfies Copying;
  }

  return status === "failed"
    ? ({
        run,
        keys: NO_KEYS,
        phase: "stopped",
        waits: waitsForRestart(tail),
        why: whyStopped(tail),
      } satisfies Copying)
    : ({ run, at: endedAt, keys: NO_KEYS, phase: "ended" } satisfies Copying);
};

/**
 * How `to` stands with a copy, or with a change to its lists where `what` says so: as this page
 * follows it, or as the machine reports it when the page asked for none, was closed meanwhile, or
 * another run came after. Null when its newest run is another kind.
 */
export const copyingTo = (
  followed: Copying | undefined,
  to: Machine,
  what: What = "copy"
) => {
  if (followed === undefined) {
    return reported(to, what);
  }

  const run = runOf(followed);
  const newest = newestRun(to);

  if (run === null || newest === undefined || newest.id < run) {
    return followed;
  }

  if (newest.id > run) {
    return isCopying(followed) ? followed : reported(to, what);
  }

  return followed.phase === "done" && newest.status !== "running"
    ? reported(to, what)
    : followed;
};

const hasEnded = (machine: Machine | null, run: string) =>
  machine?.runs?.some(
    ({ id, status }) => id === run && status !== "running"
  ) === true;

const hub = {
  onSignedOut: markSignedOut,
  refresh: (to: string, run: string | null) => {
    void until(
      ({ machines }) =>
        run === null || hasEnded(machineNamed(machines, to), run)
    );
  },
};

export const copyingStore = createCopying({ ...hub, copy: requestCopy });

/** What this page takes off machines, or has them try again, followed as a copy is. */
export const applyingStore = createCopying({ ...hub, copy: requestApply });

export const getServerCopyings = () => NONE;
