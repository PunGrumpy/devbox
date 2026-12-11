import { fleetAgents } from "@/lib/agents";
import type { Item } from "@/lib/attention";
import type { Machine } from "@/lib/machines";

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

  const waiting = fleetAgents({ machines }).filter(
    ({ status }) => status === "blocked"
  ).length;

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
