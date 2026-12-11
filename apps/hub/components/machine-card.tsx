"use client";

import { ActionNotice, useMachineAction } from "@/components/actions";
import { CopyLink } from "@/components/copy";
import type { LatencyProps } from "@/components/latency";
import { eligibleActions } from "@/lib/actions";
import type { BarState, Cloudflare, Machine } from "@/lib/machines";
import type { Readout } from "@/lib/readout";
import type { Uptime } from "@/lib/uptime";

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

export const MachineNotice = ({
  controls: { action, actions },
}: {
  controls: MachineControls;
}) => <ActionNotice control={action} eligible={actions} />;
