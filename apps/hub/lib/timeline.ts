import {
  fleetRuns,
  inDays,
  runDetail,
  runStatus,
  runTitle,
} from "@/lib/activity";
import type { FleetRun } from "@/lib/activity";
import type { Machine, Run } from "@/lib/machines";
import {
  askerName,
  changeDetail,
  changeTitle,
  isRunAction,
  OUTCOME_LABEL,
  titleOfAction,
} from "@/lib/record";
import type { Change, Outcome } from "@/lib/record";

/** What the Activity page shows, in the order its tabs offer it. */
export const ACTIVITY_SHOWS = ["all", "setup", "failed"] as const;

export type ActivityShow = (typeof ACTIVITY_SHOWS)[number];

export const ACTIVITY_TABS = {
  all: "All",
  failed: "Failed",
  setup: "Setup runs",
} satisfies Record<ActivityShow, string>;

export const ACTIVITY_HEADS = [
  "When",
  "What",
  "Who",
  "Machine",
  "Outcome",
] as const;

/** One thing that happened: a change someone asked for, the run it started, or both. */
export type Happening = { readonly at: string; readonly key: string } & (
  | { readonly change: Change; readonly ran: FleetRun }
  | { readonly change: Change; readonly ran: null }
  | { readonly change: null; readonly ran: FleetRun }
);

// WARNING: the hub stamps a change and the machine stamps its run, each by its own clock, and nothing in either names the other.
const APART_MS = 2 * 60 * 1000;

const DIDNT_START: ReadonlySet<Outcome> = new Set(["failed", "refused"]);

const apartOf = (change: Change, { run }: FleetRun) =>
  Math.abs(Date.parse(change.at) - Date.parse(run.startedAt));

const isNamed = (name: string | undefined, { install }: Run) =>
  !install || name === undefined || name === install.name;

const isAskedOf = (
  { action, machine }: Change,
  { machine: on, run }: FleetRun
) => machine === on && action === run.what;

const couldStart = (change: Change, ran: FleetRun) =>
  !DIDNT_START.has(change.outcome) &&
  isAskedOf(change, ran) &&
  isNamed(change.about.name, ran.run) &&
  apartOf(change, ran) <= APART_MS;

const startOf = ({ run }: FleetRun) => Date.parse(run.startedAt);

const kindOf = ({ machine, run }: FleetRun) =>
  JSON.stringify([machine, run.what, run.install?.name ?? null]);

interface Match {
  readonly apart: number;
  readonly before: Match | null;
  readonly count: number;
  readonly pair: readonly [Change, FleetRun] | null;
}

const NO_MATCH: Match = { apart: 0, before: null, count: 0, pair: null };

const better = (one: Match, other: Match) =>
  other.count > one.count ||
  (other.count === one.count && other.apart < one.apart)
    ? other
    : one;

const withPair = (before: Match, change: Change, ran: FleetRun) =>
  ({
    before,
    apart: before.apart + apartOf(change, ran),
    count: before.count + 1,
    pair: [change, ran],
  }) satisfies Match;

const pairsOf = (match: Match | null) => {
  const found: (readonly [Change, FleetRun])[] = [];

  for (let at = match; at !== null; at = at.before) {
    if (at.pair !== null) {
      found.push(at.pair);
    }
  }

  return found;
};

const inOrder = (changes: readonly Change[], runs: readonly FleetRun[]) => {
  let row = [NO_MATCH, ...runs.map(() => NO_MATCH)];

  for (const change of changes) {
    const next = [NO_MATCH];

    for (const [index, ran] of runs.entries()) {
      const without = better(
        row[index + 1] ?? NO_MATCH,
        next[index] ?? NO_MATCH
      );

      next.push(
        couldStart(change, ran)
          ? better(without, withPair(row[index] ?? NO_MATCH, change, ran))
          : without
      );
    }

    row = next;
  }

  return pairsOf(row.at(-1) ?? null);
};

// WARNING: a machine whose clock is off shifts all its runs alike, so the nearest run can be another change's. They still come in the order they were asked for, so no two pairs cross.
const pairs = (changes: readonly Change[], runs: readonly FleetRun[]) => {
  const runBy = new Map<Change, FleetRun>();

  for (const alike of Map.groupBy(runs, kindOf).values()) {
    const asked = changes.filter(
      (change) =>
        !runBy.has(change) && alike.some((ran) => couldStart(change, ran))
    );

    const matched = inOrder(
      asked.toSorted(
        (a, b) => Date.parse(a.at) - Date.parse(b.at) || a.id - b.id
      ),
      alike.toSorted((a, b) => startOf(a) - startOf(b))
    );

    for (const [change, ran] of matched) {
      runBy.set(change, ran);
    }
  }

  return runBy;
};

