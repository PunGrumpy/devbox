import { span } from "@/lib/machines";
import type { Machine, Outage, Snapshot } from "@/lib/machines";
import { dayTime } from "@/lib/readout";
import type { Readout } from "@/lib/readout";
import { remember } from "@/lib/same";

/** How many days the uptime strip covers, one bar each. */
export const DAYS = 30;

const DAY_MS = 86_400_000;
const WINDOW_MS = DAYS * DAY_MS;
const PERCENT = 100;
const HUNDREDTHS = 100;
const BELOW_ALL = 99.99;
const EPSILON = 1e-9;

type Watched = NonNullable<Snapshot["watched"]>;

/** How a day went: up with no outage, down for a while, or none when the hub did not watch it yet. */
export type DayState = "up" | "down" | "none";

/** One day of the strip: 24 hours from `from` to `to`, in milliseconds, and how long of it was down. */
export interface UptimeDay {
  readonly downMs: number;
  readonly from: number;
  readonly state: DayState;
  readonly to: number;
}

/** A machine's last 30 days as the hub saw them. */
export interface Uptime {
  /** The 30 days, oldest first, the last ending now. */
  readonly days: readonly UptimeDay[];
  /** How long of the watched time it was down, in milliseconds. */
  readonly downMs: number;
  /** How many outages began or were still going in the 30 days. */
  readonly outages: number;
  /** The share of the watched time it was up, from 0 to 100, or null when none of it was watched. */
  readonly percent: number | null;
  /** When the hub began watching it, in milliseconds, or null when it never has. */
  readonly since: number | null;
  /** How much of the 30 days the hub watched it, in milliseconds. */
  readonly watchedMs: number;
}

interface Span {
  readonly from: number;
  readonly to: number;
}

const outagesByName = remember((outages: readonly Outage[]) =>
  Map.groupBy(outages, ({ machine }) => machine.toLowerCase())
);

const outagesOf = (machine: string, outages: readonly Outage[] | undefined) =>
  outages === undefined
    ? []
    : (outagesByName(outages).get(machine.toLowerCase()) ?? []);

const watchedByName = remember(
  (watched: Watched) =>
    new Map(
      Object.entries(watched).map(([name, at]) => [name.toLowerCase(), at])
    )
);

const spansOf = (
  machine: string,
  outages: readonly Outage[] | undefined,
  now: number
) =>
  outagesOf(machine, outages).flatMap(({ since, until }) => {
    const from = Date.parse(since);
    const to = until === null ? now : Date.parse(until);

    return Number.isFinite(from + to) ? [{ from, to } satisfies Span] : [];
  });

const watchedAt = (machine: string, watched: Watched) => {
  const at = Date.parse(
    watchedByName(watched).get(machine.toLowerCase()) ?? ""
  );

  return Number.isFinite(at) ? at : null;
};

const overlap = ({ from, to }: Span, start: number, end: number) =>
  Math.max(0, Math.min(to, end) - Math.max(from, start));

const downIn = (spans: readonly Span[], start: number, end: number) =>
  spans.reduce((sum, outage) => sum + overlap(outage, start, end), 0);

const dayOf = (spans: readonly Span[], since: number | null, from: number) => {
  const to = from + DAY_MS;
  const downMs = downIn(spans, from, to);
  const said = downMs > 0 ? "down" : "up";
  const state = since !== null && to > since ? said : "none";

  return { state, downMs, from, to } satisfies UptimeDay;
};

/**
 * The machine named `machine` over the last 30 days to `now`, as 30 days of 24 hours each, oldest
 * first. It counts as watched from the earlier of the time `watched` gives it and its earliest
 * outage, so a day before then says nothing either way. An outage still going runs to `now`. Null
 * from a hub too old to send `watched`, which cannot tell a day it did not watch from a day up.
 */
export const uptimeOf = (
  machine: string,
  outages: readonly Outage[] | undefined,
  watched: Watched | undefined,
  now: number
) => {
  if (watched === undefined) {
    return null;
  }

  const spans = spansOf(machine, outages, now);

  const starts = [
    watchedAt(machine, watched),
    ...spans.map(({ from }) => from),
  ].filter((at) => at !== null);

  const since = starts.length === 0 ? null : Math.min(...starts);
  const windowStart = now - WINDOW_MS;
  const start = since === null ? now : Math.max(since, windowStart);
  const watchedMs = Math.max(0, now - start);
  const downMs = Math.min(watchedMs, downIn(spans, start, now));

  return {
    days: Array.from({ length: DAYS }, (_, day) =>
      dayOf(spans, since, windowStart + day * DAY_MS)
    ),
    outages: spans.filter(({ to }) => to > windowStart).length,
    percent:
      watchedMs === 0 ? null : ((watchedMs - downMs) / watchedMs) * PERCENT,
    downMs,
    since,
    watchedMs,
  } satisfies Uptime;
};

/**
 * A share up as the uptime column writes it: `100%` with no downtime at all, else two decimals
 * such as `99.96%`, cut rather than rounded so downtime never reads as `100%`.
 */
export const percentText = (percent: number) => {
  if (percent >= PERCENT) {
    return "100%";
  }

  const cut = Math.floor(percent * HUNDREDTHS + EPSILON) / HUNDREDTHS;

  return `${Math.min(BELOW_ALL, cut).toFixed(2)}%`;
};

const DAY_SAID = {
  down: ({ downMs }) => `Offline for ${span(downMs)}`,
  none: () => "Not watched yet",
  up: () => "No outage",
} satisfies Record<DayState, (day: UptimeDay) => string>;

/** What each day's popover says: the 24 hours it covers, then how it went. */
export const dayReadouts = ({ days }: Uptime) =>
  days.map(
    (day) =>
      ({
        get head() {
          return `${dayTime(day.from)} to ${dayTime(day.to)}`;
        },
        lines: [DAY_SAID[day.state](day)],
      }) satisfies Readout
  );

const newest = (times: readonly string[]) => {
  const parsed = times.flatMap((time) => {
    const at = Date.parse(time);

    return Number.isFinite(at) ? [at] : [];
  });

  return parsed.length === 0 ? null : Math.max(...parsed);
};

/**
 * How long `machine` has been in the state it is in now: since its outage began while it is
 * offline, else since its last outage ended, else since the hub began watching it, such as `12d`.
 * The hub lets go of an outage 30 days after it ends, so a machine watched for longer than that
 * with no outage left says `30d+`. Null when the hub cannot say.
 */
export const heldFor = (
  machine: Machine,
  outages: readonly Outage[] | undefined,
  watched: Watched | undefined,
  now: number
) => {
  const mine = outagesOf(machine.name, outages);

  if (machine.state === "offline") {
    const began = newest(
      mine.flatMap(({ since, until }) => (until === null ? [since] : []))
    );

    return began === null ? null : span(now - began);
  }

  const back = newest(
    mine.flatMap(({ until }) => (until === null ? [] : [until]))
  );

  if (back !== null) {
    return span(now - back);
  }

  const since = watched === undefined ? null : watchedAt(machine.name, watched);

  if (since === null) {
    return null;
  }

  return now - since > WINDOW_MS ? `${DAYS}d+` : span(now - since);
};
