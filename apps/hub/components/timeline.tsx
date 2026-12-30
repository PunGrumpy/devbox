import {
  memo,
  useEffect,
  useId,
  useMemo,
  useRef,
  useSyncExternalStore,
} from "react";

import { RowTime } from "@/components/activity";
import { Coming } from "@/components/bones";
import { EmptyCard, PILL } from "@/components/frame";
import { ChevronIcon, Outline } from "@/components/icons";
import {
  Line,
  LINE_LEAD,
  LINE_NOTE,
  LineGroup,
  LineName,
  Lines,
} from "@/components/lines";
import {
  ListBar,
  NoneShown,
  Retry,
  TEXT_LINK,
  ToolSearch,
} from "@/components/list";
import { RunMark } from "@/components/mark";
import { PageLink } from "@/components/page-link";
import { Clipped } from "@/components/popover";
import { RunLog } from "@/components/run-log";
import {
  clockOf,
  hasLog,
  noRunsFrom,
  openTails,
  runKey,
  runLength,
  silentIn,
  silentSentences,
} from "@/lib/activity";
import type { FleetRun } from "@/lib/activity";
import { useFilled } from "@/lib/filled";
import { useKeptWords } from "@/lib/kept";
import { ago, machineNamed } from "@/lib/machines";
import { catchFocus } from "@/lib/page-focus";
import {
  askerName,
  changeCount,
  changeRoute,
  OUTCOME_LABEL,
} from "@/lib/record";
import type { Change, Known } from "@/lib/record";
import { getServerRecord, recordStore } from "@/lib/record-store";
import type { RecordState } from "@/lib/record-store";
import { hrefOf } from "@/lib/route";
import { saysTheSame } from "@/lib/same";
import {
  ACTIVITY_SHOWS,
  ACTIVITY_TABS,
  detailOf,
  endedOf,
  happeningDays,
  happeningsFound,
  hasFailed,
  machineOf,
  timeline,
  titleOf,
} from "@/lib/timeline";
import type { ActivityShow, Happening } from "@/lib/timeline";

const Ended = ({ each, now }: { each: Happening; now: number }) => {
  const { change, ran } = each;
  const length = ran === null ? null : runLength(ran.run, now);

  return (
    <span
      className={`flex shrink-0 items-center gap-2 ${hasFailed(each) ? "text-fg" : "text-muted"}`}
    >
      <RunMark status={ran === null ? change.outcome : ran.run.status} />
      {endedOf(each)}
      {length === null ? null : (
        <span className="text-muted text-xs tabular-nums">{length}</span>
      )}
    </span>
  );
};

interface WhereProps {
  hasRun: boolean;
  machines: Known["machines"];
  name: string | null;
}

const Where = ({ hasRun, machines, name }: WhereProps) => {
  if (name === null) {
    return "the hub";
  }

  const machine = machineNamed(machines, name);

  return machine === null ? (
    name
  ) : (
    <PageLink
      className="hover:text-fg relative z-1 transition-[color] duration-(--speed-quick) ease-out pointer-coarse:after:absolute pointer-coarse:after:inset-x-0 pointer-coarse:after:-inset-y-3"
      href={hrefOf({
        kind: "machine",
        name: machine.name,
        tab: hasRun ? "activity" : "overview",
      })}
    >
      {name}
    </PageLink>
  );
};

interface RunNameProps {
  log: string;
  name: string;
  open: boolean;
  ran: FleetRun;
}

const RunName = ({ log, name, open, ran: { machine, run } }: RunNameProps) => (
  <button
    aria-controls={open ? log : undefined}
    aria-expanded={open}
    className={`group flex items-center gap-2 ${LINE_LEAD}`}
    onClick={() => {
      openTails.setOpen(runKey(machine, run), !open);
    }}
    type="button"
  >
    <Clipped under=".line">{name}</Clipped>
    <ChevronIcon className="text-muted group-hover:text-fg size-3 shrink-0 rotate-90 transition-[rotate] duration-(--speed-turn) group-aria-expanded:rotate-180 motion-reduce:transition-none" />
  </button>
);

