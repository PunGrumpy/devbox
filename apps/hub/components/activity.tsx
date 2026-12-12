import {
  Accordion,
  AccordionHeader,
  AccordionItem,
  AccordionPanel,
  AccordionTrigger,
} from "@ui-sdk/react/accordion";
import { useId, useState, useSyncExternalStore } from "react";
import type { ReactNode } from "react";

import { SystemMark } from "@/components/brand";
import { Card, EmptyCard, Frame, Unknown } from "@/components/frame";
import { ChevronIcon } from "@/components/icons";
import type { SolidName } from "@/components/icons";
import {
  ColumnHead,
  FlushTable,
  TabRow,
  TEXT_LINK,
  Toolbar,
  ToolSearch,
} from "@/components/list";
import { RunMark } from "@/components/mark";
import { PageLink } from "@/components/page-link";
import { Clipped } from "@/components/popover";
import { RunLog } from "@/components/run-log";
import {
  exactTime,
  fleetActivity,
  noRunsFrom,
  openTails,
  RUN_FILTERS,
  runClock,
  runCount,
  runDays,
  runDetail,
  runKey,
  runLength,
  runsFound,
  runStatus,
  runTitle,
  runWhen,
  SHOWN_RUNS,
  silentSentences,
  whyNoRuns,
} from "@/lib/activity";
import type { ActivityFilter, RunDay, RunFilter } from "@/lib/activity";
import type { Machine, Run } from "@/lib/machines";
import { hrefOf } from "@/lib/route";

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
  /** The lines under the title: when it ran, what it put there, how it failed. */
  children: ReactNode;
  className: string;
  /** How long the run took, said beside how it went. */
  length: string | null;
  machine: string;
  run: Run;
}

const TOP =
  "flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 pl-5";

const RunHow = ({ length, run }: Pick<RunRowProps, "length" | "run">) => (
  <span className="flex shrink-0 items-baseline gap-x-3">
    {length === null ? null : (
      <span className="text-nav text-muted tabular-nums">{length}</span>
    )}
    <Status run={run} />
  </span>
);

/**
 * One run on a machine's Activity tab: what it was, how it went, and the lines about it. A run
 * with a log is a row to press, anywhere on it, and the log opens under it. A run that printed
 * nothing is the same row with nothing to open, its title in line with the others.
 */
