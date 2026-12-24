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
import { BoardSection } from "@/components/board";
import { SystemMark } from "@/components/brand";
import { PILL, StateText } from "@/components/frame";
import {
  NoDaemon,
  Ports,
  Processes,
  StaleNote,
  Updates,
} from "@/components/host";
import { DownIcon, LiveIcon } from "@/components/icons";
import { Journal } from "@/components/journal";
import { TabRow } from "@/components/list";
import { MachineNotice, useMachineControls } from "@/components/machine-card";
import type { MachineDetailProps } from "@/components/machine-card";
import { RunMark, SeverityMark, StateMark } from "@/components/mark";
import { MachineOverview } from "@/components/overview";
import { Clipped } from "@/components/popover";
import { RemoveMachine } from "@/components/remove";
import { Services as SystemServices } from "@/components/services";
import { SetupSection, useApply } from "@/components/setup";
import { newestRun } from "@/lib/activity";
import type { Item } from "@/lib/attention";
import { missingCount } from "@/lib/drift";
import { countWords, daemonHubOf, glanceOf } from "@/lib/host";
import { upFor } from "@/lib/machines";
import type { Host, Machine, Outage } from "@/lib/machines";
import { hrefOf, MACHINE_TABS, router, tabAfter } from "@/lib/route";
import type { MachineTab, Route } from "@/lib/route";
import { applyMark } from "@/lib/setup";
import type { SetupState } from "@/lib/setup";
import type { SkillRef } from "@/lib/skills";
import { whatItIs } from "@/lib/summary";
import type { MachineUsage } from "@/lib/usage";

const COMPACT_PX = 56;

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
      className={PILL}
      href={url}
      inert={away}
      rel="noreferrer"
      target="_blank"
    >
      <span>
        Open
        <span className={short ? "sr-only" : "max-side:sr-only"}> T3 Code</span>
      </span>
    </a>
  );

const STATE_PILL =
  "text-muted inline-flex h-6 shrink-0 items-center gap-2 rounded-full text-sm whitespace-nowrap";

const StateBadge = ({ machine, now }: { machine: Machine; now: number }) => {
  const up = upFor(machine, now);
  const online = machine.state === "online";

  return (
    <span className={`${STATE_PILL} bg-fg/4 px-3 ${online ? "text-fg" : ""}`}>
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
      {up === null ? null : (
        <span className="text-muted font-normal">{up}</span>
      )}
    </span>
  );
};

const SqueezedState = ({ machine, now }: { machine: Machine; now: number }) => (
  <span className="flex h-6 min-w-8 flex-[1_1_0] flex-wrap content-start overflow-hidden">
    <span className={`${STATE_PILL} bg-fg/4 w-8 justify-center`}>
      <StateMark state={machine.state} />
    </span>
    <span
      className={`${STATE_PILL} -ml-8 bg-[color-mix(in_srgb,var(--fg)_4%,var(--page))] px-3`}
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
  <header className="flex flex-col gap-3" ref={ref}>
    <div>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-3">
        <h1 className="font-heading side:text-2xl flex min-w-0 items-start gap-3 text-lg wrap-anywhere">
          <SystemMark className="h-lh w-5" machine={machine} />
          {machine.name}
        </h1>
        <StateBadge machine={machine} now={now} />
      </div>
      <p className="text-muted mt-2 text-sm leading-normal">
        {whatItIs(machine)}
      </p>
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
  said: ReadonlySet<Item["kind"]>;
  setup: SetupState;
  tab: MachineTab;
}

const Waiting = ({ said }: { said: string }) => (
  <>
    <SeverityMark severity="warning" />
    <span className="sr-only">{`, ${said}`}</span>
  </>
);

interface HostMarkProps extends Pick<TabMarkProps, "said" | "tab"> {
  host: Host;
}

