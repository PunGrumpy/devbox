import {
  memo,
  useEffect,
  useId,
  useMemo,
  useRef,
  useSyncExternalStore,
} from "react";

import { DayHead, RowTime, WhyFailed } from "@/components/activity";
import { SystemMark } from "@/components/brand";
import { EmptyCard, PILL, Unknown } from "@/components/frame";
import { ChevronIcon, Outline } from "@/components/icons";
import {
  FlushHead,
  FlushTable,
  LONG_WIDTH,
  NAME_WIDTH,
  NoneShown,
  Retry,
  RowName,
  TabRow,
  TEXT_LINK,
  Toolbar,
  ToolSearch,
  ListRows,
  WidestRows,
} from "@/components/list";
import { RunMark } from "@/components/mark";
import { PageLink } from "@/components/page-link";
import { Clipped } from "@/components/popover";
import { RunLog } from "@/components/run-log";
import { ActivitySkeleton } from "@/components/skeleton";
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
  ACTIVITY_HEADS,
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
  happeningWords,
} from "@/lib/timeline";
import type { ActivityShow, Happening } from "@/lib/timeline";

const Who = ({ change }: { change: Change }) => (
  <span className="flex items-center gap-2">
    <Outline
      className="text-muted size-4 shrink-0"
      name={change.by.kind === "agent" ? "agents" : "user"}
    />
    <Clipped className="max-w-[max(7rem,min(14rem,11cqw))]">
      {askerName(change)}
    </Clipped>
  </span>
);

const Ended = ({ each, now }: { each: Happening; now: number }) => {
  const { change, ran } = each;
  const length = ran === null ? null : runLength(ran.run, now);

  return (
    <span
      className={`flex items-center gap-2 ${hasFailed(each) ? "text-fg" : "text-muted"}`}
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
    return <span className="text-muted">The hub</span>;
  }

  const machine = machineNamed(machines, name);

  const shown = (
    <Clipped className="max-w-[max(7rem,min(12rem,11cqw))]">{name}</Clipped>
  );

  return machine === null ? (
    <span className="text-muted">{shown}</span>
  ) : (
    <span className="flex items-center gap-2">
      <SystemMark machine={machine} />
      <PageLink
        className="text-fg hover:text-muted relative z-1 transition-[color] duration-(--speed-quick) ease-out pointer-coarse:after:absolute pointer-coarse:after:inset-x-0 pointer-coarse:after:-inset-y-3"
        href={hrefOf({
          kind: "machine",
          name: machine.name,
          tab: hasRun ? "activity" : "overview",
        })}
      >
        {shown}
      </PageLink>
    </span>
  );
};

const OPENS =
  "group text-fg flex cursor-pointer items-center gap-2 text-left outline-none after:absolute after:inset-0 focus-visible:after:outline-2 focus-visible:after:-outline-offset-2 focus-visible:after:outline-(--focus)";

interface RunNameProps {
  about: string | null;
  log: string;
  name: string;
  open: boolean;
  ran: FleetRun;
}

const RunName = ({
  about,
  log,
  name,
  open,
  ran: { machine, run },
}: RunNameProps) => (
  <span className="flex min-w-0 flex-col">
    <button
      aria-controls={open ? log : undefined}
      aria-expanded={open}
      className={OPENS}
      onClick={() => {
        openTails.setOpen(runKey(machine, run), !open);
      }}
      type="button"
    >
      <Clipped className={LONG_WIDTH} under="tr">
        {name}
      </Clipped>
      <ChevronIcon className="text-muted group-hover:text-fg size-3 shrink-0 rotate-90 transition-[rotate] duration-(--speed-turn) group-aria-expanded:rotate-180 motion-reduce:transition-none" />
    </button>
    {run.status === "failed" && run.tail.length > 0 ? (
      <WhyFailed className={LONG_WIDTH} run={run} />
    ) : null}
    {run.status === "failed" || about === null ? null : (
      <Clipped className={`text-muted text-xs ${NAME_WIDTH}`} under="tr">
        {about}
      </Clipped>
    )}
  </span>
);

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
  const about = detailOf(each);
  const hasAbout = about !== null || ran?.run.status === "failed";
  const withLog = ran !== null && hasLog(ran.run) ? ran : null;

  return (
    <>
      <tr
        className={`relative ${to === null && withLog === null ? "" : "hover:bg-fg/6 transition-[background-color] duration-(--speed-quick)"}`}
      >
        <td data-narrow="fact">
          <RowTime at={each.at} now={now} />
        </td>
        <td data-narrow="name">
          {withLog === null ? (
            <RowName
              about={about ?? undefined}
              href={to === null ? null : hrefOf(to)}
              isLong
              name={titleOf(each)}
            />
          ) : (
            <RunName
              about={about}
              log={log}
              name={titleOf(each)}
              open={open}
              ran={withLog}
            />
          )}
        </td>
        <td>{change === null ? <Unknown /> : <Who change={change} />}</td>
        <td data-narrow={hasAbout ? undefined : "about"}>
          <Where
            hasRun={ran !== null}
            machines={machines}
            name={machineOf(each)}
          />
        </td>
        <td className="@min-[40rem]:w-full" data-narrow="state">
          <Ended each={each} now={now} />
        </td>
      </tr>
      {withLog !== null && open ? (
        <tr>
          <td className="py-3" colSpan={ACTIVITY_HEADS.length} id={log}>
            <div className="sticky left-(--page-x) w-[calc(100cqw-2*var(--page-x))]">
              <RunLog
                machine={withLog.machine}
                run={withLog.run.id}
                tail={withLog.run.tail}
              />
            </div>
          </td>
        </tr>
      ) : null}
    </>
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

  const fill = useFilled(found, { isTall: isOpen, words: happeningWords });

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
    return (
      <div aria-busy="true" className="contents" inert>
        <ActivitySkeleton show={show} />
      </div>
    );
  }

  const days = happeningDays(found, now);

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
      <TabRow current={show} label="What to show" tabs={TABS} />
      <Toolbar>
        <ToolSearch label="Search activity" onChange={setQuery} value={query} />
      </Toolbar>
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
        <FlushTable label="Activity">
          <FlushHead heads={ACTIVITY_HEADS} />
          {days.map((day) => (
            <ListRows
              className="[--row:2.8125rem]"
              fill={fill}
              head={
                <DayHead
                  columns={ACTIVITY_HEADS.length}
                  count={changeCount(day.rows.length)}
                  label={day.label}
                />
              }
              key={day.key}
              of={day.rows}
            >
              {draw}
            </ListRows>
          ))}
          <WidestRows of={fill.widest}>{draw}</WidestRows>
        </FlushTable>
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
