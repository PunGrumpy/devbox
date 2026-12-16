"use client";

import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import type {
  KeyboardEvent,
  ReactElement,
  ReactNode,
  Ref,
  RefObject,
} from "react";

import { ActionMenu } from "@/components/actions";
import { Activity, NoRuns } from "@/components/activity";
import { AppRows } from "@/components/apps";
import { MachineAttention } from "@/components/attention";
import { BoardSection } from "@/components/board";
import { Chip } from "@/components/brand";
import { Live, Storage, Summary, Units } from "@/components/daemon";
import { UptimeFrame } from "@/components/days";
import { Badge, Panel, PRIMARY, StateText } from "@/components/frame";
import {
  NoDaemon,
  Ports,
  Processes,
  StaleNote,
  Updates,
} from "@/components/host";
import { DownIcon, LiveIcon } from "@/components/icons";
import type { SolidName } from "@/components/icons";
import { Journal } from "@/components/journal";
import { HubLatency } from "@/components/latency";
import { TabRow } from "@/components/list";
import { MachineAside } from "@/components/machine-aside";
import { MachineNotice, useMachineControls } from "@/components/machine-card";
import type { MachineDetailProps } from "@/components/machine-card";
import { RunMark, SeverityMark, StateMark } from "@/components/mark";
import { Clipped } from "@/components/popover";
import { RemoveMachine } from "@/components/remove";
import { Services as SystemServices } from "@/components/services";
import { SetupSection, useApply } from "@/components/setup";
import { UsagePanel } from "@/components/usage";
import { newestRun } from "@/lib/activity";
import { appsOf } from "@/lib/apps";
import type { Item } from "@/lib/attention";
import { providerBrand, systemBrand } from "@/lib/brands";
import { missingCount } from "@/lib/drift";
import { daemonHubOf, glanceOf } from "@/lib/host";
import type { latencyBands } from "@/lib/latency";
import { sampled, upFor } from "@/lib/machines";
import type { Host, Machine, Outage } from "@/lib/machines";
import { hrefOf, MACHINE_TABS, router, tabAfter } from "@/lib/route";
import type { MachineTab, Route } from "@/lib/route";
import { applyMark } from "@/lib/setup";
import type { SetupState } from "@/lib/setup";
import type { SkillRef } from "@/lib/skills";
import type { MachineUsage } from "@/lib/usage";

const COMPACT_PX = 48;

const TAB_ICON = {
  activity: "activity",
  logs: "logs",
  network: "network",
  overview: "gauge",
  processes: "processes",
  services: "services",
  updates: "updates",
  workspace: "workspace",
} satisfies Record<MachineTab, SolidName>;

const TAB_LABEL = {
  activity: "Activity",
  logs: "Logs",
  network: "Network",
  overview: "Overview",
  processes: "Processes",
  services: "Services",
  updates: "Updates",
  workspace: "Workspace",
} satisfies Record<MachineTab, string>;

type Controls = ReturnType<typeof useMachineControls>;

interface OpenT3Props {
  away?: boolean;
  short?: boolean;
  url: string | null;
}

const OpenT3 = ({ away = false, short = false, url }: OpenT3Props) =>
  url === null ? null : (
    <a
      className={`${PRIMARY} whitespace-nowrap`}
      href={url}
      inert={away}
      rel="noreferrer"
      target="_blank"
    >
      Open
      <span className={short ? "sr-only" : "max-side:sr-only"}> T3 Code</span>
    </a>
  );

const STATE_PILL =
  "text-soft inline-flex shrink-0 items-center gap-1.75 rounded-full px-2.5 text-[0.8125rem] whitespace-nowrap";

