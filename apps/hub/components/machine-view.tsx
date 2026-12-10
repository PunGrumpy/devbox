"use client";

import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import type { KeyboardEvent, ReactNode, Ref, RefObject, SVGProps } from "react";

import { ActionMenu, UntrustedNote } from "@/components/actions";
import { Activity } from "@/components/activity";
import { AppRows } from "@/components/apps";
import { MachineAttention } from "@/components/attention";
import { BoardSection } from "@/components/board";
import { Chip } from "@/components/brand";
import { StripChart } from "@/components/chart";
import { Live, Services, Storage, Summary } from "@/components/daemon";
import { DaysPanel } from "@/components/days";
import {
  Badge,
  Dot,
  PANEL,
  Panel,
  PRIMARY,
  Section,
  StateText,
} from "@/components/frame";
import {
  Disks,
  HostAlerts,
  HostStats,
  NoDaemon,
  Ports,
  Processes,
  StaleNote,
  Updates,
} from "@/components/host";
import {
  ActivityIcon,
  DownIcon,
  LiveIcon,
  LogsIcon,
  NetworkIcon,
  OverviewIcon,
  ProcessesIcon,
  ServicesIcon,
  UpdatesIcon,
  WorkspaceIcon,
} from "@/components/icons";
import { Journal } from "@/components/journal";
import {
  Address,
  MachineNotice,
  PublicAt,
  useMachineControls,
} from "@/components/machine-card";
import type { MachineDetailProps } from "@/components/machine-card";
import { RunMark, SeverityMark } from "@/components/mark";
import { Outages } from "@/components/outages";
import { PageLink } from "@/components/page-link";
import { ChartNote, LatencyPanel, Uptime } from "@/components/pages";
import { Clipped } from "@/components/popover";
import { RemoveMachine } from "@/components/remove";
import { Services as SystemServices } from "@/components/services";
import { SetupSection, useApply } from "@/components/setup";
import { Stats } from "@/components/stats";
import { UsagePanel } from "@/components/usage";
import { newestRun, whyNoRuns } from "@/lib/activity";
import { appsOf } from "@/lib/apps";
import type { Item } from "@/lib/attention";
import { providerBrand, systemBrand } from "@/lib/brands";
import { missingCount } from "@/lib/drift";
import { daemonHubOf, glanceOf } from "@/lib/host";
import type { latencyBands } from "@/lib/latency";
import { linkSentence, NO_HISTORY, sampled, upFor } from "@/lib/machines";
import type { Host, Machine, Outage } from "@/lib/machines";
import { hrefOf, MACHINE_TABS, router, tabAfter } from "@/lib/route";
import type { MachineTab } from "@/lib/route";
import { applyMark } from "@/lib/setup";
import type { SetupState } from "@/lib/setup";
import type { SkillRef } from "@/lib/skills";
import { summaryOf } from "@/lib/summary";
import { machineStats } from "@/lib/uptime";
import type { MachineUsage } from "@/lib/usage";
import { needsUpdate } from "@/lib/version";

const COMPACT_PX = 48;

const TAB_ICON = {
  activity: ActivityIcon,
  logs: LogsIcon,
  network: NetworkIcon,
  overview: OverviewIcon,
  processes: ProcessesIcon,
  services: ServicesIcon,
  updates: UpdatesIcon,
  workspace: WorkspaceIcon,
} satisfies Record<MachineTab, (props: SVGProps<SVGSVGElement>) => ReactNode>;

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
      <span className={short ? "sr-only" : ""}> T3 Code</span>
    </a>
  );

const STATE_PILL =
  "text-soft inline-flex shrink-0 items-center gap-1.75 rounded-full px-2.5 text-[0.8125rem] whitespace-nowrap";

