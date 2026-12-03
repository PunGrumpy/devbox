import { useId, useSyncExternalStore } from "react";

import { PageHead, PANEL, Segments } from "@/components/frame";
import { RunMark } from "@/components/mark";
import { PageLink } from "@/components/page-link";
import { Clipped } from "@/components/popover";
import {
  exactTime,
  fleetActivity,
  openTails,
  RUN_FILTERS,
  runDays,
  runDetail,
  runKey,
  runLength,
  runStatus,
  runTitle,
  runWhen,
  noRunsFrom,
  SHOWN_RUNS,
  silentSentences,
  whyNoRuns,
} from "@/lib/activity";
import type { ActivityFilter, FleetRun, RunFilter } from "@/lib/activity";
import { ago } from "@/lib/machines";
import type { Machine, Run } from "@/lib/machines";
import { hrefOf, router } from "@/lib/route";

const Status = ({ run }: { run: Run }) => (
  <span
    className={`text-nav inline-flex shrink-0 items-center gap-1.5 ${run.status === "failed" ? "text-ink" : "text-soft"}`}
  >
    <RunMark status={run.status} />
    {runStatus(run)}
  </span>
);

const useOpenTails = () =>
  useSyncExternalStore(
    openTails.subscribe,
    openTails.getOpen,
    openTails.getOpen
  );

interface RunTailProps {
  machine: string;
  open: boolean;
  run: Run;
}

/**
 * The last lines a run printed, folded under a summary. Opening or closing it is kept in
 * `openTails`, so it stays as the person left it through the next poll and between pages.
 */
export const RunTail = ({ machine, open, run }: RunTailProps) => (
  <details
    className="mt-2"
    onToggle={(event) => {
      openTails.setOpen(runKey(machine, run), event.currentTarget.open);
    }}
    open={open}
  >
    <summary className="text-nav text-soft hover:text-ink w-fit cursor-pointer">
      {run.tail.length === 1 ? "Last line" : `Last ${run.tail.length} lines`} it
      printed
    </summary>
    <pre className="bg-wash rounded-panel text-soft mt-2 overflow-x-auto px-3 py-2 font-mono text-[0.8125em] leading-normal wrap-anywhere whitespace-pre-wrap">
      {run.tail.join("\n")}
    </pre>
  </details>
);

interface ActivityProps {
  name: string;
  now: number;
  runs: readonly Run[];
}

const RunDetail = ({ run }: { run: Run }) => {
  const detail = runDetail(run);

  return detail === null ? null : (
    <p className="text-nav text-muted mt-0.5 wrap-anywhere">{detail}</p>
  );
};

/** The runs of devbox up a hub asked the machine for, newest first, each with its last lines. */
export const Activity = ({ name, now, runs }: ActivityProps) => {
  const open = useOpenTails();

  return (
    <section className={`${PANEL} p-4`} id="activity">
      {runs.length === 0 ? (
        <p className="text-nav text-soft max-w-(--measure)">
          {`Nothing yet. When this hub updates, publishes or changes ${name}, each run shows here.`}
        </p>
      ) : (
        <ol className="flex flex-col">
          {runs.map((run) => (
            <li
              className="border-rule-half border-t py-3 first:border-t-0 first:pt-0 last:pb-0"
              key={run.id}
            >
              <div className="flex flex-wrap items-center justify-between gap-x-3">
                <Clipped>{runTitle(run)}</Clipped>
                <Status run={run} />
              </div>
              <div className="text-nav text-muted mt-0.5">
                {runWhen(run, now)}
              </div>
              <RunDetail run={run} />
              {run.tail.length === 0 ? null : (
                <RunTail
                  machine={name}
                  open={open.has(runKey(name, run))}
                  run={run}
                />
              )}
            </li>
          ))}
        </ol>
      )}
    </section>
  );
};

const FILTER_LABEL = {
  all: "All",
  failed: "Failed",
  ok: "Done",
  running: "Running",
} satisfies Record<RunFilter, string>;

const NONE = {
  all: "No runs",
  failed: "No run failed",
  ok: "No run succeeded",
  running: "Nothing is running",
} satisfies Record<RunFilter, string>;

const EVERY_RUN = hrefOf({ kind: "activity", machine: null, status: "all" });

interface FiltersProps extends ActivityFilter {
  counts: Record<RunFilter, number>;
  machines: readonly Machine[];
}

const Filters = ({ counts, machine, machines, status }: FiltersProps) => {
  const id = useId();

  if (machines.length === 0) {
    return null;
  }

  return (
    <div className="flex flex-wrap items-center gap-2">
      <label className="sr-only" htmlFor={id}>
        Machine
      </label>
      <select
        className="edge text-nav text-ink h-7.5 max-w-full cursor-pointer rounded-full px-3 [--fill:var(--surface)]"
        id={id}
        onChange={(event) => {
          router.navigate({
            kind: "activity",
            machine: event.target.value === "" ? null : event.target.value,
            status,
          });
        }}
        value={machine ?? ""}
      >
        <option value="">All machines</option>
        {machines.map(({ name }) => (
          <option key={name} value={name}>
            {name}
          </option>
        ))}
      </select>
      {counts.all === 0 && status === "all" ? null : (
        <Segments
          label="Status"
          segments={RUN_FILTERS.map((each) => ({
            count: counts[each],
            current: each === status,
            href: hrefOf({ kind: "activity", status: each, machine }),
            key: each,
            label: FILTER_LABEL[each],
          }))}
        />
      )}
    </div>
  );
};