const StateBadge = ({ machine, now }: { machine: Machine; now: number }) => {
  const up = upFor(machine, now);
  const online = machine.state === "online";

  return (
    <span className={`${STATE_PILL} bg-wash h-6 ${online ? "text-ink" : ""}`}>
      <StateText
        lead={
          online ? (
            <LiveIcon className="size-3.5 shrink-0" />
          ) : (
            <DownIcon className="text-muted size-3.5 shrink-0" />
          )
        }
        machine={machine}
        now={now}
      />
      {up === null ? null : <span className="text-soft font-normal">{up}</span>}
    </span>
  );
};

const CHIP =
  "edge text-soft inline-flex h-6.5 shrink-0 items-center rounded-full px-2.5 text-xs whitespace-nowrap [--fill:var(--paper)]";

const HostChips = ({ machine }: { machine: Machine }) => {
  const provider = providerBrand(machine.host?.hardware);
  const system = systemBrand(machine);

  return (
    <>
      {provider === null ? null : <Chip brand={provider} said="Runs on" />}
      {system === null ? null : <Chip brand={system} said="Runs" />}
      {machine.here ? <span className={CHIP}>this machine</span> : null}
    </>
  );
};

const SqueezedState = ({ machine, now }: { machine: Machine; now: number }) => (
  <span className="flex h-6 min-w-6.75 flex-[1_1_0] flex-wrap content-start overflow-hidden">
    <span className={`${STATE_PILL} bg-wash h-6 px-[6.5px]`}>
      <StateMark state={machine.state} />
    </span>
    <span
      className={`${STATE_PILL} bg-surface -ml-6.75 h-6 shadow-[inset_0_0_0_1rem_var(--wash)]`}
    >
      <StateText machine={machine} now={now} />
    </span>
  </span>
);

interface HeaderProps {
  controls: Controls;
  machine: Machine;
  now: number;
  ref: Ref<HTMLElement> | undefined;
}

const Header = ({ controls, machine, now, ref }: HeaderProps) => (
  <header className="@container flex flex-col gap-3" ref={ref}>
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2.5">
      <h1 className="min-w-0 text-xl leading-[1.15] tracking-[-0.02em] wrap-anywhere">
        {machine.name}
      </h1>
      <StateBadge machine={machine} now={now} />
      <div className="flex flex-wrap items-center gap-2 empty:hidden @2xl:ml-auto @2xl:justify-end">
        <HostChips machine={machine} />
      </div>
    </div>
    <MachineNotice controls={controls} />
  </header>
);

interface MachineActionsProps {
  controls: Controls;
  machine: Machine;
  /** Whether the header has scrolled away and the phone's bar stands in for it with its own Open. */
  stuck: boolean;
}

/**
 * What can be done to a machine, in the top bar's action slot as ServerOS puts Deploy service: the
 * menu of actions that can run, then Open T3 Code. While the phone's bar stands in for the header,
 * its own Open T3 Code is the one in reach.
 */
export const MachineActions = ({
  controls: { action, actions },
  machine,
  stuck,
}: MachineActionsProps) => (
  <>
    <ActionMenu actions={actions} control={action} />
    <OpenT3 away={stuck} url={machine.t3?.url ?? null} />
  </>
);

const Failed = ({ said }: { said: string }) => (
  <>
    <RunMark status="failed" />
    <span className="sr-only">{`, ${said}`}</span>
  </>
);

const Going = ({ said }: { said: string }) => (
  <>
    <RunMark status="running" />
    <span className="sr-only">{`, ${said}`}</span>
  </>
);

interface TabMarkProps {
  machine: Machine;
  setup: SetupState;
  tab: MachineTab;
}

const Waiting = ({ said }: { said: string }) => (
  <>
    <SeverityMark severity="warning" />
    <span className="sr-only">{`, ${said}`}</span>
  </>
);

const HostMark = ({ host, tab }: { host: Host; tab: MachineTab }) => {
  const { failed, reboot } = glanceOf(host);

  if (tab === "services" && failed.length > 0) {
    return (
      <Failed
        said={
          failed.length === 1
            ? "a service failed"
            : `${failed.length} services failed`
        }
      />
    );
  }

  return tab === "updates" && reboot ? (
    <Waiting said="a reboot is required" />
  ) : null;
};