const StateBadge = ({ machine, now }: { machine: Machine; now: number }) => {
  const up = upFor(machine, now);
  const online = machine.state === "online";

  return (
    <span
      className={`${STATE_PILL} bg-wash h-6 font-medium ${online ? "text-ink" : ""}`}
    >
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

const HostChips = ({ machine }: { machine: Machine }) => {
  const provider = providerBrand(machine.host?.hardware);
  const system = systemBrand(machine);

  return (
    <>
      {provider === null ? null : <Chip brand={provider} said="Runs on" />}
      {system === null ? null : <Chip brand={system} said="Runs" />}
    </>
  );
};

const SqueezedState = ({ machine, now }: { machine: Machine; now: number }) => (
  <span className="flex h-6 min-w-6.75 flex-[1_1_0] flex-wrap content-start overflow-hidden">
    <span className={`${STATE_PILL} bg-wash h-6`}>
      <Dot state={machine.state} />
    </span>
    <span
      className={`${STATE_PILL} bg-surface -ml-6.75 h-6 shadow-[inset_0_0_0_1rem_var(--wash)]`}
    >
      <StateText machine={machine} now={now} />
    </span>
  </span>
);

interface HeaderProps {
  cloudflare: MachineDetailProps["cloudflare"];
  controls: Controls;
  machine: Machine;
  now: number;
  ref: Ref<HTMLElement> | undefined;
  stuck: boolean;
}

const Header = ({
  cloudflare = null,
  controls,
  machine,
  now,
  ref,
  stuck,
}: HeaderProps) => {
  const { action, actions } = controls;
  const url = machine.t3?.url ?? null;

  return (
    <header className="flex flex-col gap-1.5" ref={ref}>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <h1 className="side:text-2xl min-w-0 text-xl leading-[1.15] tracking-[-0.02em] wrap-anywhere">
          {machine.name}
        </h1>
        <StateBadge machine={machine} now={now} />
        <HostChips machine={machine} />
        {machine.here ? <Badge>this machine</Badge> : null}
        <div className="ml-auto flex shrink-0 items-center gap-2 empty:hidden">
          <ActionMenu actions={actions} control={action} />
          <OpenT3 away={stuck} url={url} />
        </div>
      </div>
      <p className="text-nav text-soft leading-normal">
        <Address machine={machine} />
        <PublicAt cloudflare={cloudflare} machine={machine} />
      </p>
      <MachineNotice controls={controls} />
    </header>
  );
};

const Failed = ({ said }: { said: string }) => (
  <>
    <SeverityMark severity="urgent" />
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

const inView = (box: HTMLElement, chosen: HTMLElement) => {
  const left = chosen.offsetLeft;
  const right = left + chosen.offsetWidth;

  if (left < box.scrollLeft) {
    return left;
  }

  return right > box.scrollLeft + box.clientWidth
    ? right - box.clientWidth
    : box.scrollLeft;
};

const useUnderline = (tab: MachineTab) => {
  const list = useRef<HTMLDivElement>(null);
  const line = useRef<HTMLSpanElement>(null);

  useLayoutEffect(() => {
    const place = () => {
      const chosen = list.current?.querySelector<HTMLElement>(
        `[data-tab="${tab}"]`
      );

      if (chosen && line.current) {
        line.current.style.scale = `${chosen.offsetWidth} 1`;
        line.current.style.translate = `${chosen.offsetLeft}px`;
      }

      if (chosen && list.current) {
        list.current.scrollLeft = inView(list.current, chosen);
      }
    };

    place();
    const observer = new ResizeObserver(place);

    for (const child of list.current?.children ?? []) {
      observer.observe(child);
    }

    const frame = requestAnimationFrame(() => {
      if (line.current) {
        line.current.dataset.moves = "";
      }
    });

    return () => {
      observer.disconnect();
      cancelAnimationFrame(frame);
    };
  }, [tab]);

  return { line, list };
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
}

const Tabs = ({ ids, machine, setup, tab }: TabsProps) => {
  const { line, list } = useUnderline(tab);

  const move = (event: KeyboardEvent<HTMLAnchorElement>) => {
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) {
      return;
    }

    const next = tabAfter(event.key, tab);

    if (next === null) {
      return;
    }

    event.preventDefault();
    list.current
      ?.querySelector<HTMLAnchorElement>(`[data-tab="${next}"]`)
      ?.focus();
    router.navigate(
      { kind: "machine", name: machine.name, tab: next },
      { replace: true }
    );
  };

  return (
    <div
      aria-label={machine.name}
      className="relative -mx-2.5 flex [scrollbar-width:none] gap-1 overflow-x-auto overscroll-x-contain"
      ref={list}
      role="tablist"
    >
      {MACHINE_TABS.map((key) => {
        const Icon = TAB_ICON[key];

        return (
          <PageLink
            aria-controls={ids[key].panel}
            aria-selected={key === tab}
            className="group text-soft hover:text-ink aria-selected:text-ink inline-flex shrink-0 rounded-none pt-2 pb-2.5 text-sm whitespace-nowrap transition-[color] duration-(--speed-quick)"
            data-tab={key}
            href={hrefOf({ kind: "machine", name: machine.name, tab: key })}
            id={ids[key].tab}
            key={key}
            onKeyDown={move}
            role="tab"
            tabIndex={key === tab ? 0 : -1}
          >
            <span className="group-aria-selected:bg-wash inline-flex items-center gap-1.75 rounded-lg px-2.5 py-1.5 transition-[background-color] duration-(--speed-quick)">
              <Icon className="size-4 shrink-0" />
              {TAB_LABEL[key]}
              <TabMark machine={machine} setup={setup} tab={key} />
            </span>
          </PageLink>
        );
      })}
      <span
        aria-hidden="true"
        className="bg-ink pointer-events-none absolute bottom-0 left-0 h-0.5 w-px origin-left scale-x-0 data-moves:duration-(--speed-enter) data-moves:ease-out motion-safe:data-moves:transition-[translate,scale]"
        ref={line}
      />
    </div>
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
    inert={!stuck}
    ref={ref}
    className={`side:hidden bg-surface absolute inset-x-0 bottom-full flex h-12 items-center gap-2.5 pr-14 pl-4 transition-[opacity,visibility] duration-(--speed-quick) ease-out motion-reduce:transition-none ${stuck ? "visible opacity-100" : "invisible opacity-0"}`}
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
  cloudflare: MachineDetailProps["cloudflare"];
  compactRef?: Ref<HTMLDivElement>;
  headRef?: Ref<HTMLElement>;
  idBase: string;
  latest: string | null;
  machine: Machine;
  now: number;
  setup: SetupState;
  stuck: boolean;
  tab: MachineTab;
}

/**
 * The top of a machine's page: its header and tab list, and on a phone the one-line bar that
 * stands in for the header once it has scrolled away (`stuck`). Only the copy of Open T3 Code
 * a person can see is in the Tab order and the accessibility tree. While it shows, the page keeps
 * a scroll-padding-top as tall as what stays stuck, so focus never lands under it. The Workspace tab marks how
 * the last Apply in `setup` goes, so a change that fails while another tab shows is not missed, and the
 * Services and Updates tabs mark a failed service and a reboot the machine waits for.
 */
export const MachineTop = ({
  cloudflare = null,
  compactRef,
  headRef,
  idBase,
  latest,
  machine,
  now,
  setup,
  stuck,
  tab,
}: MachineTopProps) => {
  const controls = useMachineControls(machine, latest, cloudflare);
  const ids = idsOf(idBase);
  const bar = useKeepPlace(ids[tab].panel);
  const top = useRef<HTMLDivElement>(null);

  useScrollPadding(top, bar);

  return (
    <div
      ref={top}
      className="side:sticky side:top-0 side:z-20 side:-mx-6 side:-mt-3 side:px-6 side:pt-3 side:bg-surface side:border-b side:border-rule-half max-side:contents flex flex-col gap-3"
    >
      <Header
        cloudflare={cloudflare}
        controls={controls}
        machine={machine}
        now={now}
        ref={headRef}
        stuck={stuck}
      />
      <div
        className="max-side:sticky max-side:top-12 max-side:z-20 max-side:-mx-4 max-side:px-4 max-side:bg-surface max-side:border-b max-side:border-rule-half relative"
        ref={bar}
      >
        <Compact machine={machine} now={now} ref={compactRef} stuck={stuck} />
        <Tabs ids={ids} machine={machine} setup={setup} tab={tab} />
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

const HostFirst = ({ machine, now }: { machine: Machine; now: number }) =>
  machine.host === undefined ? null : (
    <>
      <StaleNote machine={machine} now={now} />
      <HostAlerts host={machine.host} name={machine.name} />
    </>
  );

const HostGlance = ({ machine, now }: { machine: Machine; now: number }) =>
  machine.host === undefined ? null : (
    <HostStats host={machine.host} machine={machine} now={now} />
  );

const DiskPanel = ({ machine }: { machine: Machine }) =>
  machine.host === undefined ? (
    <Storage machine={machine} />
  ) : (
    <Disks host={machine.host} />
  );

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
  day,
  enroll = false,
  fleet = NO_SKILLS,
  held = null,
  hubKey = null,
  items,
  latency,
  latencyNote,
  latest = null,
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
  const idBase = useId();
  const setup = useApply(machine);
  const ids = idsOf(idBase);
  const hub = daemonHubOf(enroll, hubKey);

  return (
    <>
      <MachineTop
        cloudflare={cloudflare}
        compactRef={compact}
        headRef={head}
        idBase={idBase}
        latest={latest}
        machine={machine}
        now={now}
        setup={setup.state}
        stuck={stuck}
        tab={tab}
      />
      <TabPanel ids={ids.overview} shown={tab === "overview"}>
        <MachineAttention items={items} machine={machine} now={now} />
        <HostFirst machine={machine} now={now} />
        <p className="text-soft text-nav max-w-(--measure) leading-normal">
          {linkSentence(machine.t3?.link ?? null, now)}
          {day === "" ? null : ` ${day}`}
          <UntrustedNote
            hubKey={hubKey}
            name={machine.name}
            show={needsUpdate(machine, latest) && machine.spoke === "untrusted"}
          />
        </p>
        <Stats
          label={`${machine.name} at a glance`}
          stats={machineStats(
            { held, machine, month },
            latency.percentiles?.p50 ?? null
          )}
        />
        <HostGlance machine={machine} now={now} />
        <DaysPanel month={month} name={machine.name} />
        <Outages machine={machine.name} now={now} outages={outages} />
        <Summary
          rows={summaryOf(machine, now, latency.percentiles?.p50 ?? null)}
        />
        <div className="side:grid-cols-3 grid gap-4">
          <div className="side:col-span-2 grid min-w-0">
            <Live machine={machine} />
          </div>
          <Services machine={machine} />
        </div>
        <DiskPanel machine={machine} />
        <UsagePanel
          name={machine.name}
          now={now}
          sampled={sampled(bars)}
          usage={usage}
        />
        <div className="side:grid-cols-2 grid gap-4">
          <Panel aside={<Uptime uptime={uptime} />} title="State">
            {sampled(bars) ? (
              <StripChart
                bars={bars}
                label={`State of ${machine.name} over the last 24 hours`}
                readouts={barReadouts}
              />
            ) : (
              <ChartNote>{NO_HISTORY}</ChartNote>
            )}
          </Panel>
          <LatencyPanel
            bands={bands}
            label={`Latency between ${machine.name} and the hub, p50, p95 and p99, over the last 24 hours`}
            note={latencyNote}
            readouts={latency.readouts}
          />
        </div>
        {appsOf(machine).length === 0 ? null : (
          <Section title="Apps">
            <ul className={PANEL}>
              <AppRows machine={machine} />
            </ul>
          </Section>
        )}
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
            <Journal host={host} hub={hub} machine={machine} unit={unit} />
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
          <section className={`${PANEL} p-4`}>
            <p className="text-nav text-soft max-w-(--measure)">
              {whyNoRuns(machine)}
            </p>
          </section>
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