interface StartedProps {
  at: string;
  now: number;
  running: string | null;
}

const Started = ({ at, now, running }: StartedProps) => {
  const exact = exactTime(at);

  if (Number.isNaN(Date.parse(at))) {
    return <span>{`Started “${at}”`}</span>;
  }

  return running === null ? (
    <time dateTime={at} title={exact}>
      {ago(at, now)}
      <span className="sr-only">{`, ${exact}`}</span>
    </time>
  ) : (
    <time dateTime={at} title={`Started ${exact}`}>
      {running}
      <span className="sr-only">{`, started ${exact}`}</span>
    </time>
  );
};

interface FleetRowProps extends FleetRun {
  now: number;
  open: boolean;
}

const FleetRow = ({ machine, now, open, run }: FleetRowProps) => {
  const length = runLength(run, now);
  const running = run.status === "running" ? length : null;
  const last = run.status === "failed" ? run.tail.at(-1) : undefined;

  return (
    <li className="border-rule-half border-t px-4 py-3 first:border-t-0">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
        <span className="min-w-0 wrap-anywhere">
          {runTitle(run)}{" "}
          <PageLink
            className="text-nav text-soft hover:text-ink ml-1 transition-[color] duration-150 ease-out"
            href={hrefOf({ kind: "machine", name: machine, tab: "activity" })}
          >
            {machine}
          </PageLink>
        </span>
        <Status run={run} />
      </div>
      <p className="text-nav text-muted mt-0.5 tabular-nums">
        <Started at={run.startedAt} now={now} running={running} />
        {length === null || running !== null ? null : ` · ${length}`}
      </p>
      <RunDetail run={run} />
      {last === undefined ? null : (
        <p className="text-soft mt-1.5 font-mono text-[0.8125rem] leading-normal wrap-anywhere">
          {last}
        </p>
      )}
      {run.tail.length === 0 ? null : (
        <RunTail machine={machine} open={open} run={run} />
      )}
    </li>
  );
};

const emptyText = ({ machine, status }: ActivityFilter, filtered: boolean) => {
  if (!filtered) {
    return "No runs yet. Each time this hub updates, publishes or changes a machine, the run shows here.";
  }

  return machine === null
    ? `${NONE[status]}.`
    : `${NONE[status]} on ${machine}.`;
};

interface FleetActivityProps {
  filter: ActivityFilter;
  machines: readonly Machine[];
  now: number;
}

/**
 * The runs every machine reports, newest first and by day, with a filter for one machine and one
 * status that lives in the address. Below them, one line names the machines that report none.
 */
export const FleetActivity = ({
  filter,
  machines,
  now,
}: FleetActivityProps) => {
  const id = useId();
  const open = useOpenTails();
  const view = fleetActivity({ machines }, filter);
  const days = runDays(view.runs, now);
  const filtered = view.machine !== null || filter.status !== "all";
  const chosen = machines.find(({ name }) => name === view.machine);
  const reason = chosen === undefined ? null : whyNoRuns(chosen);

  return (
    <>
      <PageHead title="Activity" />
      <div className="text-nav text-soft flex max-w-(--measure) flex-col gap-1.5 leading-normal">
        <p>{`The newest runs each machine reports, up to ${SHOWN_RUNS} from each.`}</p>
        {view.unknown === null ? null : (
          <p className="text-ink">{`The hub knows no machine called “${view.unknown}”, so this shows every machine.`}</p>
        )}
      </div>
      <Filters
        counts={view.counts}
        machine={view.machine}
        machines={machines}
        status={filter.status}
      />
      {days.length === 0 ? (
        <div
          className={`${PANEL} text-nav text-soft flex flex-wrap items-center gap-x-3 gap-y-2 p-4`}
        >
          <p className="max-w-(--measure)">
            {reason ??
              emptyText({ ...filter, machine: view.machine }, filtered)}
          </p>
          {filtered ? (
            <a
              className="text-ink hover:text-soft underline underline-offset-3 transition-[color] duration-150 ease-out"
              href={EVERY_RUN}
            >
              Show every run
            </a>
          ) : null}
        </div>
      ) : (
        <div className={`${PANEL} overflow-hidden`}>
          {days.map((day) => (
            <section
              aria-labelledby={`${id}-${day.key}`}
              className="border-rule-half border-t first:border-t-0"
              key={day.key}
            >
              <h2
                className="text-label px-4 pt-3 pb-0.5 text-[0.8125rem]"
                id={`${id}-${day.key}`}
              >
                {day.label}
              </h2>
              <ol>
                {day.runs.map((each) => (
                  <FleetRow
                    key={runKey(each.machine, each.run)}
                    machine={each.machine}
                    now={now}
                    open={open.has(runKey(each.machine, each.run))}
                    run={each.run}
                  />
                ))}
              </ol>
            </section>
          ))}
        </div>
      )}
      {view.machine !== null || view.silent.length === 0 ? null : (
        <details className="text-nav text-soft max-w-(--measure) leading-normal">
          <summary className="hover:text-ink w-fit cursor-pointer transition-[color] duration-150 ease-out">
            {noRunsFrom(view.silent)}
          </summary>
          <div className="mt-1.5 flex flex-col gap-1.5">
            {silentSentences(view.silent).map((sentence) => (
              <p key={sentence}>{sentence}</p>
            ))}
          </div>
        </details>
      )}
    </>
  );
};
