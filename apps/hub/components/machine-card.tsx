"use client";

import {
  ActionMenu,
  ActionNotice,
  useMachineAction,
} from "@/components/actions";
import { eligibleActions } from "@/lib/actions";
import type { MachineAction } from "@/lib/actions";
import type { Cloudflare, Machine } from "@/lib/machines";
import type { LatencyDay } from "@/lib/readings";
import { may } from "@/lib/roles";
import { router } from "@/lib/route";
import type { MachineTab } from "@/lib/route";
import { shareChoices } from "@/lib/share-menu";
import type { Uptime } from "@/lib/uptime";

export interface MachineDetailProps {
  cloudflare?: Cloudflare | null;
  hubKey?: string | null;
  latency: LatencyDay;
  latest?: string | null;
  /** The newest t3os, or null while the hub does not know it. */
  latestT3os?: string | null;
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

interface RowMenuProps {
  controls: MachineControls;
  machine: Machine;
  /** An action the row has a button of its own for. */
  shown?: MachineAction | null;
  tabIndex?: number;
}

const LEADS = [
  { label: "View services", tab: "services" },
  { label: "View logs", tab: "logs" },
] as const satisfies readonly { label: string; tab: MachineTab }[];

/**
 * Everything a row can do to the machine it names, at the row's end: T3 Code first, then what its
 * devboxd reports, then its actions.
 */
export const MachineRowMenu = ({
  controls: { action, actions },
  machine,
  shown = null,
  tabIndex,
}: RowMenuProps) => {
  const { host, name, role, t3 } = machine;
  const url = t3?.url ?? null;

  return (
    <ActionMenu
      actions={actions.filter((each) => each !== shown)}
      control={action}
      first={[
        ...(url === null
          ? []
          : [
              {
                key: "open",
                label: "Open T3 Code",
                onSelect: () => {
                  window.open(url, "_blank", "noopener,noreferrer");
                },
              },
            ]),
        ...LEADS.flatMap(({ label, tab }) =>
          host === undefined || (tab === "logs" && !may(role, "journal"))
            ? []
            : [
                {
                  label,
                  key: tab,
                  onSelect: () => {
                    router.navigate({ name, tab, kind: "machine" });
                  },
                },
              ]
        ),
        ...shareChoices(machine),
      ]}
      tabIndex={tabIndex}
    />
  );
};

/** What became of what a row asked its machine for, under that row. Its log is on the machine's page. */
export const MachineRowNotice = ({
  controls: { action, actions },
}: Pick<RowMenuProps, "controls">) => (
  <ActionNotice control={action} eligible={actions} showLog={false} />
);
