"use client";

import { useEffect, useId, useRef, useState } from "react";
import type { ReactElement, ReactNode, Ref } from "react";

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
import { MachineNotice, useMachineControls } from "@/components/machine-card";
import type { MachineDetailProps } from "@/components/machine-card";
import { StateMark } from "@/components/mark";
import { MachineOverview } from "@/components/overview";
import {
  Failed,
  Going,
  PageTabs,
  PageTop,
  TabPanel,
  Waiting,
} from "@/components/page-tabs";
import { Clipped } from "@/components/popover";
import { Refusal, useRemoval } from "@/components/remove";
import { Services as SystemServices } from "@/components/services";
import { SetupSection, useApply } from "@/components/setup";
import { UsersTab } from "@/components/users";
import { newestRun } from "@/lib/activity";
import type { Item } from "@/lib/attention";
import { missingCount } from "@/lib/drift";
import { countWords, daemonHubOf, glanceOf } from "@/lib/host";
import { upFor } from "@/lib/machines";
import type { Host, Machine, Outage } from "@/lib/machines";
import { MACHINE_TABS, TAB_LABEL } from "@/lib/route";
import type { MachineTab, Route } from "@/lib/route";
import { applyMark } from "@/lib/setup";
import type { SetupState } from "@/lib/setup";
import { shareChoices } from "@/lib/share-menu";
import type { SkillRef } from "@/lib/skills";
import { whatItIs } from "@/lib/summary";
import type { MachineUsage } from "@/lib/usage";

const COMPACT_PX = 56;

type Controls = ReturnType<typeof useMachineControls>;

type Removal = ReturnType<typeof useRemoval>;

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

export const STATE_PILL =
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
  removal: Removal;
}

const Header = ({ controls, machine, now, ref, removal }: HeaderProps) => (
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
    <MachineNotice
      controls={{
        ...controls,
        actions:
          removal.refusal === null
            ? [...controls.actions, "remove", "forget"]
            : [...controls.actions, "forget"],
      }}
    />
    <Refusal control={controls.action} name={machine.name} removal={removal} />
  </header>
);

interface MachineActionsProps {
  controls: Controls;
  machine: Machine;
  removal: Removal;
  /** Whether the header has scrolled away and the phone's bar stands in for it with its own Open. */
  stuck: boolean;
}

/**
 * What can be done to a machine, in the top bar's action slot as ServerOS puts Deploy service: the
 * menu of actions that can run, with its removal last, then Open T3 Code. While the phone's bar
 * stands in for the header, its own Open T3 Code is the one in reach.
 */
export const MachineActions = ({
  controls: { action, actions },
  machine,
  removal: { offered, questions },
  stuck,
}: MachineActionsProps) => (
  <>
    <ActionMenu
      actions={[...actions, ...offered]}
      control={action}
      first={shareChoices(machine)}
      keepMounted
      questions={questions}
    />
    <OpenT3 away={stuck} url={machine.t3?.url ?? null} />
  </>
);

