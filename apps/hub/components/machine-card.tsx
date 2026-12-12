"use client";

import { ActionNotice, useMachineAction } from "@/components/actions";
import type { LatencyProps } from "@/components/latency";
import { eligibleActions } from "@/lib/actions";
import type { BarState, Cloudflare, Machine } from "@/lib/machines";
import type { Readout } from "@/lib/readout";
import type { Uptime } from "@/lib/uptime";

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

export type Day = Omit<MachineDetailProps, "machine" | "now">;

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
