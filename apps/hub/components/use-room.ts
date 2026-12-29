import { useEffect, useMemo, useSyncExternalStore } from "react";

import { clearPart } from "@/components/storage-part";
import type { Machine } from "@/lib/machines";
import { isLately, isOffered, withoutOf } from "@/lib/storage-brief";
import type { Standing } from "@/lib/storage-store";

const NONE: ReadonlyMap<string, Standing> = new Map();

const noStandings = () => NONE;

const reportOf = (machine: Machine, now: number) => {
  const { storage } = machine;

  if (storage === undefined || withoutOf(machine) !== null) {
    return "without";
  }

  return storage.state === "ready" &&
    storage.list !== null &&
    !isLately(storage, now)
    ? "ready"
    : "busy";
};

/**
 * How a machine's storage stands: `without` a list to act on, `ready` with one, or `busy` with a look,
 * a clear or what the last one came to. That is by its report alone until the code that follows a
 * clear is here, which comes at a press, and at once for a busy one.
 */
export const useRoom = (machine: Machine, now: number) => {
  const state = useSyncExternalStore(
    clearPart.follow,
    clearPart.getState,
    clearPart.getServerState
  );

  const code = state.kind === "there" ? state.part : null;
  const store = code?.storageStore;

  const standings = useSyncExternalStore(
    store?.subscribe ?? clearPart.follow,
    store?.getStandings ?? noStandings,
    noStandings
  );

  const report = reportOf(machine, now);

  const drawn = useMemo(
    () =>
      code === null
        ? null
        : { code, seen: code.seenOf(machine, standings, now) },
    [code, machine, now, standings]
  );

  useEffect(() => {
    if (report === "busy") {
      void clearPart.ask();
    }
  }, [report]);

  useEffect(() => {
    store?.join(machine);
    store?.settle(machine);
  }, [machine, store]);

  const kind = drawn?.seen.view.kind ?? report;

  return {
    drawn,
    canClear:
      drawn?.seen.canClear ??
      (report === "ready" && machine.storage?.goes.some(isOffered) === true),
    hasFailed: state.kind === "failed",
    kind: kind === "ready" || kind === "without" ? kind : "busy",
  } as const;
};

/** What {@link useRoom} knows of one machine. `drawn` is null until its code is here. */
export type Room = ReturnType<typeof useRoom>;
