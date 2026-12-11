"use client";

import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import type { ReactNode } from "react";

import { FleetActivity } from "@/components/activity";
import { AddMachine } from "@/components/add-machine";
import { FleetAgents } from "@/components/agents";
import { BrandMark } from "@/components/brand";
import { ChevronIcon, HubLogo } from "@/components/icons";
import { LoginGate, useSignInWay } from "@/components/login";
import { MachineView } from "@/components/machine-view";
import type { Day } from "@/components/machines";
import { Menu } from "@/components/menu";
import { PageLink } from "@/components/page-link";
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
import { providerBrand, systemBrand } from "@/lib/brands";
import type { Brand } from "@/lib/brands";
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

interface Step {
  brand?: Brand | null;
  href: string | null;
  label: string;
  title?: boolean;
}

const MACHINES_STEP = {
  href: hrefOf({ kind: "machines", state: null }),
  label: "Machines",
} satisfies Step;

const stepsOf = (route: Route, viewing: Machine | null) => {
  switch (route.kind) {
    case "activity": {
      return [{ href: null, label: "Activity", title: true }] satisfies Step[];
    }

    case "agents": {
      return route.machine === null
        ? ([{ href: null, label: "Agents", title: true }] satisfies Step[])
        : ([
            {
              href: hrefOf({ kind: "agents", machine: null }),
              label: "Agents",
              title: true,
            },
            { href: null, label: viewing?.name ?? route.machine },
          ] satisfies Step[]);
    }

    case "api": {
      return [{ href: null, label: "API", title: true }] satisfies Step[];
    }

    case "machine": {
      return [
        MACHINES_STEP,
        {
          brand:
            viewing === null
              ? null
              : (providerBrand(viewing.host?.hardware) ?? systemBrand(viewing)),
          href: null,
          label: viewing?.name ?? route.name,
        },
      ] satisfies Step[];
    }

    case "machines": {
      return [{ href: null, label: "Machines", title: true }] satisfies Step[];
    }

    case "overview": {
      return [{ href: null, label: "Overview", title: true }] satisfies Step[];
    }

    case "settings": {
      return [{ href: null, label: "Settings", title: true }] satisfies Step[];
    }

    default: {
      return route satisfies never;
    }
  }
};

const STEP_LINK =
  "text-soft hover:text-ink press transition-[color] duration-(--speed-quick)";

const StepText = ({ step }: { step: Step }) => {
  const text = (
    <>
      {step.brand === undefined || step.brand === null ? null : (
        <BrandMark brand={step.brand} className="size-4" />
      )}
      <Clipped>{step.label}</Clipped>
    </>
  );

  const shown =
    step.href === null ? (
      <span
        aria-current="page"
        className="text-ink flex min-w-0 items-center gap-1.5"
      >
        {text}
      </span>
    ) : (
      <PageLink
        className={`${STEP_LINK} flex min-w-0 items-center gap-1.5`}
        href={step.href}
      >
        {text}
      </PageLink>
    );

  return step.title === true ? (
    <h1 className="flex min-w-0">{shown}</h1>
  ) : (
    shown
  );
};

interface CrumbProps {
  route: Route;
  /** The machine the page shows or is scoped to, as the hub knows it, or null. */
  viewing: Machine | null;
}

/**
 * Where the page sits, in the top bar: the hub's tile and devbox, then the section, then on a
 * machine its mark and name. The section's name is the page's one title; a machine's page has
 * its own, in its header, so its step is not a heading.
 */
export const Crumb = ({ route, viewing }: CrumbProps) => (
  <nav aria-label="Breadcrumb" className="min-w-0">
    <ol className="text-nav flex min-w-0 items-center gap-1.5 whitespace-nowrap">
      <li className="flex shrink-0">
        <PageLink
          className={`${STEP_LINK} flex items-center gap-2`}
          href={hrefOf({ kind: "overview" })}
        >
          <span className="edge grid size-5 place-items-center rounded-md [--fill:var(--surface)]">
            <HubLogo className="size-3.5 shadow-none!" />
          </span>
          <span className="max-side:sr-only">devbox</span>
        </PageLink>
      </li>
      {stepsOf(route, viewing).map((step) => (
        <li
          className={`flex min-w-0 items-center gap-1.5 ${step.href === null ? "" : "shrink-0"}`}
          key={step.label}
        >
          <ChevronIcon className="text-muted size-3 shrink-0 rotate-90" />
          <StepText step={step} />
        </li>
      ))}
    </ol>
  </nav>
);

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

type MachineRoute = Extract<Route, { kind: "machine" }>;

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

  const scoped =
    route.kind === "agents" && route.machine !== null
      ? machineNamed(machines, route.machine)
      : viewing;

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

  const layout = (actions: ReactNode, content: ReactNode) => (
    <main className="edge side:rounded-panel side:m-2 side:ml-0 max-side:min-h-dvh max-side:border-0 min-w-0">
      <div className="border-rule-half side:pr-4 side:pl-5 flex h-14 items-center gap-2 border-b pr-4 pl-12">
        <Crumb route={route} viewing={scoped} />
        <div className="ml-auto flex shrink-0 items-center gap-2">
          <TopRefresh onRefresh={onRefresh} status={nav.status} />
          {actions}
          <AddMachine
            enroll={snapshot.enroll}
            hubKey={snapshot.key}
            machines={machines}
            trigger={route.kind === "overview" || route.kind === "machines"}
          />
        </div>
      </div>
      <div className="side:[--page-x:1.5rem] side:[--page-y:1.5rem] side:pb-8 mx-auto flex w-full max-w-[76.25rem] flex-col gap-4 px-(--page-x) pt-(--page-y) pb-5 [--page-x:1.25rem] [--page-y:1.25rem]">
        {status === "not-answering" ? (
          <Stale checked={ago(snapshot.generatedAt, now)} />
        ) : null}
        {content}
      </div>
    </main>
  );

  const machinePage = ({ name, tab, unit }: MachineRoute) => {
    const day = viewing === null ? undefined : fleet.days.get(viewing.name);

    if (viewing === null || day === undefined) {
      return layout(null, <NoSuchMachine name={name} />);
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
        layout={layout}
        machine={viewing}
        now={now}
        outages={snapshot.outages}
        tab={tab}
        unit={unit}
        uptime={uptime(snapshot.history.states[viewing.name] ?? "")}
        usage={machineUsage(snapshot, viewing.name)}
      />
    );
  };

  return (
    <div className="side:grid side:grid-cols-[14rem_minmax(0,1fr)] min-h-dvh">
      <Sidebar
        {...nav}
        failing={status === "not-answering"}
        now={now}
        onJump={jump}
        shortcut={shortcut}
      />
      <Menu
        {...nav}
        failing={status === "not-answering"}
        now={now}
        onJump={jump}
      />
      {route.kind === "machine" ? machinePage(route) : layout(null, page())}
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
