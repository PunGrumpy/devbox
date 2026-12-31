import {
  useDeferredValue,
  useEffect,
  useMemo,
  useSyncExternalStore,
} from "react";

import { connectionsStore, getServerAnswers } from "@/lib/connections-store";
import type { Answer } from "@/lib/connections-store";
import { untoldOf } from "@/lib/connections-untold";
import { rowsOf } from "@/lib/talk-words";
import type { TalkRow } from "@/lib/talk-words";
import { tailnetText, talksOf } from "@/lib/talks";
import type { Fleet, Graph, PickName } from "@/lib/topology";

/** What is known of the talks of one machine, or of one thing on it. */
export interface SiteTalks {
  readonly answer: Answer | null;
  readonly rows: readonly TalkRow[];
}

const NOT_ASKED: SiteTalks = { answer: null, rows: [] };

interface TalksOver {
  readonly graph: Graph;
  readonly id: string | null;
  readonly isFew: boolean;
  readonly machines: Fleet["machines"];
  readonly mayAsk: boolean;
  readonly pick: PickName | undefined;
}

const useAnswers = (names: string) => {
  useEffect(
    () => connectionsStore.follow(names.split("\n").filter(Boolean)),
    [names]
  );

  return useDeferredValue(
    useSyncExternalStore(
      connectionsStore.subscribe,
      connectionsStore.getAnswers,
      getServerAnswers
    )
  );
};

/**
 * Whom the machines of the map talk to. The hub asks each of a few machines, and of many only the
 * one a person picked something on. `picked` is what the picked thing talked to.
 */
export const useTalks = ({
  graph,
  id,
  isFew,
  machines,
  mayAsk,
  pick,
}: TalksOver) => {
  const on = pick !== undefined && "machine" in pick ? pick.machine : null;
  const asked = isFew ? machines : machines.filter(({ name }) => name === on);

  const answers = useAnswers(
    asked
      .flatMap((each) => (mayAsk && untoldOf(each) === null ? [each.name] : []))
      .join("\n")
  );

  const tailnet = tailnetText(machines);

  const talks = useMemo(
    () =>
      talksOf(
        new Map(
          [...answers].flatMap(([name, { told }]) =>
            mayAsk && told !== null ? [[name, told] as const] : []
          )
        ),
        tailnet
      ),
    [answers, mayAsk, tailnet]
  );

  const picked = useMemo(
    () =>
      on === null || id === null
        ? NOT_ASKED
        : {
            answer: answers.get(on) ?? null,
            rows: rowsOf(talks, on, id.startsWith("machine/") ? null : id),
          },
    [answers, id, on, talks]
  );

  const ids = isFew ? [...graph.things.keys()].join("\n") : "";
  const kept = useMemo(() => new Set(ids.split("\n")), [ids]);

  return { onMap: isFew ? kept : graph.things, picked, talks };
};
