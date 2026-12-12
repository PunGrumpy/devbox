"use client";

import { useId, useState, useSyncExternalStore } from "react";

import { NeedsAttention } from "@/components/attention";
import { LineChart, Legend, StepChart } from "@/components/chart";
import type { Band } from "@/components/chart";
import { CommandTabs } from "@/components/command";
import { EmptyCard, Panel, PANEL, PILL } from "@/components/frame";
import { AgentsPanel, TopByCpu, UpdatesPanel } from "@/components/home";
import { PlusIcon, RefreshIcon } from "@/components/icons";
import type { SolidName } from "@/components/icons";
import {
  SortMenu,
  TabRow,
  TEXT_LINK,
  Toolbar,
  ToolSearch,
} from "@/components/list";
import { Outages } from "@/components/outages";
import { MetricPeek } from "@/components/popover";
import { StatCells } from "@/components/stats";
import { MachineTable } from "@/components/table";
import type { Item } from "@/lib/attention";
import { niceMax } from "@/lib/chart";
import type { Series } from "@/lib/chart";
import { ADD_MACHINE, openDialog } from "@/lib/dialog";
import { greeting, homeSentence } from "@/lib/home";
import type { latencyBands } from "@/lib/latency";
import type { Machine, Outage } from "@/lib/machines";
import { NO_HISTORY, sampled } from "@/lib/machines";
import type { Readout } from "@/lib/readout";
import { hrefOf } from "@/lib/route";
import type { MachineFilter } from "@/lib/route";
import { spinLeft } from "@/lib/spin";
import { subscribe } from "@/lib/store";
import { filterCounts, nextSort, rowsIn, SORTS } from "@/lib/table";
import type { Row, Sort } from "@/lib/table";
import type { Stat } from "@/lib/uptime";

const useRefresh = (onRefresh: () => Promise<void>) => {
  const [pending, setPending] = useState(false);

  const start = () => {
    if (pending) {
      return;
    }

    const started = performance.now();

    setPending(true);
    void onRefresh().finally(() => {
      setTimeout(
        () => {
          setPending(false);
        },
        spinLeft(performance.now() - started)
      );
    });
  };

  return { pending, start };
};

const Turning = ({ pending }: { pending: boolean }) => (
  <RefreshIcon
    className={pending ? "animate-spin motion-reduce:animate-none" : ""}
  />
);

interface RefreshProps {
  onRefresh: () => Promise<void>;
}

/** Asks the hub again, in words, where the page says the hub stopped answering. */
export const Refresh = ({
  label,
  onRefresh,
}: RefreshProps & { label: string }) => {
  const { pending, start } = useRefresh(onRefresh);

  return (
    <button
      aria-busy={pending}
      className={`${PILL} press cursor-pointer`}
      onClick={start}
      type="button"
    >
      <Turning pending={pending} />
      {label}
    </button>
  );
};

/**
 * Asks the hub again from the top bar, on every page, as a round icon that turns for a whole turn
 * while the hub is asked. Hovering it says when the hub last answered, and so does its description.
 * On a phone the menu asks instead.
 */
export const TopRefresh = ({
  onRefresh,
  status,
}: RefreshProps & {
  /** When the hub last answered, as the sidebar says it. */
  status: string;
}) => {
  const { pending, start } = useRefresh(onRefresh);
  const described = useId();

  return (
    <MetricPeek
      className="max-side:hidden flex shrink-0"
      focusable={false}
      readout={{ head: status, lines: [] }}
    >
      <button
        aria-busy={pending}
        aria-describedby={described}
        aria-label="Refresh"
        className="press text-soft hover:bg-wash hover:text-ink grid size-7.5 cursor-pointer place-items-center rounded-full transition-[color,background-color] duration-(--speed-quick) ease-out [&_svg]:size-3.5"
        onClick={start}
        type="button"
      >
        <Turning pending={pending} />
      </button>
      <span hidden id={described}>
        {status}
      </span>
    </MetricPeek>
  );
};

