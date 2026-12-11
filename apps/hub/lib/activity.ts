import { ago, span } from "@/lib/machines";
import type { Machine, Run } from "@/lib/machines";
import { AGENTS, APPS, SSH_PORT, TOOLS } from "@/lib/recipe";

/** The run the machine started last, as ids sort by when a run started, or undefined when it reports none. */
export const newestRun = ({ runs }: Machine) =>
  runs?.toSorted((a, b) => b.id.localeCompare(a.id)).at(0);

const WHAT = new Map([
  ["apply", "Changed agents, apps, tools and skills"],
  ["leave", "Left the hub"],
  ["tunnel", "Published"],
  ["untunnel", "Taken off the internet"],
  ["update", "Updated T3 Code"],
]);

/** Where an install went, as `user@host`, with its port when not ssh's own. */
export const installTarget = ({
  host,
  port,
  user,
}: NonNullable<Run["install"]>) =>
  port === SSH_PORT ? `${user}@${host}` : `${user}@${host}:${port}`;

/** What a run did, in words. A kind this page does not know is still a run of devbox up. */
export const runTitle = ({ install, what }: Run) => {
  if (what === "install") {
    return install === null || install === undefined
      ? "Installed devbox on another machine"
      : `Installed devbox on ${install.name} at ${installTarget(install)}`;
  }

  return WHAT.get(what) ?? "Ran devbox up";
};

const CATALOG = new Map<string, string>(
  [...AGENTS, ...APPS, ...TOOLS].map(({ id, name }) => [id, name])
);

/**
 * What an install put on the new machine, such as `Claude Code, Codex · VS Code`, or null for any
 * other run. Skills read as the run recorded them, a ref or an id from before refs.
 */
export const runDetail = ({ install }: Run) => {
  if (install === null || install === undefined) {
    return null;
  }

  const chosen = [
    ...[install.agents, install.apps, install.tools].map((ids) =>
      ids.map((id) => CATALOG.get(id) ?? id)
    ),
    install.skills,
  ].flatMap((words) => (words.length === 0 ? [] : [words.join(", ")]));

  return chosen.length === 0 ? "Only devbox itself" : chosen.join(" · ");
};

const STATUS = new Map([
  ["failed", "Failed"],
  ["ok", "Done"],
  ["running", "Running"],
]);

/** How a run goes, in words. A status this page does not know, from a newer machine, is quoted as it came. */
export const runStatus = ({ status }: Run) =>
  STATUS.get(status) ?? `Reported “${status}”`;

/** When a run started and, once it ended, how it ended, such as `5m ago, ended without saying how`. */
export const runWhen = (run: Run, now: number) => {
  const started = ago(run.startedAt, now);

  if (run.status === "failed" && run.endedAt === null) {
    return `${started}, ended without saying how`;
  }

  return started;
};

/**
 * The most of its newest runs a spoke reports, as `SHOWN_RUNS` in the CLI's
 * `packages/daemon/src/runs.ts` sets it. A report carries fewer when they would not fit.
 */
export const SHOWN_RUNS = 5;

/** A run with the name of the machine it ran on. */
export interface FleetRun {
  readonly machine: string;
  readonly run: Run;
}

const startOf = ({ run }: FleetRun) => {
  const at = Date.parse(run.startedAt);

  return Number.isNaN(at) ? Number.NEGATIVE_INFINITY : at;
};

const collator = new Intl.Collator("en", { numeric: true });

/** The part of a snapshot that holds the fleet's runs. */
export interface Fleet {
  readonly machines: readonly Machine[];
}

/**
 * Every run the machines in a snapshot report, each with its machine, newest first by when it
 * started. Runs that started at the same moment go by id, newest first, then by machine name, and
 * a run whose start does not read as a time goes last. A machine that reports no runs adds none.
 */
export const fleetRuns = ({ machines }: Fleet) =>
  machines
    .flatMap(({ name, runs }) =>
      (runs ?? []).map((run) => ({ machine: name, run }) satisfies FleetRun)
    )
    .toSorted(
      (a, b) =>
        startOf(b) - startOf(a) ||
        b.run.id.localeCompare(a.run.id) ||
        collator.compare(a.machine, b.machine)
    );

/** The statuses the Activity page filters by, in the order it offers them. */
export const RUN_FILTERS = ["all", "running", "failed", "ok"] as const;

export type RunFilter = (typeof RUN_FILTERS)[number];

/** Which runs the Activity page shows: those of one status, or all. */
export interface ActivityFilter {
  readonly status: RunFilter;
}

const matches = (status: RunFilter, { run }: FleetRun) =>
  status === "all" || run.status === status;

/**
 * What the Activity page shows for `filter`: the runs that match, how many runs each status
 * holds, and the machines that report no runs.
 */
