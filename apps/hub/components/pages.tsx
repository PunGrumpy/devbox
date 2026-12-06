"use client";

import { useState, useSyncExternalStore } from "react";
import type { ComponentProps } from "react";

import { NeedsAttention } from "@/components/attention";
import { LineChart, Legend, StepChart } from "@/components/chart";
import type { Band } from "@/components/chart";
import { CommandTabs } from "@/components/command";
import {
  Dot,
  PageHead,
  Panel,
  PANEL,
  PILL,
  Segments,
} from "@/components/frame";
import { PlusIcon, RefreshIcon } from "@/components/icons";
import { MachinesPanel } from "@/components/machines";
import type { Item } from "@/lib/attention";
import { niceMax } from "@/lib/chart";
import type { Series } from "@/lib/chart";
import { ADD_MACHINE, openDialog } from "@/lib/dialog";
import type { latencyBands } from "@/lib/latency";
import type { Machine, MachineState } from "@/lib/machines";
import { NO_HISTORY, sampled, STATE_LABEL, STATES } from "@/lib/machines";
import type { Readout } from "@/lib/readout";
import { hrefOf } from "@/lib/route";
import { spinLeft } from "@/lib/spin";
import { subscribe } from "@/lib/store";

type MachinesPanelProps = ComponentProps<typeof MachinesPanel>;

/**
 * Spins while the hub is asked, so a click that changes nothing still shows it was heard. It stops
 * only at the end of a whole turn, so a quick answer shows one turn rather than a flicker.
 */