export const Note = ({ children }: { children: string }) => (
  <p className="border-rule rounded-panel text-nav text-soft border p-4">
    {children}
  </p>
);

const bandsOf = (bands: ReturnType<typeof latencyBands>) =>
  [
    { className: "stroke-soft", name: "p50", values: bands.p50 },
    { className: "stroke-code-property", name: "p95", values: bands.p95 },
    { className: "stroke-accent", name: "p99", values: bands.p99 },
  ] satisfies Band[];

const highest = (values: Series) =>
  Math.max(0, ...values.filter((value) => value !== null));

/** What a chart's panel shows in place of the chart. */
export const ChartNote = ({ children }: { children: string }) => (
  <p className="text-nav text-muted grid h-42 place-items-center px-4 text-center">
    {children}
  </p>
);

export const LatencyPanel = ({
  bands,
  icon,
  label,
  note,
  p50 = null,
  readouts,
}: {
  bands: ReturnType<typeof latencyBands>;
  /** The glyph before the panel's title, where the page draws one. */
  icon?: SolidName;
  /** What the panel says when it has no line, from `latencyNote`. */
  note: string;
  /** What a screen reader calls the chart, naming whose latency it is. */
  label: string;
  /**
   * The middle latency over the whole day, in milliseconds, said at the right of the head while
   * the chart shows. The legend then follows the title. A page with its own p50 tile leaves it out.
   */
  p50?: number | null;
  readouts: readonly Readout[];
}) => {
  const lines = bandsOf(bands);
  const max = niceMax(highest(bands.p99));
  const middle = max === 0 ? null : p50;

  return (
    <Panel
      icon={icon}
      meta={
        <>
          {max === 0 ? null : (
            <Legend bands={lines.toReversed()} trailing={middle === null} />
          )}
          {middle === null ? null : (
            <span className="text-ink ml-auto tabular-nums">{`${middle} ms p50`}</span>
          )}
        </>
      }
      title="Latency to the hub"
    >
      {max === 0 ? (
        <ChartNote>{note}</ChartNote>
      ) : (
        <LineChart bands={lines} label={label} max={max} readouts={readouts} />
      )}
    </Panel>
  );
};

export const Uptime = ({ uptime }: { uptime: number | null }) =>
  uptime === null ? null : (
    <span className="text-ink ml-auto tabular-nums">{`${uptime}% uptime`}</span>
  );

interface OverviewProps {
  bands: ReturnType<typeof latencyBands>;
  /** What each half hour's popover says on the latency chart, then on the Machines online one. */
  charts: {
    latency: readonly Readout[];
    /** What the latency chart says when it has no line. */
    latencyNote: string;
    online: readonly Readout[];
  };
  items: readonly Item[];
  machines: readonly Machine[];
  now: number;
  online: Series;
  /** The outages the hub keeps, or undefined from a hub too old to keep any. */
  outages?: readonly Outage[];
  p50: number | null;
  /** The fleet's headline numbers, from `fleetStats`. */
  stats: readonly Stat[];
  tailscale: boolean;
  uptime: number | null;
}

const STAT_ICONS = {
  cpu: "cpu",
  latency: "gauge",
  machines: "machines",
  uptime: "live",
} satisfies Record<string, SolidName>;

const NoMachines = () => (
  <Panel icon="machines" title="Machines">
    <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
      <p className="text-nav text-soft min-w-0 flex-[1_1_16rem]">
        No machines yet. Run one command on a machine and it shows up here.
      </p>
      <button
        className={`${PILL} press cursor-pointer`}
        onClick={() => {
          openDialog(ADD_MACHINE);
        }}
        type="button"
      >
        <PlusIcon />
        Add a machine
      </button>
    </div>
  </Panel>
);

/**
 * Home, as ServerOS's: a greeting and one sentence on how the fleet is, then framed panels in a
 * 12 px grid. The headline numbers, then what needs a look beside the busiest machines, then the
 * agents at work beside the updates waiting, then how the fleet did over the last day and its
 * outages over the last 30. Every machine is on the Machines page, not here.
 */
