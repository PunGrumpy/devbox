import { machineAgents } from "@/lib/agents";
import { worstOf } from "@/lib/attention";
import type { Item } from "@/lib/attention";
import { countWords } from "@/lib/host";
import type { Machine } from "@/lib/machines";
import type { Row } from "@/lib/table";

/** A machine as Home's card shows it. */
export interface Card {
  /** The most urgent thing about it, or null when nothing needs a look. */
  readonly item: Item | null;
  /** How many other things about it need a look. */
  readonly more: number;
  readonly row: Row;
}

/**
 * A card for every machine, as Home shows them: those that need a look first, in the order
 * `items` raises them, which `attention` gives most urgent first, then the rest, in the order of
 * `rows`.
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
      : [{ item, row, more: (counts.get(name) ?? 1) - 1 } satisfies Card];
  });

  const fine = rows.flatMap((row) =>
    worst.has(row.machine.name)
      ? []
      : [{ item: null, more: 0, row } satisfies Card]
  );

  return [...flagged, ...fine];
};

/** Which of Home's cards each of its three choices shows. */
export const HOME_SHOWS = {
  all: () => true,
  look: ({ item }: Card) => item !== null,
  offline: ({ row }: Card) => row.machine.state === "offline",
} satisfies Record<string, (card: Card) => boolean>;

export type HomeShow = keyof typeof HOME_SHOWS;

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
