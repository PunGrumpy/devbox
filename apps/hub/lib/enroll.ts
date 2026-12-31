import { enrollCommand } from "@/lib/commands";
import type { DaemonHub, Enrolled } from "@/lib/commands";

const WORKSPACE_OP = "workspace";

/**
 * What makes a machine that devboxd carries trust this hub: `enroll` again with the `ops` it allows
 * now, and the one that lets the hub change what its user has. `devbox up` leaves its own flags for
 * a hub out there and says so, so the command for a spoke changes nothing.
 */
export const enrollToTrust = (
  hub: DaemonHub | null,
  machine: Enrolled,
  ops: readonly string[]
) =>
  enrollCommand(
    hub,
    machine,
    machine.workspace === undefined || ops.includes(WORKSPACE_OP)
      ? ops
      : [...ops, WORKSPACE_OP]
  );