export const Overview = ({
  bands,
  charts,
  items,
  machines,
  now,
  online,
  outages,
  p50,
  stats,
  tailscale,
  uptime,
}: OverviewProps) => {
  const total = machines.length;
  const note = sampled(online) ? null : NO_HISTORY;

  return (
    <>
      <div className="mb-2 flex flex-col gap-1">
        <p className="text-heading">{greeting(new Date(now).getHours())}</p>
        <p className="text-body text-soft">{homeSentence(machines, items)}</p>
      </div>
      {tailscale ? null : (
        <Note>
          Tailscale did not answer on the hub machine, so the hub knows only
          that machine and its links.
        </Note>
      )}
      {total === 0 ? (
        <NoMachines />
      ) : (
        <div className="@container flex flex-col gap-3">
          <Panel flush icon="home" meta="live" title="Overview">
            <StatCells icons={STAT_ICONS} stats={stats} />
          </Panel>
          <div className="grid gap-3 @3xl:grid-cols-[minmax(0,71fr)_minmax(0,43fr)]">
            <NeedsAttention items={items} machines={machines} now={now} />
            <TopByCpu machines={machines} />
          </div>
          <div className="grid gap-3 @3xl:grid-cols-2">
            <AgentsPanel machines={machines} />
            <UpdatesPanel machines={machines} />
          </div>
          <div className="grid gap-3 @3xl:grid-cols-2">
            <Panel
              icon="online"
              meta={<Uptime uptime={uptime} />}
              title="Machines online"
            >
              {note === null ? (
                <StepChart
                  label="Machines online over the last 24 hours"
                  max={total}
                  readouts={charts.online}
                  values={online}
                />
              ) : (
                <ChartNote>{note}</ChartNote>
              )}
            </Panel>
            <LatencyPanel
              bands={bands}
              icon="gauge"
              label="Latency to the hub across the fleet, p50, p95 and p99, over the last 24 hours"
              note={charts.latencyNote}
              p50={p50}
              readouts={charts.latency}
            />
          </div>
          <Outages now={now} outages={outages} />
        </div>
      )}
    </>
  );
};

const ALL_MACHINES = hrefOf({ kind: "machines", state: null });

const FILTER_TABS = [
  { icon: "machines", key: "all", label: "All" },
  { icon: "online", key: "online", label: "Online" },
  { icon: "offline", key: "offline", label: "Offline" },
  { icon: "warning", key: "look", label: "Needs a look" },
] as const satisfies readonly {
  icon: SolidName;
  key: MachineFilter | "all";
  label: string;
}[];

const FILTER_TITLE = {
  look: "Machines that need a look",
  offline: "Offline machines",
  online: "Online machines",
} satisfies Record<MachineFilter, string>;

const NONE_IN = {
  look: "No machine needs a look right now.",
  offline: "No machine is offline right now.",
  online: "No machine is online right now.",
} satisfies Record<MachineFilter, string>;

const NoneShown = ({
  onClear,
  query,
  state,
}: {
  onClear: () => void;
  query: string;
  state: MachineFilter | null;
}) => {
  if (query.trim() !== "") {
    return (
      <EmptyCard>
        {`No machine’s name holds “${query.trim()}”.`}
        <button className={TEXT_LINK} onClick={onClear} type="button">
          Clear the search
        </button>
      </EmptyCard>
    );
  }

  return (
    <EmptyCard>
      {state === null ? "No machines yet." : NONE_IN[state]}
      {state === null ? null : (
        <a className={TEXT_LINK} href={ALL_MACHINES}>
          See all machines
        </a>
      )}
    </EmptyCard>
  );
};