interface TabMarkProps {
  machine: Machine;
  said: ReadonlySet<Item["kind"]>;
  setup: SetupState;
  tab: MachineTab;
}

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

  if (tab === "users") {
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

interface TabsProps {
  idBase: string;
  items: readonly Item[];
  machine: Machine;
  setup: SetupState;
  tab: MachineTab;
  unit: string | undefined;
  user: string | undefined;
}

const Tabs = ({
  idBase,
  items,
  machine,
  setup,
  tab,
  unit,
  user,
}: TabsProps) => {
  const said = new Set(tab === "overview" ? items.map(({ kind }) => kind) : []);

  const routeOf = (key: MachineTab) => {
    const route = {
      kind: "machine",
      name: machine.name,
      tab: key,
    } satisfies Route;

    if (key === "logs" && unit !== undefined) {
      return { ...route, unit } satisfies Route;
    }

    return key === "users" && user !== undefined
      ? ({ ...route, user } satisfies Route)
      : route;
  };

  return (
    <PageTabs
      base={idBase}
      current={tab}
      label={machine.name}
      tabs={MACHINE_TABS.map((key) => ({
        key,
        label: TAB_LABEL[key],
        mark: <TabMark machine={machine} said={said} setup={setup} tab={key} />,
        to: routeOf(key),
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

interface MachineTopProps {
  compactRef?: Ref<HTMLDivElement>;
  controls: Controls;
  headRef?: Ref<HTMLElement>;
  idBase: string;
  /** What needs the person on this machine, which Overview says in the tabs' place. */
  items: readonly Item[];
  machine: Machine;
  now: number;
  removal: Removal;
  setup: SetupState;
  stuck: boolean;
  tab: MachineTab;
  /** The service Logs last read, which its tab goes back to. */
  unit?: string;
  /** The user Users last showed, which its tab goes back to. */
  user?: string;
}

/**
 * The top of a machine's page: its header and tab list, and on a phone the one-line bar that
 * stands in for the header once it has scrolled away (`stuck`), with its own Open T3 Code. The
 * Users tab marks how the last Apply in `setup` goes, so a change that fails while another tab
 * shows is not missed, and the Services and Updates tabs mark a failed service and a reboot the
 * machine waits for. While Overview shows, what it says itself has no mark.
 */
export const MachineTop = ({
  compactRef,
  controls,
  headRef,
  idBase,
  items,
  machine,
  now,
  removal,
  setup,
  stuck,
  tab,
  unit,
  user,
}: MachineTopProps) => (
  <PageTop
    base={idBase}
    current={tab}
    head={
      <Header
        controls={controls}
        machine={machine}
        now={now}
        ref={headRef}
        removal={removal}
      />
    }
    tabs={
      <>
        <Compact machine={machine} now={now} ref={compactRef} stuck={stuck} />
        <Tabs
          idBase={idBase}
          items={items}
          machine={machine}
          setup={setup}
          tab={tab}
          unit={unit}
          user={user}
        />
      </>
    }
  />
);

const NO_SKILLS: readonly SkillRef[] = [];

const NO_MACHINES: readonly Machine[] = [];

interface MachineViewProps extends MachineDetailProps {
  /** Whether this is a hub on Cloudflare, which hands out join tokens and can forget a machine. */
  enroll?: boolean;
  /** The skills the fleet's machines report, which Users offers. */
  fleet?: readonly SkillRef[];
  /** Every machine of the hub, which Users names where one of them has a skill too. */
  machines?: readonly Machine[];
  items: readonly Item[];
  /** The page around the machine's: its top bar, given the machine's actions for its action slot. */
  layout: (actions: ReactNode, content: ReactNode) => ReactElement;
  /** The outages the hub keeps, or undefined from a hub too old to keep any. */
  outages?: readonly Outage[];
  tab: MachineTab;
  /** The service the Logs tab reads, from the address. */
  unit?: string;
  /** The user the Users tab shows, from the address. */
  user?: string;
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
 * eight tabs under it. Overview, Users and Activity hold what the spoke reports; Services,
 * Processes, Network, Updates and Logs hold what its devboxd reads as root, and say how to install
 * it where it sends nothing. Every tab stays in the page while another shows, so what was ticked
 * in Users is still there on the way back.
 */
export const MachineView = ({
  cloudflare = null,
  enroll = false,
  fleet = NO_SKILLS,
  hubKey = null,
  items,
  latency,
  latest = null,
  latestT3os = null,
  layout,
  machine,
  machines = NO_MACHINES,
  month = null,
  now,
  outages,
  sampled,
  tab,
  unit,
  usage,
  user,
}: MachineViewProps) => {
  const { compact, head, stuck } = useStuck();
  const controls = useMachineControls(machine, latest, cloudflare);

  const removal = useRemoval({
    enroll,
    hubKey,
    machine,
    control: controls.action,
  });

  const idBase = useId();
  const setup = useApply(machine);
  const hub = daemonHubOf(enroll, hubKey);
  const [logsUnit, setLogsUnit] = useState(unit);
  const [shownUser, setShownUser] = useState(user);

  if (tab === "logs" && unit !== logsUnit) {
    setLogsUnit(unit);
  }

  if (tab === "users" && user !== shownUser) {
    setShownUser(user);
  }

  return layout(
    <MachineActions
      controls={controls}
      machine={machine}
      removal={removal}
      stuck={stuck}
    />,
    <>
      <MachineTop
        compactRef={compact}
        controls={controls}
        headRef={head}
        idBase={idBase}
        items={items}
        machine={machine}
        now={now}
        removal={removal}
        setup={setup.state}
        stuck={stuck}
        tab={tab}
        unit={logsUnit}
        user={shownUser}
      />
      <TabPanel base={idBase} current={tab} tab="overview">
        <MachineOverview
          cloudflare={cloudflare}
          enroll={enroll}
          items={items}
          latency={latency}
          latestT3os={latestT3os}
          machine={machine}
          month={month}
          now={now}
          outages={outages}
          sampled={sampled}
          usage={usage}
        />
      </TabPanel>
      <TabPanel base={idBase} current={tab} tab="users">
        <UsersTab machine={machine} now={now} user={shownUser}>
          <SetupSection
            fleet={fleet}
            hub={hub}
            hubKey={hubKey}
            machine={machine}
            machines={machines}
            now={now}
            setup={setup}
          />
        </UsersTab>
      </TabPanel>
      <TabPanel base={idBase} current={tab} tab="services">
        <HostTab machine={machine} now={now}>
          {(host) => (
            <SystemServices host={host} hub={hub} machine={machine} now={now} />
          )}
        </HostTab>
      </TabPanel>
      <TabPanel base={idBase} current={tab} tab="processes">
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
      <TabPanel base={idBase} current={tab} tab="network">
        <HostTab machine={machine} now={now}>
          {(host) => <Ports host={host} name={machine.name} />}
        </HostTab>
      </TabPanel>
      <TabPanel base={idBase} current={tab} tab="updates">
        <HostTab machine={machine} now={now}>
          {(host) => (
            <Updates host={host} hub={hub} machine={machine} now={now} />
          )}
        </HostTab>
      </TabPanel>
      <TabPanel base={idBase} current={tab} tab="logs">
        <HostTab machine={machine} now={now}>
          {(host) => (
            <Journal host={host} hub={hub} machine={machine} unit={logsUnit} />
          )}
        </HostTab>
      </TabPanel>
      <TabPanel base={idBase} current={tab} tab="activity">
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