export const fleetActivity = (snapshot: Fleet, { status }: ActivityFilter) => {
  const runs = fleetRuns(snapshot);

  const count = (each: RunFilter) =>
    runs.filter((run) => matches(each, run)).length;

  return {
    counts: {
      all: count("all"),
      failed: count("failed"),
      ok: count("ok"),
      running: count("running"),
    } satisfies Record<RunFilter, number>,
    runs: runs.filter((run) => matches(status, run)),
    silent: snapshot.machines.filter(({ runs: reported }) => reported === null),
  };
};

/**
 * The runs whose title, detail or machine holds `query`, whatever its case and the spaces around
 * it. An empty query finds every run.
 */
export const runsFound = (runs: readonly FleetRun[], query: string) => {
  const wanted = query.trim().toLocaleLowerCase("en");

  return runs.filter(({ machine, run }) =>
    [runTitle(run), runDetail(run) ?? "", machine].some((text) =>
      text.toLocaleLowerCase("en").includes(wanted)
    )
  );
};

const names = new Intl.ListFormat("en", { type: "conjunction" });

const REASONS = ["offline", "noSpoke", "oldSpoke"] as const;

type Reason = (typeof REASONS)[number];

const SILENCE = {
  noSpoke: (list: string, one: boolean) =>
    `The hub has heard from no devbox spoke on ${list}, so it has none of ${one ? "its" : "their"} runs.`,
  offline: (list: string, one: boolean) =>
    `${list} ${one ? "is" : "are"} offline, and the hub has no runs for ${one ? "a machine" : "machines"} it cannot reach.`,
  oldSpoke: (list: string, one: boolean) =>
    `${list} ${one ? "runs" : "run"} an older devbox that reports no runs.`,
} satisfies Record<Reason, (list: string, one: boolean) => string>;

const silenceOf = ({ runs, spoke, state, vitals }: Machine) => {
  if (runs !== null) {
    return null;
  }

  if (state === "offline") {
    return "offline" satisfies Reason;
  }

  return spoke === null && vitals === null
    ? ("noSpoke" satisfies Reason)
    : ("oldSpoke" satisfies Reason);
};

/**
 * Why a machine shows no runs, in one sentence, or null when it reports them. Vitals come only
 * from a spoke, so a machine with vitals had a spoke answer even when the hub has no key to say
 * whether that spoke trusts it.
 */
export const whyNoRuns = (machine: Machine) => {
  const reason = silenceOf(machine);

  return reason === null ? null : SILENCE[reason](machine.name, true);
};

/** One line that names the machines that report no runs, such as `No runs from edge-3 and mac-3`. */
export const noRunsFrom = (machines: readonly Machine[]) =>
  `No runs from ${names.format(machines.map(({ name }) => name))}`;

/** Why each machine that reports no runs has none, one sentence to a reason, as `whyNoRuns` says it. */
export const silentSentences = (machines: readonly Machine[]) =>
  REASONS.flatMap((reason) => {
    const named = machines.flatMap((machine) =>
      silenceOf(machine) === reason ? [machine.name] : []
    );

    return named.length === 0
      ? []
      : [SILENCE[reason](names.format(named), named.length === 1)];
  });

const dayKey = (at: Date) =>
  `${at.getFullYear()}-${at.getMonth() + 1}-${at.getDate()}`;

const SHORT_DAY = new Intl.DateTimeFormat("en", {
  day: "numeric",
  month: "short",
});

const LONG_DAY = new Intl.DateTimeFormat("en", {
  day: "numeric",
  month: "short",
  year: "numeric",
});

const dayLabel = (at: Date, now: number) => {
  const today = new Date(now);

  const yesterday = new Date(
    today.getFullYear(),
    today.getMonth(),
    today.getDate() - 1
  );

  if (dayKey(at) === dayKey(today)) {
    return "Today";
  }

  if (dayKey(at) === dayKey(yesterday)) {
    return "Yesterday";
  }

  return (
    at.getFullYear() === today.getFullYear() ? SHORT_DAY : LONG_DAY
  ).format(at);
};

/** A day of runs: a key that stays the same as the day's label moves from Today to Yesterday. */
export interface RunDay {
  readonly key: string;
  readonly label: string;
  readonly runs: FleetRun[];
}

/**
 * Runs, newest first, cut into the days they started on in the person's own time zone: Today,
 * Yesterday, then a date. A start after `now`, from a machine whose clock runs ahead, counts as
 * now. A run whose start does not read as a time sits under When unknown.
 */
export const runDays = (runs: readonly FleetRun[], now: number) => {
  const days: RunDay[] = [];

  for (const each of runs) {
    const at = new Date(Math.min(Date.parse(each.run.startedAt), now));
    const known = !Number.isNaN(at.getTime());
    const key = known ? dayKey(at) : "unknown";
    const last = days.at(-1);

    if (last?.key === key) {
      last.runs.push(each);
    } else {
      days.push({
        key,
        label: known ? dayLabel(at, now) : "When unknown",
        runs: [each],
      });
    }
  }

  return days;
};

