"use client";

import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";

import { FleetActivity } from "@/components/activity";
import { AddMachine } from "@/components/add-machine";
import { FleetAgents } from "@/components/agents";
import { HubLogo } from "@/components/icons";
import { LoginGate, useSignInWay } from "@/components/login";
import { MachineSwitch } from "@/components/machine-switch";
import { MachineView } from "@/components/machine-view";
import type { Day } from "@/components/machines";
import { Menu } from "@/components/menu";
import {
  Api,
  MachineList,
  NoSuchMachine,
  Overview,
  Refresh,
  TopRefresh,
} from "@/components/pages";
import { Clipped } from "@/components/popover";
import { Settings } from "@/components/settings";
import { Sidebar } from "@/components/sidebar";
import { HubSkeleton } from "@/components/skeleton";
import { offerToAgents } from "@/lib/agent";
import { attention, worstOf } from "@/lib/attention";
import {
  latencyBands,
  latencyBuckets,
  latencyPercentiles,
} from "@/lib/latency";
import {
  ago,
  bars,
  countStates,
  daySentences,
  fleetOnline,
  fleetUptime,
  latencyNote,
  machineNamed,
  uptime,
  waiting,
} from "@/lib/machines";
import type { Machine, Snapshot } from "@/lib/machines";
import { latencyReadouts, onlineReadouts, stateReadouts } from "@/lib/readout";
import { hrefOf, router } from "@/lib/route";
import type { Route } from "@/lib/route";
import { anchorOf } from "@/lib/search";
import { fleetSkills } from "@/lib/setup";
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
import { DEFAULT_SORT, tableRows } from "@/lib/table";
import type { Sort } from "@/lib/table";
import { fleetP50, fleetStats } from "@/lib/uptime";
import { machineUsage } from "@/lib/usage";

const getShortcut = () =>
  /Macintosh|Mac OS X/u.test(navigator.userAgent) ? "⌘K" : "Ctrl K";

const getServerShortcut = () => "Ctrl K";

const statusText = (snapshot: Snapshot, status: HubStatus, now: number) => {
  const checked = ago(snapshot.generatedAt, now);

  return status === "not-answering"
    ? `Not answering, checked ${checked}`
    : `Checked ${checked}`;
};

const fleetOf = (snapshot: Snapshot) => {
  const { history, latest, machines } = snapshot;
  const at = Date.parse(snapshot.generatedAt);
  const rows = tableRows(snapshot, at);
  const samplesOf = (name: string) => history.latency[name] ?? [];
  const names = machines.map(({ name }) => name);

  const days = new Map(
    rows.map(({ held, machine, month }) => {
      const states = history.states[machine.name] ?? "";
      const samples = samplesOf(machine.name);

      return [
        machine.name,
        {
          barReadouts: stateReadouts(snapshot, machine.name),
          bars: bars(states, history.sampleSeconds),
          day: daySentences(machine, states, latest.t3),
          latency: {
            buckets: latencyBuckets(samples, history.sampleSeconds),
            percentiles: latencyPercentiles(samples),
            readouts: latencyReadouts(snapshot, [machine.name]),
          },
          held,
          month,
        } satisfies Day,
      ];
    })
  );

  return {
    bands: latencyBands(
      machines.map(({ name }) => samplesOf(name)),
      history.sampleSeconds
    ),
    charts: {
      latency: latencyReadouts(snapshot, names),
      latencyNote: latencyNote(history, names),
      online: onlineReadouts(snapshot),
    },
    counts: countStates(machines),
    online: fleetOnline(snapshot),
    p50: fleetP50(snapshot),
    stats: fleetStats(snapshot, at),
    uptime: fleetUptime(snapshot),
    days,
    rows,
    samplesOf,
  };
};

const onRefresh = async () => {
  await refresh();
};

const onSignOut = () => {
  void signOut();
};

const jump = (to: Route) => {
  router.navigate(to);
};

const crumbOf = (route: Route) => {
  switch (route.kind) {
    case "activity": {
      return { page: "Activity", section: "Machines", title: true };
    }

    case "agents": {
      return { page: "Agents", section: "Machines", title: true };
    }

    case "api": {
      return { page: "API", section: "Hub", title: true };
    }

    case "settings": {
      return { page: "Settings", section: "Hub", title: true };
    }

    case "machine": {
      return { page: route.name, section: "Machines", title: false };
    }

    case "machines": {
      return { page: "Machines", section: "Machines", title: true };
    }

    case "overview": {
      return { page: "Overview", section: "Machines", title: true };
    }

    default: {
      return route satisfies never;
    }
  }
};

