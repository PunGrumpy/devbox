import { quietReason } from "@/lib/agents";
import type { QuietReason } from "@/lib/agents";
import { lastSeen } from "@/lib/machines";
import type { Machine } from "@/lib/machines";

const QUIET = {
  offline: "Offline.",
  oldDevbox: "Its devbox is too old to say which agents run.",
  rexSilent: "Rex says nothing here.",
  rexStopped: "Rex is not running here.",
  t3Unread: "devbox cannot read T3 Code here.",
} satisfies Record<QuietReason, string>;

/** Why the hub hears of no agent on `machine`, in a few words for its place on the floor, or null where it does. */
export const quietSaid = (machine: Machine, now: number) => {
  const reason = quietReason(machine);
  const seen = lastSeen(machine, now);

  if (reason === "offline" && seen !== null) {
    return `Offline, last seen ${seen}.`;
  }

  return reason === null ? null : QUIET[reason];
};
