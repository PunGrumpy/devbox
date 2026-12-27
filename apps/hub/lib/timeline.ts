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

const couldStart = (change: Change, ran: FleetRun) =>
  change.action === ran.run.what &&
  change.machine === ran.machine &&
  !DIDNT_START.has(change.outcome) &&
  apartOf(change, ran) <= APART_MS;

const pairs = (changes: readonly Change[], runs: readonly FleetRun[]) => {
  const runBy = new Map<Change, FleetRun>();

  for (const ran of runs) {
    const [nearest] = changes
      .filter((change) => !runBy.has(change) && couldStart(change, ran))
      .toSorted((a, b) => apartOf(a, ran) - apartOf(b, ran));

    if (nearest !== undefined) {
      runBy.set(nearest, ran);
    }
  }

  return runBy;
};

interface Told {
  readonly changes: readonly Change[];
  /** Whether the hub holds changes older than these. */
  readonly hasOlder: boolean;
  readonly machines: readonly Machine[];
}

const timeOf = ({ at }: Happening) => {
  const time = Date.parse(at);

  return Number.isNaN(time) ? Number.NEGATIVE_INFINITY : time;
};

/**
 * Everything the hub was asked for and every run its machines report, newest first, with a run on
 * the row of the change that started it. While the hub holds older changes, a run from before the
 * oldest of these waits for them, so the list has no gap.
 */
export const timeline = ({ changes, hasOlder, machines }: Told) => {
  const runs = fleetRuns({ machines });
  const runBy = pairs(changes, runs);
  const paired = new Set(runBy.values());
  const oldest = hasOlder ? Date.parse(changes.at(-1)?.at ?? "") : Number.NaN;

  const all = changes.map<Happening>((change) => ({
    change,
    at: change.at,
    key: `change ${change.id}`,
    ran: runBy.get(change) ?? null,
  }));

  for (const ran of runs) {
    const { id, startedAt } = ran.run;
    const waits = Date.parse(startedAt) < oldest;

    if (!paired.has(ran) && !waits) {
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
      [
        titleOf(each),
        detailOf(each) ?? "",
        each.change === null ? "" : askerName(each.change),
        machineOf(each) ?? "",
        endedOf(each),
      ].some((text) => text.toLocaleLowerCase("en").includes(wanted))
  );
};

export const happeningDays = (rows: readonly Happening[], now: number) =>
  inDays(rows, ({ at }) => at, now);