interface CrumbProps {
  machines: readonly Machine[];
  route: Route;
  /** The machine the page shows, as the hub knows its name, when the page is a machine's. */
  viewing: string | null;
}

/**
 * Where the page sits, in the top bar: the machine it is about, or all of them, as a switch to
 * the same page for another, then the page itself when the switch does not already name it. The
 * hub's own pages, and a hub with no machines, name their section in words. The page's name is
 * the page's one title, so nothing in the page repeats it; a machine's page has its own, in its
 * header, and so has the page for a name the hub does not know.
 */
export const Crumb = ({ machines, route, viewing }: CrumbProps) => {
  const crumb = crumbOf(route);
  const { section, title } = crumb;

  const head =
    section === "Machines" && machines.length > 0 ? (
      <MachineSwitch machines={machines} route={route} viewing={viewing} />
    ) : null;

  const page = head !== null && route.kind === "machine" ? null : crumb.page;

  const named =
    page === null ? null : <Clipped className="text-ink">{page}</Clipped>;

  const shown = title ? <h1 className="shrink-0">{named}</h1> : named;

  if (head === null && (page === null || page === section)) {
    return page === null ? (
      <Clipped className="text-ink">{section}</Clipped>
    ) : (
      shown
    );
  }

  return (
    <div
      className={`flex min-w-0 items-center gap-[0.3em] whitespace-nowrap ${head === null ? "" : "side:-ml-2.5"}`}
    >
      {head ?? <span className="shrink-0">{section}</span>}
      {page === null ? null : (
        <>
          {" "}
          <span className="text-muted shrink-0">/</span> {shown}
        </>
      )}
    </div>
  );
};

const useScrollOnRoute = (route: Route) => {
  const last = useRef<Route | null>(null);

  useLayoutEffect(() => {
    const left = last.current;
    last.current = route;

    if (
      left?.kind === "machine" &&
      route.kind === "machine" &&
      left.name === route.name
    ) {
      return;
    }

    const row =
      left?.kind === "machine" && route.kind !== "machine"
        ? document.querySelector(`#${CSS.escape(anchorOf(left.name))}`)
        : null;

    if (row === null) {
      window.scrollTo(0, 0);
    } else {
      row.scrollIntoView({ block: "center" });
    }
  }, [route]);
};

const Stale = ({ checked }: { checked: string }) => (
  <output className="edge rounded-panel text-nav flex flex-wrap items-center gap-x-4 gap-y-2 py-3 pr-3 pl-4 [--fill:var(--hover)]">
    <span aria-hidden="true" className="bg-accent size-[7px] rounded-full" />
    <p className="min-w-0 flex-[1_1_16rem]">
      The hub stopped answering.{" "}
      <span className="text-soft">{`What you see is from ${checked}.`}</span>
    </p>
    <Refresh label="Try again" onRefresh={onRefresh} />
  </output>
);

interface HubContentProps {
  snapshot: Snapshot;
  status: HubStatus;
}

interface HubPageProps extends HubContentProps {
  route: Route;
}

