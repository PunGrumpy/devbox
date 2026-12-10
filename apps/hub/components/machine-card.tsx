"use client";

import type { PropsWithChildren } from "react";

import {
  ActionMenu,
  ActionNotice,
  UntrustedNote,
  useMachineAction,
} from "@/components/actions";
import { AppMarks } from "@/components/apps";
import { SystemBadge } from "@/components/brand";
import { CopyLink } from "@/components/copy";
import { CardDays } from "@/components/days";
import { MissingBadge } from "@/components/drift";
import { Badge } from "@/components/frame";
import { KindIcon } from "@/components/icons";
import { Latency } from "@/components/latency";
import type { LatencyProps } from "@/components/latency";
import { PageLink } from "@/components/page-link";
import { Clipped } from "@/components/popover";
import { Meters } from "@/components/vitals";
import { eligibleActions } from "@/lib/actions";
import { linkSentence, STATE_LABEL, t3Sentence } from "@/lib/machines";
import type { BarState, Cloudflare, Machine } from "@/lib/machines";
import type { Readout } from "@/lib/readout";
import { hrefOf } from "@/lib/route";
import { anchorOf } from "@/lib/search";
import type { Uptime } from "@/lib/uptime";
import { needsUpdate } from "@/lib/version";

/** Where the machine answers on the tailnet, with its name to copy. */
export const Address = ({ machine }: { machine: Machine }) => {
  if (machine.tailscale) {
    return (
      <>
        <CopyLink text={machine.tailscale.dns} /> at {machine.tailscale.ip}.
      </>
    );
  }

  const [url] = machine.t3?.link?.urls ?? [];

  return url === undefined ? "Not on the tailnet." : `Reached at ${url}.`;
};

/** Where the machine answers on the internet, to copy, once this hub published it. */
export const PublicAt = ({
  cloudflare,
  machine,
}: {
  cloudflare: Cloudflare | null;
  machine: Machine;
}) => {
  const url = cloudflare === null ? null : (machine.tunnel?.url ?? null);

  return url === null ? null : (
    <>
      {" "}
      Public at{" "}
      <span className="[&_button]:inline [&_button]:text-left [&_button]:break-all">
        <CopyLink text={url} />
      </span>
      .
    </>
  );
};

export interface MachineDetailProps {
  /** What each bar's popover says, in the order of `bars`. */
  barReadouts: readonly Readout[];
  bars: readonly BarState[];
  cloudflare?: Cloudflare | null;
  day: string;
  /** How long the machine has been in its state, such as `12d`, or null when the hub cannot say. */
  held?: string | null;
  hubKey?: string | null;
  latency: LatencyProps;
  latest?: string | null;
  machine: Machine;
  /** Its last 30 days, or null from a hub too old to say since when it watched the machine. */
  month?: Uptime | null;
  now: number;
}

type MachineControls = ReturnType<typeof useMachineControls>;

export const useMachineControls = (
  machine: Machine,
  latest: string | null,
  cloudflare: Cloudflare | null
) => ({
  action: useMachineAction(machine.name, cloudflare?.zone ?? null),
  actions: eligibleActions(machine, latest, cloudflare),
});

interface MachineHeadProps extends PropsWithChildren {
  controls: MachineControls;
  machine: Machine;
}

export const MachineHead = ({
  children,
  controls: { action, actions },
  machine,
}: MachineHeadProps) => {
  const url = machine.t3?.url ?? null;

  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
      <span className="relative shrink-0">
        <KindIcon kind={machine.kind} state={machine.state} />
        <SystemBadge machine={machine} />
      </span>
      <div className="min-w-0 flex-[1_1_9rem] @md:flex-[1_1_13rem]">
        {children}
      </div>
      <div className="flex shrink-0 items-center gap-2">
        <ActionMenu actions={actions} control={action} />
        {url === null ? (
          <Badge>{STATE_LABEL[machine.state]}</Badge>
        ) : (
          <a
            className="bg-ink text-nav text-paper press shrink-0 rounded-full px-4 py-1.5 hover:opacity-80"
            href={url}
            rel="noreferrer"
            target="_blank"
          >
            Open T3 Code
          </a>
        )}
      </div>
    </div>
  );
};

export const MachineNotice = ({
  controls: { action, actions },
}: {
  controls: MachineControls;
}) => <ActionNotice control={action} eligible={actions} />;

type MachineNoteProps = Required<
  Pick<MachineDetailProps, "cloudflare" | "day" | "hubKey" | "latest">
> &
  Pick<MachineDetailProps, "machine" | "now">;

export const MachineNote = ({
  cloudflare,
  day,
  hubKey,
  latest,
  machine,
  now,
}: MachineNoteProps) => (
  <>
    <Address machine={machine} /> {linkSentence(machine.t3?.link ?? null, now)}
    {day === "" ? null : ` ${day}`}
    <PublicAt cloudflare={cloudflare} machine={machine} />
    <UntrustedNote
      hubKey={hubKey}
      name={machine.name}
      show={needsUpdate(machine, latest) && machine.spoke === "untrusted"}
    />
  </>
);

export const MachineDetail = ({
  cloudflare = null,
  day,
  hubKey = null,
  latency,
  latest = null,
  machine,
  month = null,
  now,
}: MachineDetailProps) => {
  const controls = useMachineControls(machine, latest, cloudflare);

  return (
    <>
      <div className="edge rounded-panel @container mt-4 p-4">
        <MachineHead controls={controls} machine={machine}>
          <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
            <PageLink
              className="hover:text-soft max-w-full min-w-0 transition-[color] duration-(--speed-quick)"
              href={hrefOf({
                kind: "machine",
                name: machine.name,
                tab: "overview",
              })}
            >
              <Clipped>{machine.name}</Clipped>
            </PageLink>
            {machine.here ? <Badge>this machine</Badge> : null}
            <MissingBadge machine={machine} />
            <AppMarks machine={machine} />
          </div>
          <Clipped className="text-nav text-muted mt-0.5">
            {t3Sentence(machine, now)}
          </Clipped>
        </MachineHead>
        <CardDays month={month} name={machine.name} />
        <Latency {...latency} />
        <Meters vitals={machine.vitals} />
        <MachineNotice controls={controls} />
      </div>
      <p className="text-nav text-soft mt-4">
        <MachineNote
          cloudflare={cloudflare}
          day={day}
          hubKey={hubKey}
          latest={latest}
          machine={machine}
          now={now}
        />
      </p>
    </>
  );
};

export const MachineCard = (props: MachineDetailProps) => (
  <li className="scroll-mt-10" id={anchorOf(props.machine.name)}>
    <MachineDetail {...props} />
  </li>
);
