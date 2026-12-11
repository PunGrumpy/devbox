import { fleetAgents } from "@/lib/agents";
import type { FleetAgent } from "@/lib/agents";
import type { Item } from "@/lib/attention";
import { levelOf } from "@/lib/machines";
import type { Level, Machine } from "@/lib/machines";

const MORNING = 5;
const AFTERNOON = 12;
const EVENING = 18;

/** How the Overview greets the person at `hour`, 0 to 23 on their clock: morning from 5, afternoon from noon, evening from 6. */
export const greeting = (hour: number) => {
  if (hour >= MORNING && hour < AFTERNOON) {
    return "Good morning";
  }

  return hour >= AFTERNOON && hour < EVENING
    ? "Good afternoon"
    : "Good evening";
};

const plural = (count: number, one: string, many: string) =>
  `${count} ${count === 1 ? one : many}`;

const machinesPart = (total: number, offline: number) => {
  if (total === 1) {
    return offline === 1 ? "1 machine, offline." : "1 machine, online.";
  }

  if (offline === 0) {
    return `${total} machines, all online.`;
  }

  return offline === total
    ? `${total} machines, all offline.`
    : `${total} machines, ${offline} offline.`;
};

const waitingPart = (waiting: number) =>
  waiting === 1
    ? "1 agent is waiting for you."
    : `${waiting} agents are waiting for you.`;

const othersPart = (others: number, after: boolean) => {
  const things = after
    ? plural(others, "other thing needs", "other things need")
    : plural(others, "thing needs", "things need");

  return `${things} a look.`;
};

/** The agents the Overview's Agents panel names: those waiting for the person, then those working. */
export const agentsAtWork = (machines: readonly Machine[]) => {
  const agents = fleetAgents({ machines });

  const of = (status: FleetAgent["status"]) =>
    agents.filter((agent) => agent.status === status);

  return { waiting: of("blocked"), working: of("working") };
};

/**
 * The Overview's one sentence under its greeting: how many machines there are and how many are
 * offline, then how many agents wait for the person, then how many other things in `items` need
 * a look. An offline machine and a waiting agent are said once, so the items that say them are
 * not counted again. With none of those, it says that nothing needs the person.
 */
export const homeSentence = (
  machines: readonly Machine[],
  items: readonly Item[]
) => {
  if (machines.length === 0) {
    return "The hub knows no machines yet.";
  }

  const offline = machines.filter(({ state }) => state === "offline").length;

  const waiting = agentsAtWork(machines).waiting.length;

  const others = items.filter(
    ({ kind }) => kind !== "agent" && kind !== "offline"
  ).length;

  const parts = [
    machinesPart(machines.length, offline),
    waiting === 0 ? null : waitingPart(waiting),
    others === 0 ? null : othersPart(others, offline > 0 || waiting > 0),
    offline + waiting + others === 0 ? "Nothing needs you." : null,
  ];

  return parts.filter((part) => part !== null).join(" ");
};

/** How many machines the Top by CPU chart shows at most. */
export const TOP_COUNT = 5;

/** The marks on a percent chart's axis, from the top. */
export const PERCENT_AXIS = [100, 75, 50, 25, 0] as const;

const PERCENT = 100;

/** One bar of the Top by CPU chart. */
export interface CpuBar {
  /** How tall the bar stands, as a percent of the axis, from 0 to 100. */
  readonly height: number;
  readonly level: Level;
  readonly name: string;
  /** The machine's CPU as the page writes it, such as `42%`. */
  readonly text: string;
}

const collator = new Intl.Collator("en", { numeric: true });

/**
 * The machines whose CPU is highest, at most `TOP_COUNT`, highest first and by name where two
 * tie. Only an online machine that reports its CPU counts, since what an offline one last said is
 * old. Each bar stands on a 0 to 100% axis and takes the page's level for CPU, `levelOf`.
 */
export const topByCpu = (machines: readonly Machine[]) =>
  machines
    .flatMap(({ name, state, vitals }) =>
      state === "offline" || vitals === null || vitals.cpu === null
        ? []
        : [{ cpu: Math.max(0, vitals.cpu), name }]
    )
    .toSorted((a, b) => b.cpu - a.cpu || collator.compare(a.name, b.name))
    .slice(0, TOP_COUNT)
    .map(
      ({ cpu, name }) =>
        ({
          name,
          height: Math.min(PERCENT, cpu),
          level: levelOf("cpu", Math.round(cpu)),
          text: `${Math.round(cpu)}%`,
        }) satisfies CpuBar
    );

/** One machine with updates waiting, as the Overview's Updates panel lists it. */
export interface Waiting {
  readonly name: string;
  readonly pending: number;
  readonly reboot: boolean;
  readonly security: number;
}

/**
 * The machines with system updates waiting, the most for security first, then the most in all,
 * then by name, with how many there are across them. A machine whose devboxd sends no count of
 * its updates is left out, never counted as up to date. `reporting` is how many machines send one.
 */
export const updatesWaiting = (machines: readonly Machine[]) => {
  const counted = machines.flatMap(({ host, name }) =>
    host?.updates === null || host?.updates === undefined
      ? []
      : [
          {
            name,
            pending: host.updates.pending,
            reboot: host.updates.rebootRequired,
            security: host.updates.security,
          } satisfies Waiting,
        ]
  );

  const waiting = counted
    .filter(({ pending }) => pending > 0)
    .toSorted(
      (a, b) =>
        b.security - a.security ||
        b.pending - a.pending ||
        collator.compare(a.name, b.name)
    );

  return {
    machines: waiting,
    pending: waiting.reduce((sum, each) => sum + each.pending, 0),
    reporting: counted.length,
    security: waiting.reduce((sum, each) => sum + each.security, 0),
  };
};
