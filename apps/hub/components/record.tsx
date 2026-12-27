import { useEffect, useRef, useState, useSyncExternalStore } from "react";

import { DayHead, RowTime } from "@/components/activity";
import { SystemMark } from "@/components/brand";
import { EmptyCard, PILL } from "@/components/frame";
import { Outline } from "@/components/icons";
import {
  FlushHead,
  FlushTable,
  NoneShown,
  Retry,
  RowName,
  Toolbar,
  ToolSearch,
} from "@/components/list";
import { RunMark } from "@/components/mark";
import { PageLink } from "@/components/page-link";
import { Clipped } from "@/components/popover";
import { RecordSkeleton } from "@/components/skeleton";
import { machineNamed } from "@/lib/machines";
import {
  askerName,
  changeCount,
  changeDays,
  changeDetail,
  changeRoute,
  changesFound,
  changeTitle,
  OUTCOME_LABEL,
  RECORD_HEADS,
} from "@/lib/record";
import type { Change, Known, Outcome } from "@/lib/record";
import { getServerRecord, recordStore } from "@/lib/record-store";
import type { RecordState } from "@/lib/record-store";
import { hrefOf } from "@/lib/route";

const Who = ({ change }: { change: Change }) => (
  <span className="flex items-center gap-2">
    <Outline
      className="text-muted size-4 shrink-0"
      name={change.by.kind === "agent" ? "agents" : "user"}
    />
    <Clipped className="max-w-[max(7rem,min(14rem,16cqw))]">
      {askerName(change)}
    </Clipped>
  </span>
);

const LOUD: ReadonlySet<Outcome> = new Set(["failed", "refused"]);

const Ended = ({ change: { outcome } }: { change: Change }) => (
  <span
    className={`flex items-center gap-2 ${LOUD.has(outcome) ? "text-fg" : "text-muted"}`}
  >
    <RunMark status={outcome} />
    {OUTCOME_LABEL[outcome]}
  </span>
);

const OnMachine = ({
  machines,
  name,
}: {
  machines: Known["machines"];
  name: string;
}) => {
  const machine = machineNamed(machines, name);

  const shown = (
    <Clipped className="max-w-[max(7rem,min(12rem,14cqw))]">{name}</Clipped>
  );

  return machine === null ? (
    <span className="text-muted">{shown}</span>
  ) : (
    <span className="flex items-center gap-2">
      <SystemMark machine={machine} />
      <PageLink
        className="text-fg hover:text-muted relative z-1 transition-[color] duration-(--speed-quick) ease-out"
        href={hrefOf({
          kind: "machine",
          name: machine.name,
          tab: "overview",
        })}
      >
        {shown}
      </PageLink>
    </span>
  );
};

interface RowProps extends Known {
  change: Change;
  now: number;
}

const Row = ({ change, machines, now, projects }: RowProps) => {
  const to = changeRoute(change, { machines, projects });

  return (
    <tr
      className={`relative [&>td]:h-11.25 ${to === null ? "" : "hover:bg-fg/6 transition-[background-color] duration-(--speed-quick)"}`}
    >
      <td>
        <RowTime at={change.at} now={now} />
      </td>
      <td>
        <Who change={change} />
      </td>
      <td>
        <RowName
          about={changeDetail(change) ?? undefined}
          href={to === null ? null : hrefOf(to)}
          isLong
          name={changeTitle(change)}
        />
      </td>
      <td>
        {change.machine === null ? (
          <span className="text-muted">The hub</span>
        ) : (
          <OnMachine machines={machines} name={change.machine} />
        )}
      </td>
      <td className="w-full">
        <Ended change={change} />
      </td>
    </tr>
  );
};

const NOTE = "text-muted max-w-(--measure) text-sm";

interface OlderProps extends Pick<RecordState, "next" | "older"> {
  count: number;
  onOlder: () => void;
  searching: boolean;
}

