import { machineAgents } from "@/lib/agents";
import { worstOf } from "@/lib/attention";
import type { Item } from "@/lib/attention";
import { countWords } from "@/lib/host";
import type { Machine } from "@/lib/machines";
import type { Row } from "@/lib/table";

/** A machine that needs a look, as Home's tile shows it. */
export interface Flagged {
  /** The most urgent thing about it. */
  readonly item: Item;
  /** How many other things about it need a look. */
  readonly more: number;
  readonly row: Row;
}

/**
 * The fleet as Home shows it: the machines that need a look, in the order `items` raises them,
 * which `attention` gives most urgent first, then the rest, in the order of `rows`.
 */
export const homeFleet = (rows: readonly Row[], items: readonly Item[]) => {
  const byName = new Map(rows.map((row) => [row.machine.name, row]));
  const counts = new Map<string, number>();

  for (const { machine } of items) {
    counts.set(machine, (counts.get(machine) ?? 0) + 1);
  }

  const worst = worstOf(items);

  const flagged = [...worst].flatMap(([name, item]) => {
    const row = byName.get(name);

    return row === undefined
      ? []
      : [{ item, row, more: (counts.get(name) ?? 1) - 1 } satisfies Flagged];
  });

  return {
    flagged,
    fine: rows.filter(({ machine }) => !worst.has(machine.name)),
    offline: flagged.filter(({ row }) => row.machine.state === "offline"),
    online: rows.filter(({ machine }) => machine.state === "online").length,
  };
};

/** Home's one sentence under how many machines are online: how many of them need a look. */
export const homeSentence = (flagged: number) =>
  flagged === 0
    ? "Nothing needs you."
    : `${countWords(flagged, "machine needs", "machines need")} a look.`;

/** What a machine's agents are at, such as `1 agent waiting, 2 working`, or null when none is. */
export const agentsAtWork = (machine: Machine) => {
  const agents = machineAgents(machine);
  const waiting = agents.filter(({ status }) => status === "blocked").length;
  const working = agents.filter(({ status }) => status === "working").length;

  if (waiting === 0) {
    return working === 0
      ? null
      : `${countWords(working, "agent", "agents")} working`;
  }

  const first = `${countWords(waiting, "agent", "agents")} waiting`;

  return working === 0 ? first : `${first}, ${working} working`;
};