const TabMark = ({ machine, setup, tab }: TabMarkProps) => {
  if ((tab === "services" || tab === "updates") && machine.host !== undefined) {
    return <HostMark host={machine.host} tab={tab} />;
  }

  if (tab === "workspace") {
    const mark = applyMark(setup);
    const count = missingCount(machine);

    if (mark === "applying") {
      return <Going said="a change is being applied" />;
    }

    return (
      <>
        {mark === "failed" ? <Failed said="the last change failed" /> : null}
        {count === 0 ? null : (
          <>
            <span className="sr-only">, </span>
            <Badge>{`${count} missing`}</Badge>
          </>
        )}
      </>
    );
  }

  const status = tab === "activity" ? newestRun(machine)?.status : undefined;

  if (status === "failed") {
    return <Failed said="the last run failed" />;
  }

  return status === "running" ? <Going said="a run is going" /> : null;
};

const shows = (element: HTMLElement | null) =>
  element !== null && getComputedStyle(element).display !== "none";

const useStuck = () => {
  const head = useRef<HTMLElement>(null);
  const compact = useRef<HTMLDivElement>(null);
  const [stuck, setStuck] = useState(false);

  useEffect(() => {
    const observer = new IntersectionObserver(
      ([entry]) => {
        setStuck(
          entry !== undefined &&
            !entry.isIntersecting &&
            entry.boundingClientRect.top < COMPACT_PX &&
            shows(compact.current)
        );
      },
      { rootMargin: `-${COMPACT_PX}px 0px 0px 0px` }
    );

    if (head.current) {
      observer.observe(head.current);
    }

    return () => {
      observer.disconnect();
    };
  }, []);

  return { compact, head, stuck };
};

const gapUnder = (bar: HTMLElement | null, panel: string) => {
  const below = bar?.getBoundingClientRect().bottom;

  const top = document
    .querySelector(`#${CSS.escape(panel)}`)
    ?.getBoundingClientRect().top;

  return below === undefined || top === undefined ? null : top - below;
};

const useKeepPlace = (panel: string) => {
  const bar = useRef<HTMLDivElement>(null);
  const atRest = useRef<number | null>(null);

  useLayoutEffect(() => {
    const gap = gapUnder(bar.current, panel);

    if (gap !== null && atRest.current !== null && gap < atRest.current) {
      window.scrollBy(0, gap - atRest.current);
    }
  }, [panel]);

  useEffect(() => {
    atRest.current = gapUnder(bar.current, panel);
  }, [panel]);

  return bar;
};

const stuckBottom = (blocks: readonly (HTMLElement | null)[]) => {
  for (const block of blocks) {
    const style = block === null ? null : getComputedStyle(block);

    if (block !== null && style?.position === "sticky") {
      return Number(style.top.replace(/px$/u, "")) + block.offsetHeight;
    }
  }

  return null;
};

const useScrollPadding = (
  top: RefObject<HTMLDivElement | null>,
  bar: RefObject<HTMLDivElement | null>
) => {
  useLayoutEffect(() => {
    const root = document.documentElement;

    const place = () => {
      const bottom = stuckBottom([top.current, bar.current]);

      root.style.scrollPaddingTop = bottom === null ? "" : `${bottom}px`;
    };

    place();
    const observer = new ResizeObserver(place);

    for (const block of [top.current, bar.current]) {
      if (block !== null) {
        observer.observe(block);
      }
    }

    return () => {
      observer.disconnect();
      root.style.scrollPaddingTop = "";
    };
  }, [top, bar]);
};

type Ids = Record<MachineTab, { panel: string; tab: string }>;

const idOf = (base: string, tab: MachineTab) => ({
  panel: `${base}-${tab}-panel`,
  tab: `${base}-${tab}`,
});

