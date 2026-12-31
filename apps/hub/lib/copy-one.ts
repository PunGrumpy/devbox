import {
  agentStand,
  appStand,
  nameOf,
  toolStand,
  verdictOf,
} from "@/lib/copy-setup";
import type { CopyRow, SetupCopy } from "@/lib/copy-setup";
import type { Machine } from "@/lib/machines";
import { AGENTS, APPS, toolName } from "@/lib/recipe";
import type { Tick } from "@/lib/recipe";

/** One agent, app or tool, as the Marketplace adds it to a machine. */
export type OneTick = Exclude<Tick, { readonly kind: "skills" }>;

const oneStand = (tick: OneTick, to: Machine, key: string) => {
  const onto = { leftOut: new Set<string>(), to };

  if (tick.kind === "agents") {
    return agentStand(onto, tick.id, key);
  }

  return tick.kind === "tools"
    ? toolStand(onto, tick.id, key)
    : appStand(onto, { id: tick.id, name: nameOf(APPS, tick.id) }, key);
};

/** What names `tick` among the rows of a copy. */
export const keyOfTick = ({ id, kind }: OneTick) => `${kind}/${id}`;

/** A copy that brings `tick` alone to `to`, whether or not another machine has it. */
export const oneCopy = (tick: OneTick, to: Machine) => {
  const key = keyOfTick(tick);

  const row: CopyRow = {
    key,
    kind: tick.kind,
    mark: tick.id,
    name:
      tick.kind === "tools"
        ? toolName(tick.id)
        : nameOf([...AGENTS, ...APPS], tick.id),
    of: null,
    stand: oneStand(tick, to, key),
  };

  const groups = [{ kind: tick.kind, note: null, rows: [row] }];

  return { groups, stays: [], verdict: verdictOf(groups) } satisfies SetupCopy;
};
