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
import {
  FlushHead,
  FlushTable,
  TabRow,
  NoneShown,
  TEXT_LINK,
  Toolbar,
  ToolSearch,
} from "@/components/list";
import { RunMark } from "@/components/mark";
import { PageLink } from "@/components/page-link";
import { Clipped } from "@/components/popover";
import { RunLog } from "@/components/run-log";
import {
  clockOf,
  exactTime,
  fleetActivity,
  noRunsFrom,
  openTails,
  RUN_FILTERS,
  RUN_HEADS,
  RUN_TABS,
  runCount,
  runDays,
  runDetail,
  runKey,
  runLength,
  runsFound,
  runStatus,
  runTitle,
  runWhen,
  silentSentences,
  whyNoRuns,
} from "@/lib/activity";
import type { ActivityFilter, RunDay, RunFilter } from "@/lib/activity";
import { ago } from "@/lib/machines";
import type { Machine, Run } from "@/lib/machines";
import { hrefOf } from "@/lib/route";

/** How a run went, in words beside its mark. */
export const RunState = ({ run }: { run: Run }) => (
  <span
    className={`flex shrink-0 items-center gap-2 text-sm ${run.status === "failed" ? "text-fg" : "text-muted"}`}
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
  children: ReactNode;
  className: string;
  length: string | null;
  machine: string;
  run: Run;
}

const TOP = "flex flex-wrap items-start justify-between gap-x-3 gap-y-1 pl-4";

const RunHow = ({ length, run }: Pick<RunRowProps, "length" | "run">) => (
  <span className="flex shrink-0 items-center gap-x-3">
    {length === null ? null : (
      <span className="text-muted text-sm tabular-nums">{length}</span>
    )}
    <RunState run={run} />
  </span>
);

