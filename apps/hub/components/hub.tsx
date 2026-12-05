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
import { MachineView } from "@/components/machine-view";
import type { Day } from "@/components/machines";
import { Menu } from "@/components/menu";
import {
  Api,
  MachineList,
  NoSuchMachine,
  Overview,
  Refresh,
} from "@/components/pages";
import { Clipped } from "@/components/popover";
import { Settings } from "@/components/settings";
import { Sidebar } from "@/components/sidebar";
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
  STATE_LABEL,
  uptime,
  waiting,
} from "@/lib/machines";
import type { Snapshot } from "@/lib/machines";
import { latencyReadouts, onlineReadouts, stateReadouts } from "@/lib/readout";
import { hrefOf, router } from "@/lib/route";
import type { Route } from "@/lib/route";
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
import { DEFAULT_SORT, tableRows } from "@/lib/table";
import type { Sort } from "@/lib/table";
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
  const rows = tableRows(machines, history);
  const samplesOf = (name: string) => history.latency[name] ?? [];
  const names = machines.map(({ name }) => name);

  const days = new Map(
    machines.map((machine) => {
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
    p50:
      latencyPercentiles(machines.flatMap(({ name }) => samplesOf(name)))
        ?.p50 ?? null,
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

const crumbOf = (route: Route, viewing: string | null) => {
  switch (route.kind) {
    case "activity": {
      return { page: "Activity", section: "Machines", to: null };
    }

    case "agents": {
      return { page: "Agents", section: "Machines", to: null };
    }

    case "api": {
      return { page: "API", section: "Hub", to: null };
    }

    case "settings": {
      return { page: "Settings", section: "Hub", to: null };
    }

    case "machine": {
      return {
        page: viewing ?? route.name,
        section: "Machines",
        to: { kind: "machines", state: null } satisfies Route,
      };
    }

    case "machines": {
      return route.state === null
        ? { page: null, section: "Machines", to: null }
        : {
            page: STATE_LABEL[route.state],
            section: "Machines",
            to: { kind: "machines", state: null } satisfies Route,
          };
    }

    case "overview": {
      return { page: "Overview", section: "Machines", to: null };
    }

    default: {
      return route satisfies never;
    }
  }
};

/**
 * Where the page sits, in the top bar: its section, then the page itself when it is not the
 * section's own, such as a machine or a filtered Machines list, with the section as the link
 * back.
 */
export const Crumb = ({
  route,
  viewing,
}: {
  route: Route;
  viewing: string | null;
}) => {
  const { page, section, to } = crumbOf(route, viewing);

  if (page === null) {
    return <Clipped className="text-ink">{section}</Clipped>;
  }

  return (
    <p className="flex min-w-0 gap-[0.3em] whitespace-nowrap">
      {to === null ? (
        <span className="shrink-0">{section}</span>
      ) : (
        <a
          className="hover:text-ink shrink-0 transition-[color] duration-(--speed-quick)"
          href={hrefOf(to)}
        >
          {section}
        </a>
      )}{" "}
      <span className="text-muted shrink-0">/</span>{" "}
      <Clipped className="text-ink">{page}</Clipped>
    </p>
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
  <output className="edge rounded-panel squircle text-nav flex flex-wrap items-center gap-x-4 gap-y-2 py-3 pr-3 pl-4 [--fill:var(--hover)]">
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
          onRefresh={onRefresh}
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
      return (
        <>
          <h1 className="text-title mb-2">Settings</h1>
          <Settings cloudflare={snapshot.cloudflare} />
        </>
      );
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
          hubKey={snapshot.key}
          items={items.filter(({ machine }) => machine === viewing.name)}
          key={viewing.name}
          latencyNote={latencyNote(snapshot.history, [viewing.name])}
          latest={snapshot.latest.t3}
          machine={viewing}
          now={now}
          tab={route.tab}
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
        onRefresh={onRefresh}
        p50={fleet.p50}
        rows={fleet.rows}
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
      <main className="edge squircle rounded-panel side:m-2 side:ml-0 m-2 min-w-0">
        <div className="border-rule-half text-soft side:px-6 flex h-13 items-center gap-2 border-b pr-14 pl-4 text-sm">
          <a
            aria-label="Overview"
            className="side:hidden -ml-2.5 grid size-11 shrink-0 place-items-center"
            href={hrefOf({ kind: "overview" })}
          >
            <HubLogo className="size-6" />
          </a>
          <Crumb route={route} viewing={viewing?.name ?? null} />
          <AddMachine
            enroll={snapshot.enroll}
            hubKey={snapshot.key}
            machines={machines}
          />
        </div>
        <div className="side:px-6 side:pt-7 side:pb-8 flex flex-col gap-4 px-4 py-5">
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

const PendingGate = ({ failing }: { failing: boolean }) => (
  <main className="mx-auto flex min-h-dvh max-w-[26rem] flex-col justify-center px-6 py-16">
    <HubLogo className="size-12" />
    <p className="text-nav text-soft mt-6">{waiting(failing)}</p>
    {failing ? (
      <div className="mt-4">
        <Refresh label="Try again" onRefresh={onRefresh} />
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
    return <PendingGate failing={status === "not-answering"} />;
  }

  return <HubContent snapshot={snapshot} status={status} />;
};