const idsOf = (base: string) =>
  ({
    activity: idOf(base, "activity"),
    logs: idOf(base, "logs"),
    network: idOf(base, "network"),
    overview: idOf(base, "overview"),
    processes: idOf(base, "processes"),
    services: idOf(base, "services"),
    updates: idOf(base, "updates"),
    workspace: idOf(base, "workspace"),
  }) satisfies Ids;

interface TabsProps {
  ids: Ids;
  machine: Machine;
  setup: SetupState;
  tab: MachineTab;
  unit: string | undefined;
}

const Tabs = ({ ids, machine, setup, tab, unit }: TabsProps) => {
  const routeOf = (key: MachineTab) => {
    const route = {
      kind: "machine",
      name: machine.name,
      tab: key,
    } satisfies Route;

    return key === "logs" && unit !== undefined
      ? ({ ...route, unit } satisfies Route)
      : route;
  };

  const move = (event: KeyboardEvent<HTMLAnchorElement>) => {
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) {
      return;
    }

    const next = tabAfter(event.key, tab);

    if (next === null) {
      return;
    }

    event.preventDefault();
    event.currentTarget
      .closest("[role=tablist]")
      ?.querySelector<HTMLAnchorElement>(`[data-tab="${next}"]`)
      ?.focus();
    router.navigate(routeOf(next), { replace: true });
  };

  return (
    <TabRow
      current={tab}
      label={machine.name}
      onKeyDown={move}
      tabs={MACHINE_TABS.map((key) => ({
        key,
        controls: ids[key].panel,
        href: hrefOf(routeOf(key)),
        icon: TAB_ICON[key],
        id: ids[key].tab,
        label: TAB_LABEL[key],
        mark: <TabMark machine={machine} setup={setup} tab={key} />,
      }))}
    />
  );
};

interface CompactProps {
  machine: Machine;
  now: number;
  ref: Ref<HTMLDivElement> | undefined;
  stuck: boolean;
}

const Compact = ({ machine, now, ref, stuck }: CompactProps) => (
  <div
    data-stuck={stuck || undefined}
    inert={!stuck}
    ref={ref}
    className={`side:hidden bg-surface absolute inset-x-0 bottom-full flex h-12 items-center gap-2.5 pr-4 pl-12 transition-[opacity,visibility] duration-(--speed-quick) ease-out motion-reduce:transition-none ${stuck ? "visible opacity-100" : "invisible opacity-0"}`}
  >
    <span aria-hidden="true" className="flex min-w-0 flex-1 items-center gap-2">
      <Clipped>{machine.name}</Clipped>
      <SqueezedState machine={machine} now={now} />
    </span>
    <OpenT3 short url={machine.t3?.url ?? null} />
  </div>
);

interface PanelProps {
  children: ReactNode;
  ids: Ids[MachineTab];
  shown: boolean;
}

const TabPanel = ({ children, ids, shown }: PanelProps) => (
  <section
    aria-labelledby={ids.tab}
    className="flex flex-col gap-4"
    hidden={!shown}
    id={ids.panel}
    role="tabpanel"
    tabIndex={0}
  >
    {children}
  </section>
);

interface MachineTopProps {
  compactRef?: Ref<HTMLDivElement>;
  controls: Controls;
  headRef?: Ref<HTMLElement>;
  idBase: string;
  machine: Machine;
  now: number;
  setup: SetupState;
  stuck: boolean;
  tab: MachineTab;
  /** The service Logs last read, which its tab goes back to. */
  unit?: string;
}

/**
 * The top of a machine's page: its header and tab list, and on a phone the one-line bar that
 * stands in for the header once it has scrolled away (`stuck`), with its own Open T3 Code. While it
 * shows, the page keeps a scroll-padding-top as tall as what stays stuck, so focus never lands
 * under it. The Workspace tab marks how the last Apply in `setup` goes, so a change that fails
 * while another tab shows is not missed, and the Services and Updates tabs mark a failed service
 * and a reboot the machine waits for.
 */
