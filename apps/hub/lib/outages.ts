import { exactEnd, exactTime } from "@/lib/activity";
import { span } from "@/lib/machines";
import type { Outage } from "@/lib/machines";

/** What the Outages panel says of one outage. */
export interface OutageLine {
  readonly key: string;
  readonly machine: string;
  /** Whether the machine is still offline. */
  readonly open: boolean;
  /** When it went offline and, once it is back, when that was. */
  readonly sentence: string;
  /** How long it lasted, or has lasted so far. */
  readonly lasted: string;
}

const lineOf = ({ machine, since, until }: Outage, now: number) =>
  ({
    machine,
    key: `${machine}\n${since}`,
    lasted:
      until === null
        ? `${span(now - Date.parse(since))} so far`
        : span(Date.parse(until) - Date.parse(since)),
    open: until === null,
    sentence:
      until === null
        ? `Offline since ${exactTime(since)}`
        : `Offline ${exactTime(since)} to ${exactEnd(since, until)}`,
  }) satisfies OutageLine;

/**
 * What the Outages panel says, in the order the hub gives: of every machine, or of the machine
 * `machine` alone, its name told apart without its case as the hub does.
 */
export const outageLines = (
  outages: readonly Outage[],
  now: number,
  machine?: string
) =>
  outages.flatMap((outage) =>
    machine === undefined ||
    outage.machine.toLowerCase() === machine.toLowerCase()
      ? [lineOf(outage, now)]
      : []
  );

const SHOWN = { fleet: 8, machine: 20 };

const left = (count: number, machine: string | undefined) => {
  const one = count === 1;

  if (machine === undefined) {
    return `${count} more ${one ? "outage, on" : "outages, each on"} its machine's page.`;
  }

  return `${count} earlier ${one ? "outage is" : "outages are"} not shown.`;
};

/**
 * What the Outages panel shows: the newest 8 across the fleet or the newest 20 of the machine
 * `machine`, and a sentence that says how many it leaves out, or null when it shows them all.
 */
export const outagePanel = (
  outages: readonly Outage[],
  now: number,
  machine?: string
) => {
  const all = outageLines(outages, now, machine);
  const shown = machine === undefined ? SHOWN.fleet : SHOWN.machine;
  const lines = all.slice(0, shown);
  const rest = all.length - lines.length;

  return { lines, more: rest === 0 ? null : left(rest, machine) };
};
