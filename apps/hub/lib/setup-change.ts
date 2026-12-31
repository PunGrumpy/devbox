import { newestRun } from "@/lib/activity";
import { isSettingUp } from "@/lib/drift";
import type { Machine } from "@/lib/machines";
import type { Tick } from "@/lib/recipe";
import { isT3Locked, isWorking, sameOrBothNull } from "@/lib/setup";
import type { SetupState } from "@/lib/setup";

/** What the machine had chosen before that. */
export const specBefore = ({ before, request }: SetupState) => {
  if (request.phase === "due") {
    return request.spec;
  }

  return request.phase === "idle" ? null : before;
};

/** Whether nothing here can take a thing off this machine. */
export const isLockedTick = (machine: Machine, { id }: Tick) =>
  id === "t3" && isT3Locked(machine);

/** Whether the page holds a change that the machine did not take, and that nothing carries there now. */
export const isUnsent = (state: SetupState) =>
  !isWorking(state) &&
  state.edited !== null &&
  !sameOrBothNull(state.edited, state.seen.chosen);

/** Whether what a machine works on is this page's own change, which it may still be after the run of it ended. */
export const isOwnChange = (machine: Machine, state: SetupState) =>
  isWorking(state) ||
  (isSettingUp(machine) && newestRun(machine)?.id === state.done);
