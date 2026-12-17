"use client";

import { ActionNotice, useMachineAction } from "@/components/actions";
import { eligibleActions } from "@/lib/actions";
import type { Cloudflare, Machine } from "@/lib/machines";
import type { LatencyDay } from "@/lib/readings";
import type { Uptime } from "@/lib/uptime";

export interface MachineDetailProps {
  cloudflare?: Cloudflare | null;
  hubKey?: string | null;
  latency: LatencyDay;
  latest?: string | null;
  machine: Machine;
  /** Its last 30 days, or null from a hub too old to say since when it watched the machine. */
  month?: Uptime | null;
  now: number;
  /** Whether the hub has samples of the machine at all. */
  sampled: boolean;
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