const RunRow = ({ children, className, length, machine, run }: RunRowProps) => {
  if (!hasLog(run)) {
    return (
      <li className={className}>
        <div className={TOP}>
          <h3 className="inline min-w-0 wrap-anywhere">{runTitle(run)}</h3>
          <RunHow length={length} run={run} />
        </div>
        <div className="pl-4">{children}</div>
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
              <AccordionTrigger className="group text-fg hover:after:bg-fg/4 after:rounded-chip cursor-pointer text-left outline-none after:absolute after:-inset-x-2 after:-inset-y-2 focus-visible:after:outline-2 focus-visible:after:outline-(--focus)">
                <ChevronIcon className="text-muted group-hover:text-fg mr-1 -ml-4 inline size-3 rotate-90 align-[-0.0625em] transition-[rotate] duration-(--speed-turn) group-data-open:rotate-180 motion-reduce:transition-none" />
                <span className="wrap-anywhere">{runTitle(run)}</span>
              </AccordionTrigger>
            </AccordionHeader>
          </h3>
          <RunHow length={length} run={run} />
        </div>
        <div className="pl-4">{children}</div>
      </div>
      <AccordionPanel className="enter pt-2 sm:pl-4">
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

const WhyFailed = ({
  className = "",
  run: { status, tail },
}: {
  className?: string;
  run: Run;
}) => {
  const last = status === "failed" ? tail.at(-1) : undefined;

  return last === undefined ? null : (
    <Clipped
      className={`text-muted font-mono text-xs leading-normal ${className}`}
    >
      {last}
    </Clipped>
  );
};

const RunDetail = ({ run }: { run: Run }) => {
  const detail = runDetail(run);

  return detail === null ? null : (
    <p className="text-muted mt-1 text-sm wrap-anywhere">{detail}</p>
  );
};

/**
 * The runs of devbox up a hub asked the machine for, newest first, in a framed panel under a Runs
 * head, each a row that opens onto its log.
 */
export const Activity = ({ name, now, runs }: ActivityProps) => (
  <Frame
    meta={runs.length === 0 ? undefined : String(runs.length)}
    title="Runs"
  >
    {runs.length === 0 ? (
      <EmptyCard>No runs yet.</EmptyCard>
    ) : (
      <Card flush>
        <RunList keys={runs.map((run) => runKey(name, run))}>
          {runs.map((run) => (
            <RunRow
              className="border-line border-t px-4 py-4 first:border-t-0"
              key={run.id}
              length={run.status === "running" ? null : runLength(run, now)}
              machine={name}
              run={run}
            >
              <p className="text-muted mt-1 text-sm">{runWhen(run, now)}</p>
              <RunDetail run={run} />
              <WhyFailed className="mt-1" run={run} />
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
  <Frame title="Runs">
    <EmptyCard>{whyNoRuns(machine)}</EmptyCard>
  </Frame>
);

const NONE = {
  all: "No runs",
  failed: "No run failed",
  ok: "No run succeeded",
  running: "Nothing is running",
} satisfies Record<RunFilter, string>;

const EVERY_RUN = hrefOf({ kind: "activity", status: "all" });

/** When a row of a table cut into days was: the clock, then how long ago. */
export const RowTime = ({ at, now }: { at: string; now: number }) => {
  const clock = clockOf(at, now);

  if (clock === null) {
    return <Unknown />;
  }

  const exact = exactTime(at);

  return (
    <span className="text-muted inline-flex items-baseline gap-2 whitespace-nowrap">
      <time className="font-mono text-xs" dateTime={at} title={exact}>
        <span aria-hidden="true">{clock}</span>
        <span className="sr-only">{exact}</span>
      </time>
      <span aria-hidden="true" className="text-muted">
        ·
      </span>
      <span className="text-xs tabular-nums">{ago(at, now)}</span>
    </span>
  );
};

const TITLE =
  "group text-fg inline-flex cursor-pointer items-center gap-1 text-left outline-none after:absolute after:inset-0 focus-visible:after:outline-2 focus-visible:after:-outline-offset-2 focus-visible:after:outline-(--focus)";

interface WhatProps {
  log: string;
  onToggle: () => void;
  open: boolean;
  run: Run;
}

const What = ({ log, onToggle, open, run }: WhatProps) => {
  const detail = runDetail(run);

  return (
    <span className="flex min-w-0 flex-col gap-1 py-2">
      <span className="flex min-w-0 items-center gap-2">
        {hasLog(run) ? (
          <button
            aria-controls={open ? log : undefined}
            aria-expanded={open}
            className={TITLE}
            onClick={onToggle}
            type="button"
          >
            <ChevronIcon className="text-muted group-hover:text-fg size-3 shrink-0 rotate-90 transition-[rotate] duration-(--speed-turn) group-aria-expanded:rotate-180 motion-reduce:transition-none" />
            {runTitle(run)}
          </button>
        ) : (
          <span className="text-fg pl-4">{runTitle(run)}</span>
        )}
        {detail === null ? null : (
          <Clipped className="text-muted max-w-80">{detail}</Clipped>
        )}
      </span>
      <WhyFailed
        className="max-w-160 pl-4 @max-6xl:w-0 @max-6xl:min-w-full"
        run={run}
      />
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
      <tr className="hover:bg-fg/6 relative transition-[background-color] duration-(--speed-quick) [&>td]:h-11.25">
        <td>
          <RowTime at={run.startedAt} now={now} />
        </td>
        <td>
          <RunState run={run} />
        </td>
        <td className="@4xl:min-w-96">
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
              className="text-fg hover:text-muted relative z-1 transition-[color] duration-(--speed-quick) ease-out"
              href={hrefOf({ kind: "machine", tab: "activity", name })}
            >
              <Clipped className="max-w-[max(7rem,min(12rem,14cqw))]">
                {name}
              </Clipped>
            </PageLink>
          </span>
        </td>
        <td className="text-muted w-full tabular-nums">
          {length ?? <Unknown />}
        </td>
      </tr>
      {open ? (
        <tr>
          <td className="py-3" colSpan={RUN_HEADS.length} id={log}>
            <div className="sticky left-(--page-x) w-[calc(100cqw-2*var(--page-x))]">
              <RunLog machine={name} run={run.id} tail={run.tail} />
            </div>
          </td>
        </tr>
      ) : null}
    </>
  );
};

interface DayHeadProps {
  /** How many the day holds, in words, such as `7 runs`. */
  count: string;
  columns: number;
  label: string;
}

/** The row over a day's rows, which names the day. */
export const DayHead = ({ columns, count, label }: DayHeadProps) => (
  <tr>
    <th
      className="bg-fg/4 text-fg [tbody+tbody_&]:border-line h-8 text-sm [tbody+tbody_&]:border-t"
      colSpan={columns}
      scope="rowgroup"
    >
      {label}
      <span className="text-muted font-normal">{` · ${count}`}</span>
    </th>
  </tr>
);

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
    <DayHead
      columns={RUN_HEADS.length}
      count={runCount(day)}
      label={day.label}
    />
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
            key: each,
            label: RUN_TABS[each],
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
          searched="run’s name or machine"
        >
          {filter.status === "all" ? (
            "No runs yet."
          ) : (
            <>
              {`${NONE[filter.status]}.`}
              <a className={TEXT_LINK} href={EVERY_RUN}>
                Show every run
              </a>
            </>
          )}
        </NoneShown>
      ) : (
        <FlushTable label="Runs">
          <FlushHead heads={RUN_HEADS} />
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
        <details className="text-muted max-w-(--measure) text-sm leading-normal">
          <summary className="hover:text-fg relative w-fit cursor-pointer transition-[color] duration-(--speed-quick) ease-out after:absolute after:-inset-x-1 after:-inset-y-2">
            {noRunsFrom(view.silent)}
          </summary>
          <div className="mt-2 flex flex-col gap-2">
            {silentSentences(view.silent).map((sentence) => (
              <p key={sentence}>{sentence}</p>
            ))}
          </div>
        </details>
      )}
    </>
  );
};