export const MachineTop = ({
  compactRef,
  controls,
  headRef,
  idBase,
  machine,
  now,
  setup,
  stuck,
  tab,
  unit,
}: MachineTopProps) => {
  const ids = idsOf(idBase);
  const bar = useKeepPlace(ids[tab].panel);
  const top = useRef<HTMLDivElement>(null);

  useScrollPadding(top, bar);

  return (
    <div
      ref={top}
      className="side:sticky side:top-0 side:z-20 side:-mx-6 side:-mt-3 side:px-6 side:pt-3 side:bg-surface max-side:contents flex flex-col gap-3"
    >
      <Header controls={controls} machine={machine} now={now} ref={headRef} />
      <div
        className="max-side:sticky max-side:top-12 max-side:z-20 max-side:-mx-4 max-side:px-4 max-side:bg-surface relative"
        ref={bar}
      >
        <Compact machine={machine} now={now} ref={compactRef} stuck={stuck} />
        <Tabs ids={ids} machine={machine} setup={setup} tab={tab} unit={unit} />
      </div>
    </div>
  );
};

const NO_SKILLS: readonly SkillRef[] = [];

interface MachineViewProps extends MachineDetailProps {
  bands: ReturnType<typeof latencyBands>;
  /** Whether this is a hub on Cloudflare, which hands out join tokens and can forget a machine. */
  enroll?: boolean;
  /** The skills the fleet's machines report, which Workspace offers. */
  fleet?: readonly SkillRef[];
  items: readonly Item[];
  /** The page around the machine's: its top bar, given the machine's actions for its action slot. */
  layout: (actions: ReactNode, content: ReactNode) => ReactElement;
  /** What the latency chart says when it has no line. */
  latencyNote: string;
  /** The outages the hub keeps, or undefined from a hub too old to keep any. */
  outages?: readonly Outage[];
  tab: MachineTab;
  /** The service the Logs tab reads, from the address. */
  unit?: string;
  uptime: number | null;
  /** The machine's load, CPU, memory, disk and network over the last day. */
  usage: MachineUsage;
}

interface HostTabProps {
  children: (host: Host) => ReactNode;
  machine: Machine;
  now: number;
}

const HostTab = ({ children, machine, now }: HostTabProps) =>
  machine.host === undefined ? (
    <NoDaemon name={machine.name} />
  ) : (
    <>
      <StaleNote machine={machine} now={now} />
      {children(machine.host)}
    </>
  );

const MachineApps = ({ machine }: { machine: Machine }) => {
  const count = appsOf(machine).length;

  return count === 0 ? null : (
    <Panel
      flush
      icon="apps"
      meta={<span className="tabular-nums">{count}</span>}
      title="Apps"
    >
      <ul>
        <AppRows machine={machine} />
      </ul>
    </Panel>
  );
};

/**
 * One machine's page: a header that stays at the top with its state, address and actions, and
 * eight tabs under it. Overview, Workspace and Activity hold what the spoke reports; Services,
 * Processes, Network, Updates and Logs hold what its devboxd reads as root, and say how to install
 * it where it sends nothing. Every tab stays in the page while another shows, so what was ticked
 * in Workspace is still there on the way back.
 */
