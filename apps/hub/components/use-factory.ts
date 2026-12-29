import { useCallback, useMemo, useState } from "react";

import { useBoards } from "@/components/use-boards";
import { useSame } from "@/components/use-same";
import { fleetAgents } from "@/lib/agents";
import { allWork, keptAfter, NOTHING_KEPT, piecesIn } from "@/lib/factory";
import type { Machine } from "@/lib/machines";

interface Picked {
  readonly isOnFloor: boolean;
  readonly key: string;
}

/**
 * All the work the hub knows of on `machines`, in an order that holds from one report to the next,
 * with the agent in hand on the card and the piece a person picked. To pick a piece that needs a
 * person takes it in hand too, and to pick it again lets go of it.
 */
export const useFactory = (machines: readonly Machine[]) => {
  const [before, setBefore] = useState(NOTHING_KEPT);
  const [picked, setPicked] = useState<Picked | null>(null);

  const agents = useSame(useMemo(() => fleetAgents({ machines }), [machines]));
  const { hasBoard, tasks } = useBoards(machines);
  const kept = keptAfter(before, agents);

  if (kept !== before) {
    setBefore(kept);
  }

  const lines = useMemo(
    () => allWork(agents, tasks, kept),
    [agents, kept, tasks]
  );

  const pieces = useMemo(() => piecesIn(lines), [lines]);

  const take = useCallback((key: string) => {
    setBefore((had) =>
      had.queue.includes(key) && had.hand !== key ? { ...had, hand: key } : had
    );
  }, []);

  const pick = useCallback(
    (key: string, isOnFloor: boolean) => {
      setPicked((had) => (had?.key === key ? null : { isOnFloor, key }));
      take(key);
    },
    [take]
  );

  const letGo = useCallback(() => {
    setPicked(null);
  }, []);

  return {
    agents,
    hasBoard,
    kept,
    letGo,
    lines,
    pick,
    picked,
    pieces,
    take,
  };
};
