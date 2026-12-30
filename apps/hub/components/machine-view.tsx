"use client";

import { useLayoutEffect } from "react";
import type { PropsWithChildren, ReactElement, ReactNode } from "react";

import { ActionMenu } from "@/components/actions";
import { Activity, NoRuns } from "@/components/activity";
import { BoardSection } from "@/components/board";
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
import { MachineOverview } from "@/components/overview";
import { PlacePanel, PlaceTop } from "@/components/place-top";
import { Refusal, useRemoval } from "@/components/remove";
import { Services as SystemServices } from "@/components/services";
import { SetupSection, useApply } from "@/components/setup";
import { UsersTab } from "@/components/users";
import { applyingStore } from "@/lib/applying";
import type { Item } from "@/lib/attention";
import { daemonHubOf } from "@/lib/host";
import { upFor } from "@/lib/machines";
import type { Host, Machine, Outage } from "@/lib/machines";
import { TAB_LABEL } from "@/lib/route";
import type { MachineTab } from "@/lib/route";
import { applyMark } from "@/lib/setup";
import { shareChoices } from "@/lib/share-menu";
import type { SkillRef } from "@/lib/skills";
import { whatItIs } from "@/lib/summary";
import type { MachineUsage } from "@/lib/usage";

type Controls = ReturnType<typeof useMachineControls>;

type Removal = ReturnType<typeof useRemoval>;

const OpenT3 = ({ url }: { url: string | null }) =>
  url === null ? null : (
    <a className={PILL} href={url} rel="noreferrer" target="_blank">
      <span>
        Open<span className="max-side:sr-only"> T3 Code</span>
      </span>
    </a>
  );

const MachineState = ({ machine, now }: { machine: Machine; now: number }) => {
  const up = upFor(machine, now);
  const online = machine.state === "online";

  return (
    <>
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
      {up === null ? null : <span className="text-muted">{up}</span>}
    </>
  );
};

interface MachineActionsProps {
  controls: Controls;
  machine: Machine;
  removal: Removal;
}

/**
 * What can be done to a machine, in the top bar's action slot as ServerOS puts Deploy service: the
 * menu of actions that can run, with its removal last, then Open T3 Code.
 */
export const MachineActions = ({
  controls: { action, actions },
  machine,
  removal: { offered, questions },
}: MachineActionsProps) => (
  <>
    <ActionMenu
      actions={[...actions, ...offered]}
      control={action}
      first={shareChoices(machine)}
      keepMounted
      questions={questions}
    />
    <OpenT3 url={machine.t3?.url ?? null} />
  </>
);

interface MachineTopProps extends MachineActionsProps {
  now: number;
  tab: MachineTab;
}

/** The bar over a machine's places: how it stands, what it is, and what the last act on it answers. */
export const MachineTop = ({
  controls,
  machine,
  now,
  removal,
  tab,
}: MachineTopProps) => (
  <PlaceTop
    about={whatItIs(machine)}
    current={tab}
    state={<MachineState machine={machine} now={now} />}
  >
    <div className="side:px-6 side:py-3 empty:hidden">
      <MachineNotice
        controls={{
          ...controls,
          actions:
            removal.refusal === null
              ? [...controls.actions, "remove", "forget"]
              : [...controls.actions, "forget"],
        }}
      />
      <Refusal
        control={controls.action}
        name={machine.name}
        removal={removal}
      />
    </div>
  </PlaceTop>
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
  /** The service that Logs reads, from the address or the last one picked. */
  unit?: string;
  /** The user that Users shows, from the address or the last one picked. */
  user?: string;
  /** The machine's load, CPU, memory, disk and network over the last day. */
  usage: MachineUsage;
}

interface PlaceProps extends PropsWithChildren {
  current: MachineTab;
  place: MachineTab;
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

const Place = ({ children, current, place }: PlaceProps) => (
  <PlacePanel current={current} label={TAB_LABEL[place]} place={place}>
    {children}
  </PlacePanel>
);

/**
 * One machine's page: a bar with how it stands, and eight places under it. Overview, Users and Activity hold what the spoke reports; Services,
 * Processes, Network, Updates and Logs hold what its devboxd reads as root, and say how to install
 * it where it sends nothing. Every place stays in the page while another shows, so what was ticked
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
  const controls = useMachineControls(machine, latest, cloudflare);

  const removal = useRemoval({
    enroll,
    hubKey,
    machine,
    control: controls.action,
  });

  const setup = useApply(machine);
  const hub = daemonHubOf(enroll, hubKey);
  const mark = applyMark(setup.state);
  const { name } = machine;

  useLayoutEffect(() => {
    applyingStore.note(name, mark);
  }, [mark, name]);

  useLayoutEffect(
    () => () => {
      applyingStore.note(name, null);
    },
    [name]
  );

  return layout(
    <MachineActions controls={controls} machine={machine} removal={removal} />,
    <>
      <MachineTop
        controls={controls}
        machine={machine}
        now={now}
        removal={removal}
        tab={tab}
      />
      <Place current={tab} place="overview">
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
      </Place>
      <Place current={tab} place="users">
        <UsersTab machine={machine} now={now} user={user}>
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
      </Place>
      <Place current={tab} place="services">
        <HostTab machine={machine} now={now}>
          {(host) => (
            <SystemServices host={host} hub={hub} machine={machine} now={now} />
          )}
        </HostTab>
      </Place>
      <Place current={tab} place="processes">
        <HostTab machine={machine} now={now}>
          {(host) => (
            <Processes
              cores={machine.vitals?.cores ?? null}
              host={host}
              name={machine.name}
            />
          )}
        </HostTab>
      </Place>
      <Place current={tab} place="network">
        <HostTab machine={machine} now={now}>
          {(host) => <Ports host={host} name={machine.name} />}
        </HostTab>
      </Place>
      <Place current={tab} place="updates">
        <HostTab machine={machine} now={now}>
          {(host) => (
            <Updates host={host} hub={hub} machine={machine} now={now} />
          )}
        </HostTab>
      </Place>
      <Place current={tab} place="logs">
        <HostTab machine={machine} now={now}>
          {(host) => (
            <Journal host={host} hub={hub} machine={machine} unit={unit} />
          )}
        </HostTab>
      </Place>
      <Place current={tab} place="activity">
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
      </Place>
    </>
  );
};