/** The signed-in hub at one address: the sidebar, the top bar, and the page the route names. */
export const HubPage = ({ route, snapshot, status }: HubPageProps) => {
  const now = useSyncExternalStore(subscribe, getNow, getServerNow);

  const shortcut = useSyncExternalStore(
    subscribe,
    getShortcut,
    getServerShortcut
  );

  const [sort, setSort] = useState<Sort>(DEFAULT_SORT);
  const asked = useSignInWay();
  const fleet = useMemo(() => fleetOf(snapshot), [snapshot]);
  const { machines } = snapshot;
  const items = attention(snapshot, now);

  const viewing =
    route.kind === "machine" ? machineNamed(machines, route.name) : null;

  useScrollOnRoute(route);

  useLayoutEffect(() => {
    router.tidy(route);
  }, [route]);

  const nav = {
    status: statusText(snapshot, status, now),
    signedInAs: asked?.way.user?.login ?? null,
    machines,
    onRefresh,
    onSignOut,
    route,
  };

  const panel = {
    cloudflare: snapshot.cloudflare,
    days: fleet.days,
    hubKey: snapshot.key,
    latest: snapshot.latest.t3,
    marks: worstOf(items),
    onSort: setSort,
    now,
    sort,
  };

  const page = () => {
    if (route.kind === "machines") {
      return (
        <MachineList
          {...panel}
          counts={fleet.counts}
          rows={fleet.rows.filter(
            ({ machine }) =>
              route.state === null || machine.state === route.state
          )}
          state={route.state}
        />
      );
    }

    if (route.kind === "activity") {
      return <FleetActivity filter={route} machines={machines} now={now} />;
    }

    if (route.kind === "agents") {
      return <FleetAgents machine={route.machine} machines={machines} />;
    }

    if (route.kind === "api") {
      return <Api />;
    }

    if (route.kind === "settings") {
      return <Settings cloudflare={snapshot.cloudflare} />;
    }

    const day = viewing === null ? undefined : fleet.days.get(viewing.name);

    if (route.kind === "machine") {
      if (viewing === null || day === undefined) {
        return <NoSuchMachine name={route.name} />;
      }

      return (
        <MachineView
          {...day}
          bands={latencyBands(
            [fleet.samplesOf(viewing.name)],
            snapshot.history.sampleSeconds
          )}
          cloudflare={snapshot.cloudflare}
          enroll={snapshot.enroll}
          fleet={fleetSkills(machines)}
          hubKey={snapshot.key}
          items={items.filter(({ machine }) => machine === viewing.name)}
          key={viewing.name}
          latencyNote={latencyNote(snapshot.history, [viewing.name])}
          latest={snapshot.latest.t3}
          machine={viewing}
          now={now}
          outages={snapshot.outages}
          tab={route.tab}
          unit={route.unit}
          uptime={uptime(snapshot.history.states[viewing.name] ?? "")}
          usage={machineUsage(snapshot, viewing.name)}
        />
      );
    }

    return (
      <Overview
        {...panel}
        bands={fleet.bands}
        charts={fleet.charts}
        counts={fleet.counts}
        items={items}
        machines={machines}
        online={fleet.online}
        outages={snapshot.outages}
        p50={fleet.p50}
        rows={fleet.rows}
        stats={fleet.stats}
        tailscale={snapshot.tailscale}
        uptime={fleet.uptime}
      />
    );
  };

  return (
    <div className="side:grid side:grid-cols-[15rem_minmax(0,1fr)] min-h-dvh">
      <Sidebar
        {...nav}
        failing={status === "not-answering"}
        now={now}
        onJump={jump}
        shortcut={shortcut}
      />
      <Menu {...nav} now={now} onJump={jump} />
      <main className="edge rounded-panel side:m-2 side:ml-0 m-2 min-w-0">
        <div className="border-rule-half text-soft side:px-6 side:h-16 flex h-13 items-center gap-2 border-b pr-14 pl-4 text-sm">
          <a
            aria-label="Overview"
            className="side:hidden -ml-2.5 grid size-11 shrink-0 place-items-center"
            href={hrefOf({ kind: "overview" })}
          >
            <HubLogo className="size-6" />
          </a>
          <Crumb
            machines={machines}
            route={route}
            viewing={viewing?.name ?? null}
          />
          <div className="ml-auto flex shrink-0 items-center gap-2">
            <TopRefresh onRefresh={onRefresh} status={nav.status} />
            <AddMachine
              enroll={snapshot.enroll}
              hubKey={snapshot.key}
              machines={machines}
            />
          </div>
        </div>
        <div className="side:[--page-x:1.5rem] side:[--page-y:1.5rem] side:pb-8 mx-auto flex w-full max-w-[76.25rem] flex-col gap-4 px-(--page-x) pt-(--page-y) pb-5 [--page-x:1rem] [--page-y:1.25rem]">
          {status === "not-answering" ? (
            <Stale checked={ago(snapshot.generatedAt, now)} />
          ) : null}
          {page()}
        </div>
      </main>
    </div>
  );
};

const HubContent = ({ snapshot, status }: HubContentProps) => {
  const route = useSyncExternalStore(
    router.subscribe,
    router.getRoute,
    router.getServerRoute
  );

  return <HubPage route={route} snapshot={snapshot} status={status} />;
};

const NotAnswering = () => (
  <main className="mx-auto flex min-h-dvh max-w-[26rem] flex-col justify-center px-6 py-16">
    <HubLogo className="size-12" />
    <p className="text-nav text-soft mt-6">{waiting(true)}</p>
    <div className="mt-4">
      <Refresh label="Try again" onRefresh={onRefresh} />
    </div>
  </main>
);

export const Hub = () => {
  const { snapshot, status } = useSyncExternalStore(
    subscribe,
    getHubState,
    getServerHubState
  );

  useEffect(() => {
    const offered = new AbortController();
    void offerToAgents(offered.signal);

    return () => {
      offered.abort();
    };
  }, []);

  if (status === "signed-out") {
    return <LoginGate />;
  }

  if (snapshot === null) {
    return status === "not-answering" ? <NotAnswering /> : <HubSkeleton />;
  }

  return <HubContent snapshot={snapshot} status={status} />;
};