const MARK = "text-muted size-4";

const AskerMark = ({ change }: { change: Change | null }) =>
  change === null ? (
    <Outline className={MARK} name="machines" />
  ) : (
    <Outline
      className={MARK}
      name={change.by.kind === "agent" ? "agents" : "user"}
    />
  );

const aboutOf = (each: Happening) => {
  const run = each.ran?.run;

  if (run?.status !== "failed") {
    return detailOf(each);
  }

  const last = run.tail.at(-1);

  return last === undefined ? null : <span className="font-mono">{last}</span>;
};

const placeOf = ({ change, ran }: Happening, known: Known) =>
  change === null
    ? ({ kind: "machine", name: ran.machine, tab: "activity" } as const)
    : changeRoute(change, known);

interface RowProps extends Known {
  each: Happening;
  now: number;
  open: boolean;
}

const RowView = ({ each, machines, now, open, projects }: RowProps) => {
  const log = useId();
  const { change, ran } = each;
  const to = placeOf(each, { machines, projects });
  const withLog = ran !== null && hasLog(ran.run) ? ran : null;

  return (
    <Line
      about={aboutOf(each)}
      end={<RowTime at={each.at} now={now} />}
      id={each.key}
      mark={<AskerMark change={change} />}
      name={
        withLog === null ? (
          <LineName href={to === null ? null : hrefOf(to)}>
            {titleOf(each)}
          </LineName>
        ) : (
          <RunName log={log} name={titleOf(each)} open={open} ran={withLog} />
        )
      }
      words={
        <>
          <Ended each={each} now={now} />
          <Clipped className="text-muted" under=".line">
            {change === null ? "On " : `${askerName(change)} on `}
            <Where
              hasRun={ran !== null}
              machines={machines}
              name={machineOf(each)}
            />
          </Clipped>
        </>
      }
    >
      {withLog !== null && open ? (
        <div className={LINE_NOTE} id={log}>
          <RunLog
            machine={withLog.machine}
            run={withLog.run.id}
            tail={withLog.run.tail}
          />
        </div>
      ) : null}
    </Line>
  );
};

const Row = memo(
  RowView,
  saysTheSame(({ each: { at, ran }, now }) => [
    clockOf(at, now),
    ago(at, now),
    ran === null ? null : runLength(ran.run, now),
  ])
);

const NOTE = "text-muted max-w-(--measure) text-sm";

interface OlderProps extends Pick<RecordState, "next" | "older"> {
  narrowed: boolean;
  onOlder: () => void;
  readSoFar: number;
  shown: number;
}

