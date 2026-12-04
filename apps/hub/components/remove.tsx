"use client";

import { useSyncExternalStore } from "react";

import {
  ActionButton,
  ActionNotice,
  useMachineAction,
} from "@/components/actions";
import { CopyLink } from "@/components/copy";
import { PANEL } from "@/components/frame";
import { leaveCommand, removalOf, removalSentence } from "@/lib/actions";
import type { MachineAction } from "@/lib/actions";
import type { Machine } from "@/lib/machines";
import { router } from "@/lib/route";

const originHere = () => window.location.origin;

const noOrigin = () => null;

interface RemoveMachineProps {
  enroll: boolean;
  hubKey: string | null;
  machine: Machine;
}

/**
 * Taking a machine off the hub, at the foot of its Setup tab. A leave the machine does not take,
 * on a hub on Cloudflare, offers to forget it on the hub alone, with what to run on the machine.
 */
export const RemoveMachine = ({
  enroll,
  hubKey,
  machine,
}: RemoveMachineProps) => {
  const { handleCancel, handleConfirm, handleTrigger, state } =
    useMachineAction(machine.name);

  const origin = useSyncExternalStore(router.subscribe, originHere, noOrigin);
  const removal = removalOf(machine, enroll);

  if (removal === null) {
    return null;
  }

  const refused =
    state?.phase === "done" && state.action === "remove" && !state.ok;

  const offered: MachineAction[] = [];

  if (removal === "remove") {
    offered.push("remove");
  }

  if (removal === "forget" || (refused && enroll)) {
    offered.push("forget");
  }

  const command =
    hubKey === null || hubKey === "" || removal === "unpublish"
      ? null
      : leaveCommand(hubKey, enroll ? origin : null);

  const showCommand = removal === "command" || removal === "forget" || refused;

  return (
    <>
      <h2 className="text-heading pt-4">Remove from hub</h2>
      <section className={`${PANEL} p-4`}>
        <p className="text-nav text-soft max-w-(--measure) leading-normal">
          {removalSentence(removal, machine.name)}
          {showCommand && command !== null ? (
            <>
              {" "}
              <span className="[&_button]:inline [&_button]:text-left [&_button]:break-all">
                <CopyLink text={command} />
              </span>
            </>
          ) : null}
        </p>
        {offered.length === 0 ? null : (
          <div className="mt-3 flex flex-wrap items-center gap-2">
            {offered.map((action) => (
              <ActionButton
                action={action}
                key={action}
                onTrigger={handleTrigger}
                state={state}
              />
            ))}
          </div>
        )}
        <ActionNotice
          eligible={["remove", "forget"]}
          name={machine.name}
          onCancel={handleCancel}
          onConfirm={handleConfirm}
          showLog={false}
          state={state}
          zone={null}
        />
      </section>
    </>
  );
};
