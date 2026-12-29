import { trustCommand } from "@/lib/actions";
import { enrollCommand, opsWith } from "@/lib/host";
import type { DaemonHub } from "@/lib/host";
import type { Machine } from "@/lib/machines";

const WORKSPACE = "workspace";

// WARNING: the command is run as root, so a name that a shell could read as more than a word gives none.
const USER = /^[a-z_][a-z0-9_-]{0,31}$/u;

/** What a machine is to trust: the hub's key, and the hub as devboxd names it, each null where unknown. */
export interface Trust {
  readonly hub: DaemonHub | null;
  readonly hubKey: string | null;
}

/**
 * The command that has `machine` take from this hub, or null where the page cannot write it whole.
 * `devbox up` leaves `--trust` out where devboxd carries the machine, so there root names the hub, the
 * ops the machine allows now, and the user whose workspace it is.
 */
export const trustLine = (
  machine: Pick<Machine, "host" | "name" | "workspace">,
  { hub, hubKey }: Trust
) => {
  const { host, name, workspace } = machine;

  if (host === undefined) {
    return hubKey === null || hubKey === "" ? null : trustCommand(hubKey);
  }

  if (workspace === undefined || !USER.test(workspace.user)) {
    return null;
  }

  const allowed = opsWith(machine, []);

  const command = enrollCommand(
    hub,
    name,
    allowed.includes(WORKSPACE) ? allowed : [...allowed, WORKSPACE]
  );

  return command === null ? null : `${command} --workspace ${workspace.user}`;
};
