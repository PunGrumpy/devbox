import { newestRun, runStatus, runTitle } from "@/lib/activity";
import { machineAgents, waitingCount } from "@/lib/agents";
import { saidOf, worstOf } from "@/lib/attention";
import type { Item } from "@/lib/attention";
import { fullestDisk, mountNamed, storageOf } from "@/lib/disks";
import { countWords } from "@/lib/host";
import { formatGb, meter, shareOf, workedAt } from "@/lib/machines";
import type { Level, Machine } from "@/lib/machines";
import type { Route } from "@/lib/route";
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
  /** What it did last, or null when that is nothing, or what needs a look already says it. */
  readonly last: Last | null;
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

const lastBeside = (machine: Machine, items: readonly Item[], worst: Item) => {
  const last = lastOf(machine);

  const said =
    last?.kind === "backup"
      ? items.some(
          (item) => item.kind === "backup" && item.machine === machine.name
        )
      : last?.kind === worst.kind;

  return said ? null : last;
};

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
            last: lastBeside(row.machine, items, item),
            more: (counts.get(name) ?? 1) - 1,
            item,
            row,
          } satisfies Card,
        ];
  });

  const fine = rows.flatMap((row) =>
    worst.has(row.machine.name)
      ? []
      : [
          {
            act: null,
            item: null,
            last: lastOf(row.machine),
            more: 0,
            row,
          } satisfies Card,
        ]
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
 * that are offline, then the rest, each band in the order `homeFleet` gives. A project that needs a
 * look keeps the first band there with no machine in it.
 */
export const homeBands = (cards: readonly Card[], others = false) =>
  BANDS.flatMap(({ key, title }) => {
    const held = cards.filter((card) => bandOf(card) === key);

    return held.length === 0 && !(others && key === "look")
      ? []
      : [{ cards: held, key, title }];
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

/** One question about the whole fleet, answered in a number at the top of Home. */
export interface Figure {
  /** How full its bar is, as a percent, or null for a count that has no whole. */
  readonly fill: number | null;
  readonly label: string;
  readonly level: Level;
  /** What the number leaves out, such as which machine it is about. */
  readonly note: string;
  /** Which of its machine's readings it is, for a figure about one. */
  readonly reading?: "disk" | "memory";
  readonly to: Route;
  /** What follows the number, such as `of 6 online`. */
  readonly unit: string;
  readonly value: string;
}

const PERCENT = 100;

const onlineFigure = (machines: readonly Machine[]) => {
  const offline = machines.filter(({ state }) => state === "offline");
  const online = machines.length - offline.length;
  const [first] = offline;

  const named =
    offline.length === 1 && first !== undefined
      ? `${first.name} is offline`
      : `${offline.length} are offline`;

  return {
    fill: (online / machines.length) * PERCENT,
    label: "Machines",
    level: "ok",
    note: first === undefined ? "None is offline" : named,
    to: { kind: "machines", state: first === undefined ? null : "offline" },
    unit: `of ${machines.length} online`,
    value: String(online),
  } satisfies Figure;
};

const agentsFigure = (machines: readonly Machine[]) => {
  const agents = machines.flatMap(machineAgents);

  if (agents.length === 0) {
    return [];
  }

  const waiting = waitingCount({ machines });
  const working = agents.filter(({ status }) => status === "working").length;

  return [
    {
      fill: null,
      label: "Agents",
      level: "ok",
      note:
        waiting === 0
          ? "None waits for you"
          : `${waiting} ${waiting === 1 ? "waits" : "wait"} for you`,
      to:
        waiting === 0
          ? { kind: "agents", machine: null }
          : { kind: "agents", machine: null, status: "blocked" },
      unit: "working",
      value: String(working),
    } satisfies Figure,
  ];
};

const FULLEST = { disk: "Fullest disk", memory: "Fullest memory" } as const;

const fullestOf = (machine: Machine, key: keyof typeof FULLEST) => {
  const { name, state, vitals } = machine;

  if (state === "offline") {
    return [];
  }

  if (key === "memory") {
    return vitals === null
      ? []
      : [
          {
            name,
            mount: null,
            share: shareOf(vitals.memory),
            total: vitals.memory.total,
          },
        ];
  }

  const disks = storageOf(machine)?.disks ?? [];
  const fullest = fullestDisk(disks);

  return fullest === null
    ? []
    : [
        {
          name,
          mount: mountNamed(disks, fullest),
          share: shareOf(fullest),
          total: fullest.total,
        },
      ];
};

const fullestFigure = (
  machines: readonly Machine[],
  key: keyof typeof FULLEST
) => {
  const [fullest] = machines
    .flatMap((machine) => fullestOf(machine, key))
    .toSorted((a, b) => b.share - a.share);

  if (fullest === undefined) {
    return [];
  }

  const { fill, level, percent } = meter(key, fullest.share);

  return [
    {
      fill,
      level,
      label: FULLEST[key],
      note:
        fullest.mount === null
          ? fullest.name
          : `${fullest.name} · ${fullest.mount}`,
      reading: key,
      to: { kind: "machine", name: fullest.name, tab: "overview" },
      unit: `of ${formatGb(fullest.total)} GiB`,
      value: percent,
    } satisfies Figure,
  ];
};

/**
 * What Home says of the fleet before its rows: how many machines are online, what the agents are
 * at, and which machine's memory and disk are closest to full. The disk is the fullest disk of any
 * machine, named by where it is mounted on a machine that has more than one. A figure nothing
 * reports is left out.
 */
export const homeFigures = (machines: readonly Machine[]) => [
  onlineFigure(machines),
  ...agentsFigure(machines),
  ...fullestFigure(machines, "memory"),
  ...fullestFigure(machines, "disk"),
];