export const MachineView = ({
  bands,
  barReadouts,
  bars,
  cloudflare = null,
  enroll = false,
  fleet = NO_SKILLS,
  held = null,
  hubKey = null,
  items,
  latency,
  latencyNote,
  latest = null,
  layout,
  machine,
  month = null,
  now,
  outages,
  tab,
  unit,
  uptime,
  usage,
}: MachineViewProps) => {
  const { compact, head, stuck } = useStuck();
  const controls = useMachineControls(machine, latest, cloudflare);
  const idBase = useId();
  const setup = useApply(machine);
  const ids = idsOf(idBase);
  const hub = daemonHubOf(enroll, hubKey);
  const [logsUnit, setLogsUnit] = useState(unit);

  if (tab === "logs" && unit !== logsUnit) {
    setLogsUnit(unit);
  }

  return layout(
    <MachineActions controls={controls} machine={machine} stuck={stuck} />,
    <>
      <MachineTop
        compactRef={compact}
        controls={controls}
        headRef={head}
        idBase={idBase}
        machine={machine}
        now={now}
        setup={setup.state}
        stuck={stuck}
        tab={tab}
        unit={logsUnit}
      />
      <TabPanel ids={ids.overview} shown={tab === "overview"}>
        <div className="-mx-(--page-x) -mt-4 grid min-[68.75rem]:grid-cols-[minmax(0,1fr)_19.75rem]">
          <div className="flex min-w-0 flex-col gap-2.5 px-(--page-x) pt-4 pb-5">
            <MachineAttention items={items} machine={machine} now={now} />
            <Summary cloudflare={cloudflare} machine={machine} now={now} />
            <div className="@container">
              <div className="grid gap-2.5 @2xl:grid-cols-[minmax(0,1fr)_17rem]">
                <Live machine={machine} />
                <Units machine={machine} />
              </div>
            </div>
            <Storage machine={machine} />
            <UsagePanel
              name={machine.name}
              now={now}
              sampled={sampled(bars)}
              usage={usage}
            />
            <UptimeFrame
              barReadouts={barReadouts}
              bars={bars}
              held={held}
              month={month}
              name={machine.name}
              now={now}
              outages={outages}
              state={machine.state}
              uptime={uptime}
            />
            <HubLatency
              bands={bands}
              label={`Latency between ${machine.name} and the hub, p50, p95 and p99, over the last 24 hours`}
              note={latencyNote}
              p50={latency.percentiles?.p50 ?? null}
              readouts={latency.readouts}
            />
            <MachineApps machine={machine} />
          </div>
          <MachineAside
            hubKey={hubKey}
            latest={latest}
            machine={machine}
            now={now}
            p50={latency.percentiles?.p50 ?? null}
          />
        </div>
      </TabPanel>
      <TabPanel ids={ids.services} shown={tab === "services"}>
        <HostTab machine={machine} now={now}>
          {(host) => (
            <SystemServices host={host} hub={hub} machine={machine} now={now} />
          )}
        </HostTab>
      </TabPanel>
      <TabPanel ids={ids.processes} shown={tab === "processes"}>
        <HostTab machine={machine} now={now}>
          {(host) => (
            <Processes
              cores={machine.vitals?.cores ?? null}
              host={host}
              name={machine.name}
            />
          )}
        </HostTab>
      </TabPanel>
      <TabPanel ids={ids.network} shown={tab === "network"}>
        <HostTab machine={machine} now={now}>
          {(host) => <Ports host={host} name={machine.name} />}
        </HostTab>
      </TabPanel>
      <TabPanel ids={ids.updates} shown={tab === "updates"}>
        <HostTab machine={machine} now={now}>
          {(host) => (
            <Updates host={host} hub={hub} machine={machine} now={now} />
          )}
        </HostTab>
      </TabPanel>
      <TabPanel ids={ids.logs} shown={tab === "logs"}>
        <HostTab machine={machine} now={now}>
          {(host) => (
            <Journal host={host} hub={hub} machine={machine} unit={logsUnit} />
          )}
        </HostTab>
      </TabPanel>
      <TabPanel ids={ids.workspace} shown={tab === "workspace"}>
        <SetupSection
          fleet={fleet}
          hubKey={hubKey}
          machine={machine}
          setup={setup}
        />
        <RemoveMachine enroll={enroll} hubKey={hubKey} machine={machine} />
      </TabPanel>
      <TabPanel ids={ids.activity} shown={tab === "activity"}>
        {machine.runs === null ? (
          <NoRuns machine={machine} />
        ) : (
          <Activity name={machine.name} now={now} runs={machine.runs} />
        )}
        <BoardSection
          key={machine.name}
          machine={machine}
          now={now}
          shown={tab === "activity"}
        />
      </TabPanel>
    </>
  );
};