interface Told {
  readonly changes: readonly Change[];
  /** Whether the hub holds changes older than these. */
  readonly hasOlder: boolean;
  readonly machines: readonly Machine[];
  readonly show: ActivityShow;
}

const timeOf = ({ at }: Happening) => {
  const time = Date.parse(at);

  return Number.isNaN(time) ? Number.NEGATIVE_INFINITY : time;
};

const sure = (
  matched: ReadonlyMap<Change, FleetRun>,
  runs: readonly FleetRun[]
) => {
  let kept = [...matched];
  let before = -1;

  while (kept.length !== before) {
    before = kept.length;

    const paired = new Set(kept.map(([, ran]) => ran));
    const left = runs.filter((ran) => !paired.has(ran));

    kept = kept.filter(
      ([change]) => !left.some((ran) => couldStart(change, ran))
    );
  }

  return kept;
};

/**
 * Everything the hub was asked for and every run its machines report, newest first, with a run on
 * the row of the change that started it. While the hub holds older changes, a run from before the
 * oldest of these may be theirs, so it is on the row of none of these. Nor is a
 * run on the row of a change that could have started another one, which is on no row: its own change may
 * be one the page has yet to read. The All tab leaves it out until
 * they are read, so that the list has no gap, unless one of these could have started it by a clock
 * that is behind. The other tabs always show it.
 */
export const timeline = ({ changes, hasOlder, machines, show }: Told) => {
  const oldest = hasOlder ? Date.parse(changes.at(-1)?.at ?? "") : Number.NaN;
  const runs = fleetRuns({ machines });
  const isEarly = (ran: FleetRun) => startOf(ran) < oldest;

  const runBy = new Map(
    sure(pairs(changes, runs), runs).filter(([, ran]) => !isEarly(ran))
  );

  const paired = new Set(runBy.values());

  const isHeldBack = (ran: FleetRun) =>
    show === "all" &&
    isEarly(ran) &&
    !changes.some((change) => couldStart(change, ran));

  const all = changes.map<Happening>((change) => ({
    change,
    at: change.at,
    key: `change ${change.id}`,
    ran: runBy.get(change) ?? null,
  }));

  for (const ran of runs) {
    const { id, startedAt } = ran.run;

    if (!paired.has(ran) && !isHeldBack(ran)) {
      all.push({
        at: startedAt,
        change: null,
        key: `run ${ran.machine} ${id}`,
        ran,
      });
    }
  }

  return all.toSorted((a, b) => timeOf(b) - timeOf(a));
};

export const hasFailed = ({ change, ran }: Happening) =>
  ran === null ? DIDNT_START.has(change.outcome) : ran.run.status === "failed";

const SHOWN = {
  all: () => true,
  failed: hasFailed,
  setup: ({ change, ran }) => ran !== null || isRunAction(change.action),
} satisfies Record<ActivityShow, (each: Happening) => boolean>;

const askedTitle = (run: Run) => {
  const about: Change["about"] = run.install ? { name: run.install.name } : {};

  return titleOfAction(run.what, about) ?? runTitle(run);
};

export const titleOf = ({ change, ran }: Happening) =>
  change === null ? askedTitle(ran.run) : changeTitle(change);

export const detailOf = ({ change, ran }: Happening) =>
  (change === null ? null : changeDetail(change)) ??
  (ran === null ? null : runDetail(ran.run));

export const machineOf = ({ change, ran }: Happening) =>
  change === null ? ran.machine : change.machine;

export const endedOf = ({ change, ran }: Happening) =>
  ran === null ? OUTCOME_LABEL[change.outcome] : runStatus(ran.run);

/** What a row of the list says of a happening in words. */
export const happeningWords = (each: Happening) => [
  titleOf(each),
  detailOf(each) ?? "",
  each.change === null ? "" : askerName(each.change),
  machineOf(each) ?? "",
  endedOf(each),
];

/** The happenings a tab shows that hold `query`, whatever its case and the spaces around it. */
export const happeningsFound = (
  all: readonly Happening[],
  show: ActivityShow,
  query: string
) => {
  const wanted = query.trim().toLocaleLowerCase("en");

  return all.filter(
    (each) =>
      SHOWN[show](each) &&
      happeningWords(each).some((text) =>
        text.toLocaleLowerCase("en").includes(wanted)
      )
  );
};

export const happeningDays = (rows: readonly Happening[], now: number) =>
  inDays(rows, ({ at }) => at, now);
