"use client";

import type { PropsWithChildren } from "react";

import {
  ActionButton,
  ActionNotice,
  UntrustedNote,
  useMachineAction,
} from "@/components/actions";
import { AppChips } from "@/components/apps";
import { CopyLink } from "@/components/copy";
import { MissingBadge } from "@/components/drift";
import { Badge } from "@/components/frame";
import { KindIcon } from "@/components/icons";
import { Latency } from "@/components/latency";
import type { LatencyProps } from "@/components/latency";
import { PageLink } from "@/components/page-link";
import { ChartPeek, Clipped } from "@/components/popover";
import { Strip } from "@/components/strip";
import { Meters } from "@/components/vitals";
import { eligibleActions } from "@/lib/actions";
import { linkSentence, STATE_LABEL, t3Sentence } from "@/lib/machines";
import type { BarState, Cloudflare, Machine } from "@/lib/machines";
import type { Readout } from "@/lib/readout";
import { hrefOf } from "@/lib/route";
import { anchorOf } from "@/lib/search";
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
  hubKey?: string | null;
  latency: LatencyProps;
  latest?: string | null;
  machine: Machine;
  now: number;
}

type MachineControls = ReturnType<typeof useMachineControls>;

export const useMachineControls = (
  machine: Machine,
  latest: string | null,
  cloudflare: Cloudflare | null
) => ({
  action: useMachineAction(machine.name),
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
      <KindIcon kind={machine.kind} state={machine.state} />
      <div className="min-w-0 flex-[1_1_9rem] @md:flex-[1_1_13rem]">
        {children}
      </div>
      <div className="flex max-w-full min-w-0 flex-wrap items-center gap-2">
        {actions.map((kind) => (
          <ActionButton
            action={kind}
            key={kind}
            onTrigger={action.handleTrigger}
            state={action.state}
          />
        ))}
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

interface MachineNoticeProps {
  cloudflare: Cloudflare | null;
  controls: MachineControls;
  name: string;
}

export const MachineNotice = ({
  cloudflare,
  controls: { action, actions },
  name,
}: MachineNoticeProps) => (
  <ActionNotice
    eligible={actions}
    name={name}
    onCancel={action.handleCancel}
    onConfirm={action.handleConfirm}
    state={action.state}
    zone={cloudflare?.zone ?? null}
  />
);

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
  barReadouts,
  bars,
  cloudflare = null,
  day,
  hubKey = null,
  latency,
  latest = null,
  machine,
  now,
}: MachineDetailProps) => {
  const controls = useMachineControls(machine, latest, cloudflare);

  return (
    <>
      <div className="edge squircle rounded-card @container mt-4 p-4">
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
            <AppChips className="flex-wrap" machine={machine} />
          </div>
          <Clipped className="text-nav text-muted mt-0.5">
            {t3Sentence(machine, now)}
          </Clipped>
        </MachineHead>
        <ChartPeek
          className="mt-4 rounded-sm"
          focusable={false}
          label="State over the last 24 hours"
          readouts={barReadouts}
        >
          {(shown) => <Strip bars={bars} shown={shown} />}
        </ChartPeek>
        <Latency {...latency} />
        <Meters vitals={machine.vitals} />
        <MachineNotice
          cloudflare={cloudflare}
          controls={controls}
          name={machine.name}
        />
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
