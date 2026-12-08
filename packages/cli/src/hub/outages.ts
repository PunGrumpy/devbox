import type { Watch } from "./watch.ts";

/**
 * A time a machine was offline, from when the hub said it was until it said it was back. `until`
 * is null while it still is.
 */
export interface Outage {
  readonly machine: string;
  readonly since: string;
  readonly until: string | null;
}

/** An outage the hub has said is over. */
export type Ended = Outage & { readonly until: string };

const KEEP_MS = 30 * 24 * 60 * 60 * 1000;
const KEEP_ENDED = 500;

const newestFirst = (a: Outage, b: Outage) =>
  Date.parse(b.since) - Date.parse(a.since);

/**
 * The ended outages, oldest first, once the sample taken at `at` has turned the watch `before` into
 * `after`. A machine `before` held as offline that `after` no longer does has come back, so its
 * outage ends at `at`. An outage that ended more than 30 days before `at` is let go, and so is
 * every one but the newest 500, so a machine that goes up and down all day cannot fill what is saved.
 */
export const nextOutages = (
  previous: readonly Ended[] | undefined,
  before: Watch | undefined,
  after: Watch,
  at: string
) => {
  const back = Object.entries(before?.down ?? {})
    .filter(([machine]) => !Object.hasOwn(after.down, machine))
    .map(([machine, { since }]) => ({ machine, since, until: at }));

  const from = Date.parse(at) - KEEP_MS;

  const kept: readonly Ended[] = [...(previous ?? []), ...back]
    .filter(({ until }) => Date.parse(until) >= from)
    .slice(-KEEP_ENDED);

  return kept;
};

/**
 * Every outage a snapshot shows: the open ones from the watch, then the ended ones, each newest
 * first. Only the outages of `machines`, the ones the snapshot lists, are shown, since the watch
 * goes on holding a machine that has left the fleet as offline.
 */
export const outagesOf = (
  ended: readonly Ended[] | undefined,
  watch: Watch | undefined,
  machines: readonly { readonly name: string }[]
) => {
  const listed = new Set(machines.map(({ name }) => name.toLowerCase()));

  const open = Object.entries(watch?.down ?? {}).map(
    ([machine, { since }]) => ({ machine, since, until: null }) satisfies Outage
  );

  const all: readonly Outage[] = [
    ...open.toSorted(newestFirst),
    ...(ended ?? []).toSorted(newestFirst),
  ].filter(({ machine }) => listed.has(machine.toLowerCase()));

  return all;
};
