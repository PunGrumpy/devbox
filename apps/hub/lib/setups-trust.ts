import { trustCommand } from "@/lib/commands";
import type { DaemonHub } from "@/lib/commands";
import { enrollToTrust } from "@/lib/enroll";
import { opsWith } from "@/lib/host";
import type { Machine } from "@/lib/machines";

/** What a machine is to trust: the hub's key, and the hub as devboxd names it, each null where unknown. */
export interface Trust {
  readonly hub: DaemonHub | null;
  readonly hubKey: string | null;
}

/**
 * The command that has `machine` take from this hub, or null where the page cannot write it whole.
 * Where devboxd carries the machine, root there runs it, and it names the user whose workspace it is.
 */
export const trustLine = (
  machine: Pick<Machine, "host" | "name" | "workspace">,
  { hub, hubKey }: Trust
) => {
  if (machine.host === undefined) {
    return hubKey === null || hubKey === "" ? null : trustCommand(hubKey);
  }

  return machine.workspace === undefined
    ? null
    : enrollToTrust(hub, machine, opsWith(machine, []));
};