export const Refresh = ({
  label = "Refresh",
  onRefresh,
}: {
  label?: string;
  onRefresh: () => Promise<void>;
}) => {
  const [pending, setPending] = useState(false);

  return (
    <button
      aria-busy={pending}
      className={`${PILL} press cursor-pointer`}
      onClick={() => {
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
      }}
      type="button"
    >
      <RefreshIcon
        className={pending ? "animate-spin motion-reduce:animate-none" : ""}
      />
      {label}
    </button>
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
  label,
  note,
  readouts,
}: {
  bands: ReturnType<typeof latencyBands>;
  /** What the panel says when it has no line, from `latencyNote`. */
  note: string;
  /** What a screen reader calls the chart, naming whose latency it is. */
  label: string;
  readouts: readonly Readout[];
}) => {
  const lines = bandsOf(bands);
  const max = niceMax(highest(bands.p99));

  return (
    <Panel
      aside={max === 0 ? null : <Legend bands={lines.toReversed()} />}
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

const COUNTED = {
  offline: "offline",
  online: "without T3 Code ready",
  t3: "T3 Code ready",
} satisfies Record<MachineState, string>;

const NONE_IN = {
  offline: "No machine is offline right now.",
  online: "No machine is online without T3 Code ready right now.",
  t3: "No machine has T3 Code ready right now.",
} satisfies Record<MachineState, string>;

const STRONG = "text-ink font-normal tabular-nums";

const LINK =
  "inline-flex items-center gap-1.75 hover:text-ink transition-[color] duration-(--speed-quick)";

interface FleetStripProps {
  counts: Record<MachineState, number>;
  p50: number | null;
  total: number;
  uptime: number | null;
}

const FleetStrip = ({ counts, p50, total, uptime }: FleetStripProps) => (
  <ul
    aria-label="Fleet"
    className={`${PANEL} text-nav text-soft flex flex-wrap items-center gap-x-5 gap-y-1 px-4 py-2.5`}
  >
    <li>
      <a className={LINK} href={hrefOf({ kind: "machines", state: null })}>
        <b className={STRONG}>{total}</b> {total === 1 ? "machine" : "machines"}
      </a>
    </li>
    {STATES.map((state) => (
      <li key={state}>
        <a className={LINK} href={hrefOf({ kind: "machines", state })}>
          <Dot state={state} />
          <b className={STRONG}>{counts[state]}</b> {COUNTED[state]}
        </a>
      </li>
    ))}
    {uptime === null && p50 === null ? null : (
      <li aria-hidden="true" className="bg-rule max-side:hidden h-4 w-px" />
    )}
    {uptime === null ? null : (
      <li>
        <b className={STRONG}>{`${uptime}%`}</b> uptime, 24h
      </li>
    )}
    {p50 === null ? null : (
      <li>
        <b className={STRONG}>{`${p50} ms`}</b> p50 to the hub
      </li>
    )}
  </ul>
);

interface OverviewProps extends Omit<MachinesPanelProps, "empty"> {
  bands: ReturnType<typeof latencyBands>;
  /** What each half hour's popover says on the latency chart, then on the Machines online one. */
  charts: {
    latency: readonly Readout[];
    /** What the latency chart says when it has no line. */
    latencyNote: string;
    online: readonly Readout[];
  };
  counts: Record<MachineState, number>;
  items: readonly Item[];
  machines: readonly Machine[];
  online: Series;
  onRefresh: () => Promise<void>;
  p50: number | null;
  tailscale: boolean;
  uptime: number | null;
}

const onlineNote = (total: number, online: Series) => {
  if (total === 0) {
    return "The hub knows no machines.";
  }

  return sampled(online) ? null : NO_HISTORY;
};

/**
 * The fleet at a glance: what needs the person first, then the fleet in one line, every machine,
 * and how the fleet did over the last day.
 */
export const Overview = ({
  bands,
  charts,
  counts,
  items,
  machines,
  online,
  onRefresh,
  p50,
  tailscale,
  uptime,
  ...panel
}: OverviewProps) => {
  const total = panel.rows.length;
  const note = onlineNote(total, online);

  return (
    <>
      <PageHead title="Overview">
        <Refresh onRefresh={onRefresh} />
      </PageHead>
      {tailscale ? null : (
        <Note>
          Tailscale did not answer on the hub machine, so this list holds only
          that machine and its links.
        </Note>
      )}
      {total === 0 ? null : (
        <NeedsAttention items={items} machines={machines} now={panel.now} />
      )}
      {total === 0 ? null : (
        <FleetStrip counts={counts} p50={p50} total={total} uptime={uptime} />
      )}
      <MachinesPanel
        {...panel}
        empty={
          <>
            <p>
              No machines yet. Run one command on a machine and it shows up
              here.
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
          </>
        }
      />
      <h2 className="text-heading pt-4">
        Fleet health{" "}
        <span className="text-nav text-muted tracking-normal">
          last 24 hours
        </span>
      </h2>
      <div className="side:grid-cols-2 grid gap-4">
        <Panel aside={<Uptime uptime={uptime} />} title="Machines online">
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
          label="Latency to the hub across the fleet, p50, p95 and p99, over the last 24 hours"
          note={charts.latencyNote}
          readouts={charts.latency}
        />
      </div>
    </>
  );
};

const ALL_MACHINES = hrefOf({ kind: "machines", state: null });

interface MachineListProps extends Omit<
  MachinesPanelProps,
  "empty" | "filter"
> {
  counts: Record<MachineState, number>;
  onRefresh: () => Promise<void>;
  state: MachineState | null;
}

/** Every machine, or those in one state, under links that filter by state and count each. */
export const MachineList = ({
  counts,
  onRefresh,
  state,
  ...panel
}: MachineListProps) => {
  const total = STATES.reduce((sum, each) => sum + counts[each], 0);

  return (
    <>
      <PageHead title="Machines">
        <Refresh onRefresh={onRefresh} />
      </PageHead>
      <MachinesPanel
        {...panel}
        empty={
          <>
            <p>{state === null ? "No machines yet." : NONE_IN[state]}</p>
            {state === null ? null : (
              <a className={PILL} href={ALL_MACHINES}>
                See all machines
              </a>
            )}
          </>
        }
        filter={
          total === 0 ? undefined : (
            <Segments
              label="State"
              segments={[
                {
                  count: total,
                  current: state === null,
                  href: ALL_MACHINES,
                  key: "all",
                  label: "All",
                },
                ...STATES.map((each) => ({
                  count: counts[each],
                  current: each === state,
                  href: hrefOf({ kind: "machines", state: each }),
                  key: each,
                  label: (
                    <>
                      <Dot state={each} />
                      {STATE_LABEL[each]}
                    </>
                  ),
                })),
              ]}
            />
          )
        }
        title={
          state === null ? "All machines" : `${STATE_LABEL[state]} machines`
        }
      />
    </>
  );
};

/** What an address that names no machine the hub knows shows, with the way back to the list. */
export const NoSuchMachine = ({ name }: { name: string }) => (
  <>
    <PageHead title="No such machine" />
    <section className={`${PANEL} flex flex-col items-start gap-3 p-4`}>
      <p className="text-nav text-soft max-w-(--measure)">
        {`The hub knows no machine named ${name}.`}
      </p>
      <a className={PILL} href={ALL_MACHINES}>
        See all machines
      </a>
    </section>
  </>
);

const FALLBACK_ORIGIN = "http://127.0.0.1:3780";
const getOrigin = () => window.location.origin;
const getServerOrigin = () => FALLBACK_ORIGIN;

export const Api = () => {
  const origin = useSyncExternalStore(subscribe, getOrigin, getServerOrigin);

  return (
    <>
      <PageHead title="API" />
      <div className="max-w-(--measure)">
        <p className="text-soft">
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
        <p className="text-soft mt-4">
          An agent built into the browser can read this page through WebMCP too:
          the machines, their agents and runs, and the view, filter and tab you
          have open. It can change those and open another page. It can&apos;t
          update, pair, install or change a setting. Those stay with you.
        </p>
      </div>
    </>
  );
};
