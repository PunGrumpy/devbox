import {
  Accordion,
  AccordionHeader,
  AccordionItem,
  AccordionPanel,
  AccordionTrigger,
} from "@ui-sdk/react/accordion";
import { useSyncExternalStore } from "react";
import type { ReactNode } from "react";

import { Card, EmptyCard, Frame, Unknown } from "@/components/frame";
import { ChevronIcon } from "@/components/icons";
import { RunMark } from "@/components/mark";
import { Clipped } from "@/components/popover";
import { RunLog } from "@/components/run-log";
import {
  clockOf,
  exactTime,
  hasLog,
  openTails,
  runDetail,
  runKey,
  runLength,
  runStatus,
  runTitle,
  runWhen,
  whyNoRuns,
} from "@/lib/activity";
import { ago } from "@/lib/machines";
import type { Machine, Run } from "@/lib/machines";

/** How a run went, in words beside its mark. */
export const RunState = ({ run }: { run: Run }) => (
  <span
    className={`flex shrink-0 items-center gap-2 text-sm ${run.status === "failed" ? "text-fg" : "text-muted"}`}
  >
    <RunMark status={run.status} />
    {runStatus(run)}
  </span>
);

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

export const WhyFailed = ({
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

interface DayHeadProps {
  /** Such as `7 runs`. */
  count: string;
  columns: number;
  label: string;
}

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
