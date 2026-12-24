"use client";

import { useState, useSyncExternalStore } from "react";

import {
  ActionButton,
  ActionNotice,
  useMachineAction,
} from "@/components/actions";
import { CopyLink } from "@/components/copy";
import { CardFoot, Panel } from "@/components/frame";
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
 * Taking a machine off the hub, in a framed panel of its own at the foot of its Workspace tab. A leave the machine does not take,
 * on a hub on Cloudflare, offers to forget it on the hub alone, with what to run on the machine.
 */
export const RemoveMachine = ({
  enroll,
  hubKey,
  machine,
}: RemoveMachineProps) => {
  const control = useMachineAction(machine.name);
  const { state } = control;
  const [refused, setRefused] = useState(false);

  if (
    state?.phase === "done" &&
    state.action === "remove" &&
    refused === state.ok
  ) {
    setRefused(!state.ok);
  }

  const origin = useSyncExternalStore(router.subscribe, originHere, noOrigin);
  const removal = removalOf(machine, enroll);

  if (removal === null) {
    return null;
  }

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
    <Panel
      foot={
        offered.length === 0 ? undefined : (
          <CardFoot>
            {offered.map((action) => (
              <ActionButton action={action} control={control} key={action} />
            ))}
          </CardFoot>
        )
      }
      title="Remove this machine"
    >
      <>
        <p className="text-muted max-w-(--measure) text-sm leading-normal">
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
        <ActionNotice
          control={control}
          eligible={["remove", "forget"]}
          showLog={false}
        />
      </>
    </Panel>
  );
};
