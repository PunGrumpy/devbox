import {
  Accordion,
  AccordionHeader,
  AccordionItem,
  AccordionPanel,
  AccordionTrigger,
} from "@ui-sdk/react/accordion";
import { useId, useSyncExternalStore } from "react";
import type { ReactNode } from "react";

import { PageHead, PANEL, Segments } from "@/components/frame";
import { ChevronIcon } from "@/components/icons";
import { RunMark } from "@/components/mark";
import { PageLink } from "@/components/page-link";
import { RunLog } from "@/components/run-log";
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

const hasLog = ({ status, tail }: Run) =>
  tail.length > 0 || status === "running";

interface RunListProps {
  children: ReactNode;
  keys: readonly string[];
}

const RunList = ({ children, keys }: RunListProps) => {
  const open = useSyncExternalStore(
    openTails.subscribe,
    openTails.getOpen,
    openTails.getOpen
  );

  return (
    <Accordion
      multiple
      onValueChange={(shown) => {
        openTails.showOnly(keys, shown);
      }}
      render={<ol />}
      value={keys.filter((key) => open.has(key))}
    >
      {children}
    </Accordion>
  );
};

interface RunRowProps {
  /** What stands beside the title, such as the machine the run was on. */
  beside?: ReactNode;
  /** The lines under the title: when it ran, what it put there, how it failed. */
  children: ReactNode;
  className: string;
  /** The level of the heading a run's title is, under the heading over the list. */
  level: 2 | 3;
  /** How long the run took, said beside how it went. */
  length?: string | null;
  machine: string;
  run: Run;
}

const TOP =
  "flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 pl-5";

const RunHow = ({ length, run }: Pick<RunRowProps, "length" | "run">) => (
  <span className="flex shrink-0 items-baseline gap-x-3">
    {length === null || length === undefined ? null : (
      <span className="text-nav text-muted tabular-nums">{length}</span>
    )}
    <Status run={run} />
  </span>
);

/**
 * One run: what it was, how it went, and the lines about it. A run with a log is a row to press,
 * anywhere on it, and the log opens under it. A run that printed nothing is the same row with
 * nothing to open, its title in line with the others.
 */
export const RunRow = ({
  beside,
  children,
  className,
  length,
  level,
  machine,
  run,
}: RunRowProps) => {
  const Title = level === 2 ? "h2" : "h3";

  if (!hasLog(run)) {
    return (
      <li className={className}>
        <div className={TOP}>
          <div className="min-w-0">
            <Title className="inline wrap-anywhere">{runTitle(run)}</Title>
            {beside}
          </div>
          <RunHow length={length} run={run} />
        </div>
        <div className="pl-5">{children}</div>
      </li>
    );
  }

  return (
    <AccordionItem
      className={className}
      render={<li />}
      value={runKey(machine, run)}
    >
      <div className="relative">
        <div className={TOP}>
          <div className="min-w-0">
            <AccordionHeader className="inline" render={<Title />}>
              <AccordionTrigger className="group text-ink hover:after:bg-wash cursor-pointer text-left outline-none after:absolute after:-inset-x-2 after:-inset-y-1.5 after:rounded-lg focus-visible:after:outline-2 focus-visible:after:outline-(--focus)">
                <ChevronIcon className="text-muted group-hover:text-ink mr-2 -ml-5 inline size-3 rotate-90 align-[-0.0625em] transition-[rotate] duration-(--speed-press) ease-out group-data-open:rotate-180 motion-reduce:transition-none" />
                <span className="wrap-anywhere">{runTitle(run)}</span>
              </AccordionTrigger>
            </AccordionHeader>
            {beside}
          </div>
          <RunHow length={length} run={run} />
        </div>
        <div className="pl-5">{children}</div>
      </div>
      <AccordionPanel className="enter pt-2 sm:pl-5">
        <RunLog machine={machine} run={run.id} tail={run.tail} />
      </AccordionPanel>
    </AccordionItem>
  );
};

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

/** The runs of devbox up a hub asked the machine for, newest first, each opening onto its log. */
export const Activity = ({ name, now, runs }: ActivityProps) => (
  <section className={`${PANEL} p-4`} id="activity">
    {runs.length === 0 ? (
      <p className="text-nav text-soft max-w-(--measure)">
        {`Nothing yet. When this hub updates, publishes or changes ${name}, each run shows here.`}
      </p>
    ) : (
      <RunList keys={runs.map((run) => runKey(name, run))}>
        {runs.map((run) => (
          <RunRow
            className="border-rule-half border-t py-3 first:border-t-0 first:pt-0 last:pb-0"
            key={run.id}
            level={2}
            machine={name}
            run={run}
          >
            <p className="text-nav text-muted mt-0.5">{runWhen(run, now)}</p>
            <RunDetail run={run} />
          </RunRow>
        ))}
      </RunList>
    )}
  </section>
);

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
}

const ABOVE = "relative z-1 w-fit";

const FleetRow = ({ machine, now, run }: FleetRowProps) => {
  const length = runLength(run, now);
  const running = run.status === "running" ? length : null;
  const last = run.status === "failed" ? run.tail.at(-1) : undefined;

  return (
    <RunRow
      beside={
        <PageLink
          className={`${ABOVE} text-nav text-soft hover:text-ink ml-2 transition-[color] duration-(--speed-quick) ease-out`}
          href={hrefOf({ kind: "machine", name: machine, tab: "activity" })}
        >
          {machine}
        </PageLink>
      }
      className="border-rule-half border-t px-4 py-3 first:border-t-0"
      length={running === null ? length : null}
      level={3}
      machine={machine}
      run={run}
    >
      <p className={`${ABOVE} text-nav text-muted mt-0.5 tabular-nums`}>
        <Started at={run.startedAt} now={now} running={running} />
      </p>
      <RunDetail run={run} />
      {last === undefined ? null : (
        <p
          className={`${ABOVE} text-soft mt-1.5 font-mono text-[0.8125rem] leading-normal wrap-anywhere`}
        >
          {last}
        </p>
      )}
    </RunRow>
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
              className="text-ink hover:text-soft underline underline-offset-3 transition-[color] duration-(--speed-quick) ease-out"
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
              <RunList
                keys={day.runs.map((each) => runKey(each.machine, each.run))}
              >
                {day.runs.map((each) => (
                  <FleetRow
                    key={runKey(each.machine, each.run)}
                    machine={each.machine}
                    now={now}
                    run={each.run}
                  />
                ))}
              </RunList>
            </section>
          ))}
        </div>
      )}
      {view.machine !== null || view.silent.length === 0 ? null : (
        <details className="text-nav text-soft max-w-(--measure) leading-normal">
          <summary className="hover:text-ink w-fit cursor-pointer transition-[color] duration-(--speed-quick) ease-out">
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