const OlderRows = ({ count, next, older, onOlder, searching }: OlderProps) => {
  const note = useRef<HTMLParagraphElement>(null);
  const pressed = useRef(false);

  useEffect(() => {
    if (next === null && pressed.current) {
      pressed.current = false;
      note.current?.focus({ preventScroll: true });
    }
  }, [next]);

  return (
    <>
      {next === null ? null : (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <button
            aria-busy={older.kind === "asking"}
            className={`${PILL} cursor-pointer aria-busy:cursor-progress aria-busy:opacity-60`}
            onClick={() => {
              pressed.current = true;
              onOlder();
            }}
            type="button"
          >
            Show older
          </button>
          {searching ? (
            <p className="text-muted text-sm tabular-nums">
              {`The search looks through the ${count} newest.`}
            </p>
          ) : null}
          {older.kind === "failed" ? (
            <p className="text-sm" role="alert">
              {older.why}
            </p>
          ) : null}
        </div>
      )}
      <p className={`${NOTE} outline-none`} ref={note} tabIndex={-1}>
        The hub keeps the last 90 days, and at most 10,000 changes. What a
        machine does by itself, such as a deploy after a push, is not in it.
      </p>
      <output className="sr-only">{`${changeCount(count)} shown`}</output>
    </>
  );
};

interface RecordListProps extends Known {
  now: number;
  /** Asks for the rows before the ones that show. */
  onOlder: () => void;
  /** Asks for the newest rows again. */
  onRetry: () => void;
  record: RecordState;
}

/**
 * Who asked this hub for what, newest first and cut into days, from the hub's `/api/record`. A row
 * leads to what the change was for while that is still there. The hub gives a page of rows at a
 * time, so the search looks through the ones that show, and says so while there are older ones.
 */
export const RecordList = ({
  machines,
  now,
  onOlder,
  onRetry,
  projects,
  record: { next, older, rows, why },
}: RecordListProps) => {
  const [query, setQuery] = useState("");

  if (rows === null) {
    return why === null ? (
      <div aria-busy="true" className="flex flex-col gap-4" inert>
        <RecordSkeleton />
      </div>
    ) : (
      <Retry onRetry={onRetry}>{why}</Retry>
    );
  }

  if (rows.length === 0) {
    return (
      <EmptyCard>
        No changes yet. Each one that someone asks this hub for shows here, with
        who asked and how it ended.
      </EmptyCard>
    );
  }

  const found = changesFound(rows, query);

  return (
    <>
      <Toolbar>
        <ToolSearch
          label="Search the record"
          onChange={setQuery}
          value={query}
        />
      </Toolbar>
      {why === null ? null : (
        <Retry onRetry={onRetry}>{`${why} This is what it said last.`}</Retry>
      )}
      {found.length === 0 ? (
        <NoneShown
          onClear={() => {
            setQuery("");
          }}
          query={query}
          searched="change, person, machine or outcome"
        />
      ) : (
        <FlushTable label="Record">
          <FlushHead heads={RECORD_HEADS} />
          {changeDays(found, now).map((day) => (
            <tbody key={day.key}>
              <DayHead
                columns={RECORD_HEADS.length}
                count={changeCount(day.rows.length)}
                label={day.label}
              />
              {day.rows.map((change) => (
                <Row
                  change={change}
                  key={change.id}
                  machines={machines}
                  now={now}
                  projects={projects}
                />
              ))}
            </tbody>
          ))}
        </FlushTable>
      )}
      {found.some(({ outcome }) => outcome === "unknown") ? (
        <p className={NOTE}>
          {`${OUTCOME_LABEL.unknown} means that no clear answer came to the hub, so the machine may have done it.`}
        </p>
      ) : null}
      <OlderRows
        count={rows.length}
        next={next}
        older={older}
        onOlder={onOlder}
        searching={query.trim() !== ""}
      />
    </>
  );
};

const onOlder = () => {
  void recordStore.more();
};

const onRetry = () => {
  void recordStore.refresh();
};

/** The record of the hub this page is from. */
export const HubRecord = (
  known: Pick<RecordListProps, "machines" | "now" | "projects">
) => {
  const record = useSyncExternalStore(
    recordStore.subscribe,
    recordStore.getState,
    getServerRecord
  );

  return (
    <RecordList
      {...known}
      onOlder={onOlder}
      onRetry={onRetry}
      record={record}
    />
  );
};