const HostMark = ({ host, said, tab }: HostMarkProps) => {
  const { failed, reboot } = glanceOf(host);

  if (tab === "services" && failed.length > 0 && !said.has("failed")) {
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

  if (tab !== "updates") {
    return null;
  }

  const security = host.updates?.security ?? 0;

  const waits = [
    ...(reboot && !said.has("reboot") ? ["a reboot is required"] : []),
    ...(security === 0 ? [] : [countWords(security, "security update")]),
  ];

  return waits.length === 0 ? null : <Waiting said={waits.join(", ")} />;
};

const TabMark = ({ machine, said, setup, tab }: TabMarkProps) => {
  if ((tab === "services" || tab === "updates") && machine.host !== undefined) {
    return <HostMark host={machine.host} said={said} tab={tab} />;
  }

  if (tab === "workspace") {
    const mark = applyMark(setup);
    const count = said.has("missing") ? 0 : missingCount(machine);

    if (mark === "applying") {
      return <Going said="a change is being applied" />;
    }

    if (mark === "failed") {
      return (
        <Failed
          said={
            count === 0
              ? "the last change failed"
              : `the last change failed, ${count} missing`
          }
        />
      );
    }

    return count === 0 ? null : <Waiting said={`${count} missing`} />;
  }

  const status = tab === "activity" ? newestRun(machine)?.status : undefined;

  if (status === "failed") {
    return said.has("run") ? null : <Failed said="the last run failed" />;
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
  items: readonly Item[];
  machine: Machine;
  setup: SetupState;
  tab: MachineTab;
  unit: string | undefined;
}

const Tabs = ({ ids, items, machine, setup, tab, unit }: TabsProps) => {
  const said = new Set(tab === "overview" ? items.map(({ kind }) => kind) : []);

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
        id: ids[key].tab,
        label: TAB_LABEL[key],
        mark: <TabMark machine={machine} said={said} setup={setup} tab={key} />,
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
    className={`side:hidden bg-page absolute inset-x-0 bottom-full flex h-14 items-center gap-3 pr-4 pl-12 transition-[opacity,visibility] duration-(--speed-quick) ease-out motion-reduce:transition-none ${stuck ? "visible opacity-100" : "invisible opacity-0"}`}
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

const STOPS =
  "a[href], button:not(:disabled), input, select, summary, textarea, [tabindex='0']";

const TabPanel = ({ children, ids, shown }: PanelProps) => {
  const panel = useRef<HTMLElement>(null);
  const [empty, setEmpty] = useState(false);

  useEffect(() => {
    const look = () => {
      setEmpty(panel.current?.querySelector(STOPS) === null);
    };

    look();
    const observer = new MutationObserver(look);

    if (panel.current) {
      observer.observe(panel.current, { childList: true, subtree: true });
    }

    return () => {
      observer.disconnect();
    };
  }, []);

  return (
    <section
      aria-labelledby={ids.tab}
      className="flex flex-col gap-6 pt-2"
      hidden={!shown}
      id={ids.panel}
      ref={panel}
      role="tabpanel"
      tabIndex={empty ? 0 : undefined}
    >
      {children}
    </section>
  );
};

interface MachineTopProps {
  compactRef?: Ref<HTMLDivElement>;
  controls: Controls;
  headRef?: Ref<HTMLElement>;
  idBase: string;
  /** What needs the person on this machine, which Overview says in the tabs' place. */
  items: readonly Item[];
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
 * and a reboot the machine waits for. While Overview shows, what it says itself has no mark.
 */
export const MachineTop = ({
  compactRef,
  controls,
  headRef,
  idBase,
  items,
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
      className="side:sticky side:top-0 side:z-20 side:-mx-6 side:-mt-3 side:px-6 side:pt-3 side:bg-page max-side:contents flex flex-col gap-3"
    >
      <Header controls={controls} machine={machine} now={now} ref={headRef} />
      <div
        className="max-side:sticky max-side:top-14 max-side:z-20 max-side:-mx-4 max-side:px-4 max-side:bg-page relative"
        ref={bar}
      >
        <Compact machine={machine} now={now} ref={compactRef} stuck={stuck} />
        <Tabs
          ids={ids}
          items={items}
          machine={machine}
          setup={setup}
          tab={tab}
          unit={unit}
        />
      </div>
    </div>
  );
};

const NO_SKILLS: readonly SkillRef[] = [];

interface MachineViewProps extends MachineDetailProps {
  /** Whether this is a hub on Cloudflare, which hands out join tokens and can forget a machine. */
  enroll?: boolean;
  /** The skills the fleet's machines report, which Workspace offers. */
  fleet?: readonly SkillRef[];
  items: readonly Item[];
  /** The page around the machine's: its top bar, given the machine's actions for its action slot. */
  layout: (actions: ReactNode, content: ReactNode) => ReactElement;
  /** The outages the hub keeps, or undefined from a hub too old to keep any. */
  outages?: readonly Outage[];
  tab: MachineTab;
  /** The service the Logs tab reads, from the address. */
  unit?: string;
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
    <NoDaemon machine={machine} />
  ) : (
    <>
      <StaleNote machine={machine} now={now} />
      {children(machine.host)}
    </>
  );

/**
 * One machine's page: a header that stays at the top with its state, address and actions, and
 * eight tabs under it. Overview, Workspace and Activity hold what the spoke reports; Services,
 * Processes, Network, Updates and Logs hold what its devboxd reads as root, and say how to install
 * it where it sends nothing. Every tab stays in the page while another shows, so what was ticked
 * in Workspace is still there on the way back.
 */
export const MachineView = ({
  cloudflare = null,
  enroll = false,
  fleet = NO_SKILLS,
  hubKey = null,
  items,
  latency,
  latest = null,
  layout,
  machine,
  month = null,
  now,
  outages,
  sampled,
  tab,
  unit,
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
        items={items}
        machine={machine}
        now={now}
        setup={setup.state}
        stuck={stuck}
        tab={tab}
        unit={logsUnit}
      />
      <TabPanel ids={ids.overview} shown={tab === "overview"}>
        <MachineOverview
          cloudflare={cloudflare}
          items={items}
          latency={latency}
          machine={machine}
          month={month}
          now={now}
          outages={outages}
          sampled={sampled}
          usage={usage}
        />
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
