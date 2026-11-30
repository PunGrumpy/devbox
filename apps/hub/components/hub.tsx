"use client";

import {
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";

import { CommandTabs } from "@/components/command";
import { HubLogo, OsIcon } from "@/components/icons";
import { LoginGate } from "@/components/login";
import { MachineCard } from "@/components/machine-card";
import { MachineView } from "@/components/machine-view";
import { Menu } from "@/components/menu";
import { Settings } from "@/components/settings";
import { Sidebar } from "@/components/sidebar";
import { MachineTable } from "@/components/table";
import { latencyBuckets, latencyPercentiles } from "@/lib/latency";
import {
  ago,
  bars,
  daySentences,
  FILTERS,
  groupByOs,
  lead,
  summarize,
} from "@/lib/machines";
import type { FilterKey, Machine, Snapshot } from "@/lib/machines";
import { router } from "@/lib/route";
import { anchorOf } from "@/lib/search";
import {
  getHubState,
  getNow,
  getServerHubState,
  getServerNow,
  refresh,
  signOut,
  subscribe,
} from "@/lib/store";
import type { HubStatus } from "@/lib/store";
import { DEFAULT_SORT, nextSort, tableRows } from "@/lib/table";
import type { Sort } from "@/lib/table";
import { viewPreference, VIEWS } from "@/lib/view";
import type { View } from "@/lib/view";

const FALLBACK_ORIGIN = "http://127.0.0.1:3780";
const getOrigin = () => window.location.origin;
const getServerOrigin = () => FALLBACK_ORIGIN;

const getShortcut = () =>
  /Macintosh|Mac OS X/u.test(navigator.userAgent) ? "⌘K" : "Ctrl K";

const getServerShortcut = () => "Ctrl K";

const statusText = (snapshot: Snapshot, status: HubStatus, now: number) => {
  const checked = ago(snapshot.generatedAt, now);

  return status === "not-answering"
    ? `Not answering, checked ${checked}`
    : `Checked ${checked}`;
};

const matching = (machines: readonly Machine[], filter: FilterKey) => {
  const test = FILTERS.find((candidate) => candidate.key === filter)?.test;

  return machines.filter((machine) => test?.(machine) ?? true);
};

const daysOf = ({ generatedAt, history, latest, machines }: Snapshot) =>
  new Map(
    machines.map((machine) => {
      const states = history.states[machine.name] ?? "";
      const samples = history.latency[machine.name] ?? [];

      return [
        machine.name,
        {
          bars: bars(states, history.sampleSeconds),
          day: daySentences(machine, states, latest.t3),
          latency: {
            generatedAt,
            buckets: latencyBuckets(samples, history.sampleSeconds),
            percentiles: latencyPercentiles(samples),
          },
        },
      ];
    })
  );

const TABLE_SECTION = { key: "table", label: "All machines" };

const PROSE_SECTIONS = [
  { key: "agents", label: "For agents" },
  { key: "settings", label: "Settings" },
];

const useScrollOnRoute = (viewing: string | null) => {
  const last = useRef<string | null>(null);

  useLayoutEffect(() => {
    const left = last.current;
    last.current = viewing;

    if (viewing !== null) {
      window.scrollTo(0, 0);

      return;
    }

    if (left === null) {
      return;
    }

    const anchor = window.location.hash.slice(1);
    const section = PROSE_SECTIONS.some(({ key }) => key === anchor);

    document
      .querySelector(`#${CSS.escape(section ? anchor : anchorOf(left))}`)
      ?.scrollIntoView({ block: section ? "start" : "center" });
  }, [viewing]);
};

interface ViewToggleProps {
  onView: (view: View) => void;
  view: View;
}

const ViewToggle = ({ onView, view }: ViewToggleProps) => (
  <fieldset className="text-nav flex gap-1">
    <legend className="sr-only">View</legend>
    {VIEWS.map(({ key, label }) => (
      <button
        aria-pressed={key === view}
        className="text-soft hover:text-ink aria-pressed:bg-wash aria-pressed:text-ink cursor-pointer rounded-full px-3 py-1.5 transition-[color,background-color] duration-100"
        key={key}
        onClick={() => {
          onView(key);
        }}
        type="button"
      >
        {label}
      </button>
    ))}
  </fieldset>
);

const Agents = () => {
  const origin = useSyncExternalStore(subscribe, getOrigin, getServerOrigin);

  return (
    <section>
      <h2 className="text-heading pt-16" id="agents">
        For agents
      </h2>
      <p className="text-soft mt-4">
        The same list is available as JSON. An agent reads it before it picks a
        machine, then reaches a linked one by its environment id.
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
    </section>
  );
};

interface HubContentProps {
  snapshot: Snapshot;
  status: HubStatus;
}

const HubContent = ({ snapshot, status }: HubContentProps) => {
  const now = useSyncExternalStore(subscribe, getNow, getServerNow);

  const shortcut = useSyncExternalStore(
    subscribe,
    getShortcut,
    getServerShortcut
  );

  const view = useSyncExternalStore(
    viewPreference.subscribe,
    viewPreference.getView,
    viewPreference.getServerView
  );

  const route = useSyncExternalStore(
    router.subscribe,
    router.getRoute,
    router.getServerRoute
  );

  const [filter, setFilter] = useState<FilterKey>("all");
  const [sort, setSort] = useState<Sort>(DEFAULT_SORT);
  const { machines } = snapshot;
  const days = useMemo(() => daysOf(snapshot), [snapshot]);

  const rows = useMemo(
    () => tableRows(snapshot.machines, snapshot.history),
    [snapshot]
  );

  const viewing =
    route.kind === "machine"
      ? (machines.find(({ name }) => name === route.name) ?? null)
      : null;

  useScrollOnRoute(viewing?.name ?? null);

  const shown = matching(machines, filter);
  const visible = new Set(shown);
  const groups = groupByOs(shown);
  const table = view === "table" && shown.length > 0;
  const { linked, ready } = summarize(machines);
  const failing = status === "not-answering";

  const jump = (name: string) => {
    setFilter("all");
    router.navigate({ kind: "machine", name });
  };

  const fleetSections = table ? [TABLE_SECTION] : groups;

  const nav = {
    filter,
    machines,
    onFilter: (next: FilterKey) => {
      setFilter(next);

      if (viewing !== null) {
        router.navigate({ kind: "fleet" });
      }
    },
    onRefresh: () => {
      void refresh();
    },
    onSignOut: () => {
      void signOut();
    },
    sections: viewing === null ? [...fleetSections, ...PROSE_SECTIONS] : [],
    status: statusText(snapshot, status, now),
  };

  const day = viewing === null ? undefined : days.get(viewing.name);

  const fleet = (
    <>
      <div className="max-w-(--measure)">
        <h1 className="text-title side:before:inline-block side:before:h-12 pb-2 before:content-['']">
          Machines
        </h1>
        <p className="text-soft mt-4">
          <strong className="text-ink font-normal">
            {lead(machines, failing)}
            {` T3 Code answers on ${ready}, and ${linked} ${linked === 1 ? "is" : "are"} linked for agents.`}
          </strong>
        </p>
        <p className="text-soft mt-4">
          The hub checks every {snapshot.history.sampleSeconds} seconds and
          keeps the last 24 hours. Each bar under a machine is 30 minutes.
        </p>
        {snapshot.tailscale ? null : (
          <p className="border-rule rounded-panel text-nav text-soft mt-4 border p-4">
            Tailscale did not answer on the hub machine, so this list holds only
            that machine and its links.
          </p>
        )}
      </div>

      <div className="flex justify-end pt-10">
        <ViewToggle
          onView={(next) => {
            viewPreference.choose(next);
          }}
          view={view}
        />
      </div>

      {table ? (
        <section>
          <h2
            className="text-heading flex items-center pt-4"
            id={TABLE_SECTION.key}
          >
            {TABLE_SECTION.label}
            <span className="text-nav text-soft ml-auto tracking-normal tabular-nums">
              {shown.length}
            </span>
          </h2>
          <MachineTable
            onSort={(key) => {
              setSort(nextSort(sort, key));
            }}
            rows={rows.filter((row) => visible.has(row.machine))}
            sort={sort}
          />
        </section>
      ) : null}

      {view === "cards"
        ? groups.map(({ key, label, machines: members }, position) => (
            <section key={key}>
              <h2
                className={`text-heading flex items-center ${position === 0 ? "pt-4" : "pt-16"}`}
                id={key}
              >
                <OsIcon
                  className="-mt-0.5 mr-1.5 size-[1.2em] shrink-0"
                  os={key}
                />
                {label}
                <span className="text-nav text-soft ml-auto tracking-normal tabular-nums">
                  {members.length}
                </span>
              </h2>
              <ul className="docs:grid-cols-2 grid gap-x-4">
                {members.map((machine) => {
                  const facts = days.get(machine.name);

                  return facts === undefined ? null : (
                    <MachineCard
                      {...facts}
                      cloudflare={snapshot.cloudflare}
                      hubKey={snapshot.key}
                      key={machine.name}
                      latest={snapshot.latest.t3}
                      machine={machine}
                      now={now}
                    />
                  );
                })}
              </ul>
            </section>
          ))
        : null}

      <div className="max-w-(--measure)">
        {groups.length === 0 ? (
          <p className="border-rule rounded-panel text-nav text-soft mt-10 border p-4">
            No machine matches this filter.
          </p>
        ) : null}

        <Agents />
        <Settings
          cloudflare={snapshot.cloudflare}
          enroll={snapshot.enroll}
          hubKey={snapshot.key}
          machines={machines}
        />
      </div>
    </>
  );

  const page =
    viewing === null || day === undefined ? (
      fleet
    ) : (
      <MachineView
        {...day}
        cloudflare={snapshot.cloudflare}
        hubKey={snapshot.key}
        latest={snapshot.latest.t3}
        machine={viewing}
        now={now}
      />
    );

  return (
    <div className="side:mx-0 side:max-w-none side:pt-20 side:pr-[max(2rem,var(--gutter))] side:pl-[calc(var(--gutter)+14.5rem)] mx-auto min-h-dvh max-w-(--measure) px-6 pt-8 pb-16">
      <Sidebar {...nav} now={now} onJump={jump} shortcut={shortcut} />
      <Menu {...nav} now={now} onJump={jump} />
      <main className="side:pt-0 pt-10">{page}</main>
    </div>
  );
};

const PendingGate = ({ failing }: { failing: boolean }) => (
  <main className="mx-auto flex min-h-dvh max-w-[26rem] flex-col justify-center px-6 py-16">
    <HubLogo className="size-12" />
    <p className="text-nav text-soft mt-6">{lead(null, failing)}</p>
    {failing ? (
      <div className="mt-4">
        <button
          className="edge text-nav text-soft hover:text-ink cursor-pointer rounded-full px-4 py-1.5 transition-[color] duration-100 [--fill:var(--surface)]"
          onClick={() => {
            void refresh();
          }}
          type="button"
        >
          Try again
        </button>
      </div>
    ) : null}
  </main>
);

export const Hub = () => {
  const { snapshot, status } = useSyncExternalStore(
    subscribe,
    getHubState,
    getServerHubState
  );

  if (status === "signed-out") {
    return <LoginGate />;
  }

  if (snapshot === null) {
    return <PendingGate failing={status === "not-answering"} />;
  }

  return <HubContent snapshot={snapshot} status={status} />;
};
