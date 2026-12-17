import { exactEnd, exactTime } from "@/lib/activity";
import { span } from "@/lib/machines";
import type { Outage } from "@/lib/machines";

/** What the page says of one outage. */
export interface OutageLine {
  readonly key: string;
  /** Whether the machine is still offline. */
  readonly open: boolean;
  /** When it went offline and, once it is back, when that was. */
  readonly sentence: string;
  /** How long it lasted, or has lasted so far. */
  readonly lasted: string;
}

const lineOf = ({ since, until }: Outage, now: number) =>
  ({
    key: since,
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
 * What the page says of the outages of `machine`, in the order the hub gives, its name told apart
 * without its case as the hub does.
 */
export const outageLines = (
  outages: readonly Outage[],
  now: number,
  machine: string
) =>
  outages.flatMap((outage) =>
    outage.machine.toLowerCase() === machine.toLowerCase()
      ? [lineOf(outage, now)]
      : []
  );

const SHOWN = 20;

/**
 * The newest 20 outages of `machine`, and a sentence that says how many earlier ones are left out,
 * or null when they all show.
 */
export const outagePanel = (
  outages: readonly Outage[],
  now: number,
  machine: string
) => {
  const all = outageLines(outages, now, machine);
  const lines = all.slice(0, SHOWN);
  const rest = all.length - lines.length;

  return {
    lines,
    more:
      rest === 0
        ? null
        : `${rest} earlier ${rest === 1 ? "outage is" : "outages are"} not shown.`,
  };
};