export const RunRow = ({
  children,
  className,
  length,
  machine,
  run,
}: RunRowProps) => {
  if (!hasLog(run)) {
    return (
      <li className={className}>
        <div className={TOP}>
          <h3 className="inline min-w-0 wrap-anywhere">{runTitle(run)}</h3>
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
          <h3 className="inline min-w-0">
            <AccordionHeader className="inline" render={<span />}>
              <AccordionTrigger className="group text-ink hover:after:bg-wash cursor-pointer text-left outline-none after:absolute after:-inset-x-2 after:-inset-y-1.5 after:rounded-lg focus-visible:after:outline-2 focus-visible:after:outline-(--focus)">
                <ChevronIcon className="text-muted group-hover:text-ink mr-2 -ml-5 inline size-3 rotate-90 align-[-0.0625em] transition-[rotate] duration-(--speed-press) ease-out group-data-open:rotate-180 motion-reduce:transition-none" />
                <span className="wrap-anywhere">{runTitle(run)}</span>
              </AccordionTrigger>
            </AccordionHeader>
          </h3>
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

/**
 * The runs of devbox up a hub asked the machine for, newest first, in a framed panel under a Runs
 * head, each a row that opens onto its log.
 */
export const Activity = ({ name, now, runs }: ActivityProps) => (
  <Frame
    icon="activity"
    meta={runs.length === 0 ? undefined : String(runs.length)}
    title="Runs"
  >
    {runs.length === 0 ? (
      <EmptyCard>
        {`Nothing yet. When this hub updates, publishes or changes ${name}, each run shows here.`}
      </EmptyCard>
    ) : (
      <Card flush>
        <RunList keys={runs.map((run) => runKey(name, run))}>
          {runs.map((run) => (
            <RunRow
              className="border-rule-half border-t px-4 py-3.5 first:border-t-0"
              key={run.id}
              length={run.status === "running" ? null : runLength(run, now)}
              machine={name}
              run={run}
            >
              <p className="text-nav text-muted mt-0.5">{runWhen(run, now)}</p>
              <RunDetail run={run} />
            </RunRow>
          ))}
        </RunList>
      </Card>
    )}
  </Frame>
);

/**
 * The Runs panel of a machine whose spoke reports no runs, saying why in one line, for the
 * Activity tab to show in place of `Activity`.
 */
export const NoRuns = ({ machine }: { machine: Machine }) => (
  <Frame icon="activity" title="Runs">
    <EmptyCard>{whyNoRuns(machine)}</EmptyCard>
  </Frame>
);

const FILTER_TABS = {
  all: { icon: "activity", label: "All" },
  failed: { icon: "warning", label: "Failed" },
  ok: { icon: "online", label: "Done" },
  running: { icon: "run", label: "Running" },
} satisfies Record<RunFilter, { icon: SolidName; label: string }>;

const NONE = {
  all: "No runs",
  failed: "No run failed",
  ok: "No run succeeded",
  running: "Nothing is running",
} satisfies Record<RunFilter, string>;

const EVERY_RUN = hrefOf({ kind: "activity", status: "all" });

const HEADS = [
  { icon: "clock", label: "When" },
  { icon: "activity", label: "What" },
  { icon: "machines", label: "Machine" },
  { icon: "timer", label: "Took" },
  { icon: "live", label: "State" },
] as const satisfies readonly { icon: SolidName; label: string }[];

const When = ({ now, run }: { now: number; run: Run }) => {
  const clock = runClock(run, now);

  if (clock === null) {
    return <Unknown />;
  }

  const exact = exactTime(run.startedAt);

  return (
    <time
      className="text-soft font-mono text-[0.75rem]"
      dateTime={run.startedAt}
      title={exact}
    >
      <span aria-hidden="true">{clock}</span>
      <span className="sr-only">{exact}</span>
    </time>
  );
};

const TITLE =
  "group text-ink inline-flex cursor-pointer items-center gap-1.5 text-left outline-none after:absolute after:inset-0 focus-visible:after:outline-2 focus-visible:after:-outline-offset-2 focus-visible:after:outline-(--focus)";

interface WhatProps {
  log: string;
  onToggle: () => void;
  open: boolean;
  run: Run;
}

const What = ({ log, onToggle, open, run }: WhatProps) => {
  const detail = runDetail(run);
  const last = run.status === "failed" ? run.tail.at(-1) : undefined;

  return (
    <span className="flex min-w-0 flex-col gap-0.5 py-2">
      <span className="flex min-w-0 items-center gap-2">
        {hasLog(run) ? (
          <button
            aria-controls={open ? log : undefined}
            aria-expanded={open}
            className={TITLE}
            onClick={onToggle}
            type="button"
          >
            <ChevronIcon className="text-muted group-hover:text-ink size-3 shrink-0 rotate-90 transition-[rotate] duration-(--speed-press) ease-out group-aria-expanded:rotate-180 motion-reduce:transition-none" />
            {runTitle(run)}
          </button>
        ) : (
          <span className="text-ink pl-4.5">{runTitle(run)}</span>
        )}
        {detail === null ? null : (
          <Clipped className="text-muted max-w-80">{detail}</Clipped>
        )}
      </span>
      {last === undefined ? null : (
        <Clipped className="text-soft max-w-160 pl-4.5 font-mono text-[0.75rem] leading-normal">
          {last}
        </Clipped>
      )}
    </span>
  );
};

interface FleetRowProps {
  machine: Machine | undefined;
  name: string;
  now: number;
  open: boolean;
  run: Run;
}

const FleetRow = ({ machine, name, now, open, run }: FleetRowProps) => {
  const log = useId();
  const length = runLength(run, now);

  return (
    <>
      <tr className="hover:bg-hover relative transition-[background-color] duration-(--speed-quick) [&>td]:h-11.25">
        <td>
          <When now={now} run={run} />
        </td>
        <td className="min-w-96">
          <What
            log={log}
            onToggle={() => {
              openTails.setOpen(runKey(name, run), !open);
            }}
            open={open}
            run={run}
          />
        </td>
        <td>
          <span className="flex items-center gap-2">
            {machine === undefined ? null : <SystemMark machine={machine} />}
            <PageLink
              className="text-ink hover:text-soft relative z-1 transition-[color] duration-(--speed-quick) ease-out"
              href={hrefOf({ kind: "machine", tab: "activity", name })}
            >
              {name}
            </PageLink>
          </span>
        </td>
        <td className="text-soft tabular-nums">{length ?? <Unknown />}</td>
        <td className="w-full">
          <Status run={run} />
        </td>
      </tr>
      {open ? (
        <tr>
          <td className="py-3" colSpan={HEADS.length} id={log}>
            <RunLog machine={name} run={run.id} tail={run.tail} />
          </td>
        </tr>
      ) : null}
    </>
  );
};

const DayRows = ({
  day,
  machines,
  now,
  open,
}: {
  day: RunDay;
  machines: ReadonlyMap<string, Machine>;
  now: number;
  open: ReadonlySet<string>;
}) => (
  <tbody>
    <tr>
      <th
        className="bg-wash text-ink h-8 text-[0.8125rem] font-medium [tbody+tbody_&]:border-t [tbody+tbody_&]:border-(--rule-half)"
        colSpan={HEADS.length}
        scope="rowgroup"
      >
        {day.label}
        <span className="text-muted font-normal">{` · ${runCount(day)}`}</span>
      </th>
    </tr>
    {day.runs.map(({ machine, run }) => (
      <FleetRow
        key={runKey(machine, run)}
        machine={machines.get(machine)}
        name={machine}
        now={now}
        open={open.has(runKey(machine, run))}
        run={run}
      />
    ))}
  </tbody>
);

const NoneShown = ({
  onClear,
  query,
  status,
}: ActivityFilter & { onClear: () => void; query: string }) => {
  if (query.trim() !== "") {
    return (
      <EmptyCard>
        {`No run’s name or machine holds “${query.trim()}”.`}
        <button className={TEXT_LINK} onClick={onClear} type="button">
          Clear the search
        </button>
      </EmptyCard>
    );
  }

  return status === "all" ? (
    <EmptyCard>
      No runs yet. Each time this hub updates, publishes or changes a machine,
      the run shows here.
    </EmptyCard>
  ) : (
    <EmptyCard>
      {`${NONE[status]}.`}
      <a className={TEXT_LINK} href={EVERY_RUN}>
        Show every run
      </a>
    </EmptyCard>
  );
};

interface FleetActivityProps {
  filter: ActivityFilter;
  machines: readonly Machine[];
  now: number;
}

/**
 * The runs every machine reports as ServerOS lists its activity: tabs for each status with their
 * counts, at their own address, a search by what ran and where, then one table flush to the page
 * with a row for each day, newest first, and a run's log opening under its row. Below them, one line names the machines that
 * report none, and a footnote says how many runs each machine gives.
 */
export const FleetActivity = ({
  filter,
  machines,
  now,
}: FleetActivityProps) => {
  const open = useSyncExternalStore(
    openTails.subscribe,
    openTails.getOpen,
    openTails.getOpen
  );

  const [query, setQuery] = useState("");
  const view = fleetActivity({ machines }, filter);
  const days = runDays(runsFound(view.runs, query), now);
  const none = view.counts.all === 0 && filter.status === "all";
  const byName = new Map(machines.map((machine) => [machine.name, machine]));

  return (
    <>
      {none ? null : (
        <TabRow
          current={filter.status}
          label="Status"
          tabs={RUN_FILTERS.map((each) => ({
            count: view.counts[each],
            href: hrefOf({ kind: "activity", status: each }),
            icon: FILTER_TABS[each].icon,
            key: each,
            label: FILTER_TABS[each].label,
          }))}
        />
      )}
      {none ? null : (
        <Toolbar>
          <ToolSearch label="Search runs" onChange={setQuery} value={query} />
        </Toolbar>
      )}
      {days.length === 0 ? (
        <NoneShown
          onClear={() => {
            setQuery("");
          }}
          query={query}
          status={filter.status}
        />
      ) : (
        <FlushTable label="Runs">
          <thead>
            <tr>
              {HEADS.map(({ icon, label }) => (
                <th key={label} scope="col">
                  <ColumnHead icon={icon}>{label}</ColumnHead>
                </th>
              ))}
            </tr>
          </thead>
          {days.map((day) => (
            <DayRows
              day={day}
              key={day.key}
              machines={byName}
              now={now}
              open={open}
            />
          ))}
        </FlushTable>
      )}
      {view.silent.length === 0 ? null : (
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
      <p className="text-nav text-muted max-w-(--measure) leading-normal">{`The newest runs each machine reports, up to ${SHOWN_RUNS} from each.`}</p>
    </>
  );
};