const SECONDS_IN = { hour: 3600, minute: 60 };

const took = (seconds: number) => {
  if (seconds < SECONDS_IN.minute) {
    return `${seconds}s`;
  }

  if (seconds < SECONDS_IN.hour) {
    const rest = seconds % SECONDS_IN.minute;
    const minutes = `${Math.floor(seconds / SECONDS_IN.minute)}m`;

    return rest === 0 ? minutes : `${minutes} ${rest}s`;
  }

  const rest = Math.floor((seconds % SECONDS_IN.hour) / SECONDS_IN.minute);
  const hours = `${Math.floor(seconds / SECONDS_IN.hour)}h`;

  return rest === 0 ? hours : `${hours} ${rest}m`;
};

/**
 * How long a run took, such as `1m 48s`, or how long one still going has run. Null when the run
 * says nothing that backs a length: no end, an end before its start, or a start after `now`.
 */
export const runLength = (run: Run, now: number) => {
  const started = Date.parse(run.startedAt);

  if (run.endedAt === null) {
    if (run.status === "failed") {
      return "ended without saying how";
    }

    return run.status === "running" && started <= now
      ? `running for ${span(now - started)}`
      : null;
  }

  const seconds = Math.round((Date.parse(run.endedAt) - started) / 1000);

  return seconds >= 0 ? took(seconds) : null;
};

const CLOCK = new Intl.DateTimeFormat("en-GB", {
  hour: "2-digit",
  hourCycle: "h23",
  minute: "2-digit",
});

/**
 * When a run started on a 24-hour clock in the person's own time zone, such as `21:20`, as the
 * day it sits under says the date. A start after `now` reads as now, and null stands for a start
 * that does not read as a time.
 */
export const runClock = ({ startedAt }: Run, now: number) => {
  const at = Date.parse(startedAt);

  return Number.isNaN(at) ? null : CLOCK.format(Math.min(at, now));
};

/** How many runs a day holds, as its row says after its name, such as `7 runs`. */
export const runCount = ({ runs }: RunDay) =>
  `${runs.length} ${runs.length === 1 ? "run" : "runs"}`;

const EXACT_DAY = new Intl.DateTimeFormat("en", { dateStyle: "medium" });
const EXACT_MINUTE = new Intl.DateTimeFormat("en", { timeStyle: "short" });

/**
 * When a run started, to the minute, in the person's own time zone, such as `Dec 2, 2026, 10:20 AM`.
 * The day and the minute are formatted apart and joined here, since a browser asked for both at
 * once joins them with a comma or with "at", whichever its own locale data says.
 */
export const exactTime = (iso: string) => {
  const at = new Date(iso);

  return Number.isNaN(at.getTime())
    ? iso
    : `${EXACT_DAY.format(at)}, ${EXACT_MINUTE.format(at)}`;
};

/**
 * When something that began at `since` ended, to the minute: the minute alone, such as `11:05 AM`,
 * on the day it began, and as `exactTime` says it on a later day.
 */
export const exactEnd = (since: string, until: string) => {
  const from = new Date(since);
  const to = new Date(until);

  return !Number.isNaN(from.getTime()) &&
    !Number.isNaN(to.getTime()) &&
    EXACT_DAY.format(from) === EXACT_DAY.format(to)
    ? EXACT_MINUTE.format(to)
    : exactTime(until);
};

/** The key that names one run's log on one machine. */
export const runKey = (machine: string, { id }: Run) => `${machine}\n${id}`;

/**
 * Which runs' log tails are open, kept outside any page so a tail stays open as new data arrives,
 * as a filter hides and shows its run, and between the Activity page and a machine's tab.
 * `showOnly` is for a list of runs: of the runs the list holds, it leaves open the ones the list
 * shows open and no other, and a run in no such list stays as it was.
 */
export const createOpenTails = () => {
  let open: ReadonlySet<string> = new Set();
  const listeners = new Set<() => void>();

  return {
    getOpen: () => open,
    setOpen: (key: string, shown: boolean) => {
      if (open.has(key) === shown) {
        return;
      }

      const next = new Set(open);

      if (shown) {
        next.add(key);
      } else {
        next.delete(key);
      }

      open = next;

      for (const listener of listeners) {
        listener();
      }
    },
    showOnly: (keys: readonly string[], shown: readonly string[]) => {
      const next = new Set(open);
      const wanted = new Set(shown);

      for (const key of keys) {
        if (wanted.has(key)) {
          next.add(key);
        } else {
          next.delete(key);
        }
      }

      if (next.size === open.size && [...next].every((key) => open.has(key))) {
        return;
      }

      open = next;

      for (const listener of listeners) {
        listener();
      }
    },
    subscribe: (listener: () => void) => {
      listeners.add(listener);

      return () => {
        listeners.delete(listener);
      };
    },
  };
};

export const openTails = createOpenTails();
