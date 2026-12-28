import {
  useDeferredValue,
  useEffect,
  useMemo,
  useSyncExternalStore,
} from "react";

import type { SiteTalks } from "@/components/topology-talks";
import { untoldOf } from "@/lib/connections";
import { connectionsStore, getServerAnswers } from "@/lib/connections-store";
import { rowsOf } from "@/lib/talk-words";
import { tailnetText, talksOf, thingsAt } from "@/lib/talks";
import { idOf } from "@/lib/topology";
import type { Fleet, Graph, ThingName } from "@/lib/topology";

export const NOT_ASKED: SiteTalks = { answer: null, rows: [] };

const machineId = (name: string) =>
  idOf({ kind: "machine", machine: name, name });

interface TalksOver {
  readonly graph: Graph;
  readonly id: string | null;
  readonly isFew: boolean;
  readonly machines: Fleet["machines"];
  readonly mayAsk: boolean;
  readonly pick: ThingName | undefined;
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
 * one a person picked something on. `near` is what the picked thing talked to.
 */
export const useTalks = ({
  graph,
  id,
  isFew,
  machines,
  mayAsk,
  pick,
}: TalksOver) => {
  const asked = isFew
    ? machines
    : machines.filter(({ name }) => name === pick?.machine);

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

  const names = isFew ? machines.map(({ name }) => name).join("\n") : "";

  const bySite = useMemo(
    () =>
      new Map(
        names.split("\n").map((name) => [
          name,
          {
            answer: answers.get(name) ?? null,
            rows: rowsOf(talks, name, null),
          } satisfies SiteTalks,
        ])
      ),
    [answers, names, talks]
  );

  const on = pick?.machine;

  const picked = useMemo(
    () =>
      on === undefined || id === null
        ? NOT_ASKED
        : {
            answer: answers.get(on) ?? null,
            rows: rowsOf(talks, on, id.startsWith("machine/") ? null : id),
          },
    [answers, id, on, talks]
  );

  const near = useMemo(
    () =>
      picked.rows.length === 0
        ? null
        : new Set(
            picked.rows.flatMap(({ other }) =>
              other.kind === "machine"
                ? [machineId(other.machine), ...thingsAt(other)]
                : []
            )
          ),
    [picked]
  );

  const ids = isFew ? [...graph.things.keys()].join("\n") : "";
  const kept = useMemo(() => new Set(ids.split("\n")), [ids]);

  return {
    bySite: isFew && mayAsk ? bySite : null,
    onMap: isFew ? kept : graph.things,
    near,
    picked,
  };
};