interface MachineListProps {
  /** Each machine's most urgent item, which marks its row and puts it under Needs a look. */
  marks: ReadonlyMap<string, Item>;
  now: number;
  onSort: (sort: Sort) => void;
  /** Every machine, whatever `state` the page lists. */
  rows: readonly Row[];
  sort: Sort;
  state: MachineFilter | null;
}

/**
 * Every machine as ServerOS lists them: tabs that filter by state, and to those that need a look,
 * each with its count and at its own address, then a search by name and the sort, then the table
 * flush to the page.
 */
export const MachineList = ({
  marks,
  now,
  onSort,
  rows,
  sort,
  state,
}: MachineListProps) => {
  const [query, setQuery] = useState("");
  const heading = useId();
  const counts = filterCounts(rows, marks);
  const shown = rowsIn(rows, { filter: state, marks, query });

  return (
    <>
      {rows.length === 0 ? null : (
        <TabRow
          current={state ?? "all"}
          label="State"
          tabs={FILTER_TABS.map(({ icon, key, label }) => ({
            count: counts[key],
            href: hrefOf({
              kind: "machines",
              state: key === "all" ? null : key,
            }),
            icon,
            key,
            label,
          }))}
        />
      )}
      <section aria-labelledby={heading} className="flex flex-col gap-4">
        <h2 className="sr-only" id={heading}>
          {state === null ? "All machines" : FILTER_TITLE[state]}
        </h2>
        {rows.length === 0 ? null : (
          <Toolbar>
            <ToolSearch
              label="Search machines"
              onChange={setQuery}
              value={query}
            />
            <SortMenu
              direction={sort.direction}
              label="Sort machines by"
              onSort={onSort}
              sorts={SORTS}
              value={sort.key}
            />
          </Toolbar>
        )}
        {shown.length === 0 ? (
          <NoneShown
            onClear={() => {
              setQuery("");
            }}
            query={query}
            state={state}
          />
        ) : (
          <MachineTable
            marks={marks}
            now={now}
            onSort={(key) => {
              onSort(nextSort(sort, key));
            }}
            rows={shown}
            sort={sort}
          />
        )}
      </section>
    </>
  );
};

/**
 * What an address that names no machine the hub knows shows, with the way back to the list. The
 * top bar names no page here, so the page's title is its own.
 */
export const NoSuchMachine = ({ name }: { name: string }) => (
  <section aria-labelledby="no-such-machine" className="flex flex-col gap-3">
    <h1 className="text-heading" id="no-such-machine">
      No such machine
    </h1>
    <div className={`${PANEL} flex flex-col items-start gap-3 p-4`}>
      <p className="text-nav text-soft max-w-(--measure)">
        {`The hub knows no machine named ${name}.`}
      </p>
      <a className={PILL} href={ALL_MACHINES}>
        See all machines
      </a>
    </div>
  </section>
);

const FALLBACK_ORIGIN = "http://127.0.0.1:3780";
const getOrigin = () => window.location.origin;
const getServerOrigin = () => FALLBACK_ORIGIN;

export const Api = () => {
  const origin = useSyncExternalStore(subscribe, getOrigin, getServerOrigin);

  return (
    <div className="flex max-w-(--measure) flex-col gap-3">
      <Panel icon="api" meta="JSON" title="The machine list">
        <p className="text-nav text-soft">
          The same list is available as JSON. An agent reads it before it picks
          a machine, then reaches a linked one by its environment id.
        </p>
        <CommandTabs
          items={[
            { label: "devbox", text: "devbox machines --json" },
            {
              label: "curl",
              text: `curl -s -H "authorization: Bearer $(devbox hub token)" ${origin}/api/machines`,
            },
          ]}
        />
      </Panel>
      <Panel icon="agents" meta="in the browser" title="WebMCP">
        <p className="text-nav text-soft">
          An agent built into the browser can read this page through WebMCP: the
          machines, their agents and runs, and the view, filter and tab you have
          open. It can change those and open another page. It can&apos;t update,
          pair, install or change a setting. Those stay with you.
        </p>
      </Panel>
    </div>
  );
};
