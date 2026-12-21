import { newestRun, runStatus, runTitle } from "@/lib/activity";
import { machineAgents } from "@/lib/agents";
import { saidOf, worstOf } from "@/lib/attention";
import type { Item } from "@/lib/attention";
import { countWords } from "@/lib/host";
import { workedAt } from "@/lib/machines";
import type { Machine } from "@/lib/machines";
import type { Row } from "@/lib/table";

/** A machine as Home's row shows it. */
export interface Card {
  /** The most urgent thing about it, or null when nothing needs a look. */
  readonly item: Item | null;
  /**
   * Another thing about it that the hub itself can do something about, when the most urgent one
   * only leads somewhere, or null.
   */
  readonly act: Item | null;
  /** How many other things about it need a look. */
  readonly more: number;
  readonly row: Row;
}

const leadsAway = (item: Item) => saidOf(item).action.kind === "link";

const actOf = (items: readonly Item[], worst: Item) =>
  leadsAway(worst)
    ? (items.find(
        (item) => item.machine === worst.machine && !leadsAway(item)
      ) ?? null)
    : null;

/**
 * A row for every machine, as Home shows them: those that need a look first, in the order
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
      : [
          {
            act: actOf(items, item),
            more: (counts.get(name) ?? 1) - 1,
            item,
            row,
          } satisfies Card,
        ];
  });

  const fine = rows.flatMap((row) =>
    worst.has(row.machine.name)
      ? []
      : [{ act: null, item: null, more: 0, row } satisfies Card]
  );

  return [...flagged, ...fine];
};

const BANDS = [
  { key: "look", title: "Needs a look" },
  { key: "offline", title: "Offline" },
  { key: "fine", title: "Nothing needs a look" },
] as const;

const bandOf = ({ item, row }: Card) => {
  if (row.machine.state === "offline") {
    return "offline";
  }

  return item === null ? "fine" : "look";
};

/**
 * Home's rows in the bands that hold any: the machines that answer and need a look, then those
 * that are offline, then the rest, each band in the order `homeFleet` gives.
 */
export const homeBands = (cards: readonly Card[]) =>
  BANDS.flatMap(({ key, title }) => {
    const held = cards.filter((card) => bandOf(card) === key);

    return held.length === 0 ? [] : [{ cards: held, key, title }];
  });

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

/** The newest thing a machine did, as Home's row says it under what needs a look. */
export interface Last {
  /** When it happened, or null for what is happening now. */
  readonly at: string | null;
  /** Which of an item's kinds says the same thing, so a row says it once. */
  readonly kind: "agent" | "backup" | "run";
  readonly said: string;
}

const runSaid = (machine: Machine) => {
  const run = newestRun(machine);

  if (run === undefined) {
    return null;
  }

  const title = runTitle(run);

  return {
    at: run.startedAt,
    kind: "run",
    said: run.status === "ok" ? title : `${title}: ${runStatus(run)}`,
  } satisfies Last;
};

const backupSaid = ({ backup }: Machine) => {
  const at = backup === null || backup === undefined ? null : workedAt(backup);

  return at === null
    ? null
    : ({ at, kind: "backup", said: "Backed up" } satisfies Last);
};

/**
 * What a machine did last: its agents at work now, or else its newest run, or else its last backup
 * that worked. Null for a machine that is offline, since what the hub last heard from it is old,
 * and for one that reports none of the three.
 */
export const lastOf = (machine: Machine) => {
  if (machine.state === "offline") {
    return null;
  }

  const agents = agentsAtWork(machine);

  return agents === null
    ? (runSaid(machine) ?? backupSaid(machine))
    : ({ at: null, kind: "agent", said: agents } satisfies Last);
};

const AT_WORK = new Set(["blocked", "working"]);

/** How many agents and runs a machine's Overview lists beside its facts. */
export const LATELY = 3;

/**
 * What a machine is at and what it did last, for its Overview: its agents that work or wait, those
 * that wait first, and its newest runs. Each list holds `LATELY` at most, since the Agents page
 * and the Activity tab hold the rest.
 */
export const latelyOf = (machine: Machine) => ({
  agents: machineAgents(machine)
    .filter(({ status }) => AT_WORK.has(status))
    .toSorted((a, b) => a.status.localeCompare(b.status))
    .slice(0, LATELY),
  runs:
    machine.state === "offline"
      ? []
      : (machine.runs ?? [])
          .toSorted((a, b) => b.id.localeCompare(a.id))
          .slice(0, LATELY),
});
