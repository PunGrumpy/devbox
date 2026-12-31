import { useEffect, useMemo, useRef, useSyncExternalStore } from "react";

import type { Machine } from "@/lib/machines";
import { askAgainMs, revsOf, withFolders } from "@/lib/setups-lists";
import { listsStore } from "@/lib/setups-lists-store";

const doNothing = () => null;

const stay = () => doNothing;

/**
 * `machines` with what each has in its skills folder, for the pages that judge by it. It asks the hub
 * for the lists while `isNeeded`, and again as soon as a machine says that its skills changed.
 */
export const useSetupMachines = (
  machines: readonly Machine[],
  isNeeded: boolean
) => {
  const { rows, why } = useSyncExternalStore(
    isNeeded ? listsStore.subscribe : stay,
    listsStore.getState,
    listsStore.getServerState
  );

  const all = useMemo(
    () => withFolders(machines, rows, why !== null),
    [machines, rows, why]
  );

  const revs = revsOf(machines);
  const asked = useRef(revs);
  const wait = isNeeded ? askAgainMs(all, rows) : null;

  useEffect(() => {
    if (asked.current !== revs) {
      asked.current = revs;
      void listsStore.refresh();
    }
  }, [revs]);

  useEffect(() => {
    if (wait === null) {
      return doNothing;
    }

    const timer = setInterval(() => {
      if (!document.hidden) {
        void listsStore.refresh();
      }
    }, wait);

    return () => {
      clearInterval(timer);
    };
  }, [wait]);

  return { machines: all, why: isNeeded ? why : null };
};