const OlderRows = ({
  narrowed,
  next,
  older,
  onOlder,
  readSoFar,
  shown,
}: OlderProps) => {
  const note = useRef<HTMLParagraphElement>(null);
  const pressed = useRef(false);

  useEffect(() => {
    if (next === null && pressed.current) {
      pressed.current = false;
      catchFocus(note.current);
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
          {narrowed ? (
            <p className="text-muted text-sm tabular-nums">
              {`This looks through the ${changeCount(readSoFar)} read so far.`}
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
        Kept for 90 days, 10,000 changes at most. What a machine does by itself
        is not here.
      </p>
      <output className="sr-only">{`${changeCount(shown)} shown`}</output>
    </>
  );
};

const Silent = ({ machines }: Pick<Known, "machines">) => {
  const silent = silentIn(machines);

  return silent.length === 0 ? null : (
    <details className="text-muted max-w-(--measure) text-sm leading-normal">
      <summary className="hover:text-fg relative w-fit cursor-pointer transition-[color] duration-(--speed-quick) ease-out after:absolute after:-inset-x-1 after:-inset-y-2 pointer-coarse:after:-inset-y-3">
        {noRunsFrom(silent)}
      </summary>
      <div className="mt-2 flex flex-col gap-2">
        {silentSentences(silent).map((sentence) => (
          <p key={sentence}>{sentence}</p>
        ))}
      </div>
    </details>
  );
};

const TABS = ACTIVITY_SHOWS.map((show) => ({
  href: hrefOf({ kind: "activity", show }),
  key: show,
  label: ACTIVITY_TABS[show],
}));

const NONE = {
  all: "Nothing yet. Each change someone asks this hub for shows here, with who asked and how it ended.",
  failed: "Nothing failed.",
  setup: "No setup runs.",
} satisfies Record<ActivityShow, string>;

interface ActivityListProps extends Known {
  now: number;
  onOlder: () => void;
  onRetry: () => void;
  record: RecordState;
  show: ActivityShow;
}

/**
 * What the hub was asked for and what came of it, by day. The hub gives a page of changes at a time,
 * so a tab and the search look only through the ones read. Without them, from a hub too old to keep
 * them or one that fails, the runs its machines report still show.
 */
export const ActivityList = ({
  machines,
  now,
  onOlder,
  onRetry,
  projects,
  record: { next, older, rows, why },
  show,
}: ActivityListProps) => {
  const open = useSyncExternalStore(
    openTails.subscribe,
    openTails.getOpen,
    openTails.getOpen
  );

  const [query, setQuery] = useKeptWords("search", "");

  const all = useMemo(
    () =>
      timeline({
        changes: rows ?? [],
        hasOlder: next !== null,
        machines,
        show,
      }),
    [machines, next, rows, show]
  );

  const found = useMemo(
    () => happeningsFound(all, show, query),
    [all, query, show]
  );

  const isOpen = ({ ran }: Happening) =>
    ran !== null && open.has(runKey(ran.machine, ran.run));

  const fill = useFilled(found, { isTall: isOpen });

  const draw = (each: Happening) => (
    <Row
      each={each}
      key={each.key}
      machines={machines}
      now={now}
      open={isOpen(each)}
      projects={projects}
    />
  );

  if (rows === null && why === null) {
    return <Coming what="its record" />;
  }

  const trouble =
    why === null ? null : (
      <Retry onRetry={onRetry}>
        {rows === null ? why : `${why} This is what it said last.`}
      </Retry>
    );

  if (all.length === 0) {
    return trouble ?? <EmptyCard>{NONE.all}</EmptyCard>;
  }

  return (
    <>
      <ListBar tabs={{ current: show, label: "What to show", tabs: TABS }}>
        <ToolSearch label="Search activity" onChange={setQuery} value={query} />
      </ListBar>
      {trouble}
      {found.length === 0 ? (
        <NoneShown
          onClear={() => {
            setQuery("");
          }}
          query={query}
          searched="change, person, machine or outcome"
        >
          {NONE[show]}
          <a
            className={TEXT_LINK}
            href={hrefOf({ kind: "activity", show: "all" })}
          >
            Show all activity
          </a>
        </NoneShown>
      ) : (
        <Lines className="lines-clocked" show={fill.show}>
          {happeningDays(found, now).map((day) => (
            <LineGroup
              fill={fill}
              key={day.key}
              of={day.rows}
              title={day.label}
            >
              {draw}
            </LineGroup>
          ))}
        </Lines>
      )}
      {found.some(
        ({ change, ran }) => ran === null && change.outcome === "unknown"
      ) ? (
        <p className={NOTE}>
          {`${OUTCOME_LABEL.unknown} means that no clear answer came to the hub, so the machine may have done it.`}
        </p>
      ) : null}
      {show === "setup" ? <Silent machines={machines} /> : null}
      {rows === null ? null : (
        <OlderRows
          narrowed={show !== "all" || query.trim() !== ""}
          next={next}
          older={older}
          onOlder={onOlder}
          readSoFar={rows.length}
          shown={found.length}
        />
      )}
    </>
  );
};

const onOlder = () => {
  void recordStore.more();
};

const onRetry = () => {
  void recordStore.refresh();
};

/** The Activity page, with the changes this hub keeps. */
export const HubActivity = (
  known: Pick<ActivityListProps, "machines" | "now" | "projects" | "show">
) => {
  const record = useSyncExternalStore(
    recordStore.subscribe,
    recordStore.getState,
    getServerRecord
  );

  return (
    <ActivityList
      {...known}
      onOlder={onOlder}
      onRetry={onRetry}
      record={record}
    />
  );
};
