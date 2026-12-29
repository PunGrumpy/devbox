"use client";

import { useState } from "react";

import { ActionButton, RunOn } from "@/components/actions";
import type { MachineActionControl, Question } from "@/components/actions";
import { useOrigin } from "@/components/origin";
import { removalOf, removalWords } from "@/lib/actions";
import type { MachineAction } from "@/lib/actions";
import { leaveCommand } from "@/lib/commands";
import type { Machine } from "@/lib/machines";

interface RemovalProps {
  control: MachineActionControl;
  enroll: boolean;
  hubKey: string | null;
  machine: Machine;
}

/**
 * How a machine comes off the hub, from the menu of its other actions. `offered` is the action that
 * menu lists last, and `questions` what it asks first, or what is left to do elsewhere where the hub
 * can do nothing. `refusal` is why the machine did not take the last leave, until it is asked again.
 */
export const useRemoval = ({
  control: { state },
  enroll,
  hubKey,
  machine,
}: RemovalProps) => {
  const [refusal, setRefusal] = useState<string | null>(null);
  const origin = useOrigin();
  const kind = removalOf(machine, enroll);

  if (state?.action === "remove" && state.phase !== "confirming") {
    const said = state.phase === "done" && !state.ok ? state.message : null;

    if (said !== refusal) {
      setRefusal(said);
    }
  }

  const command =
    hubKey === null || hubKey === ""
      ? null
      : leaveCommand(hubKey, enroll ? origin : null);

  const forget = {
    command,
    words: removalWords("forget", machine.name),
  } satisfies Question;

  const offered: MachineAction[] = [];
  const questions: Partial<Record<MachineAction, Question>> = { forget };

  if (kind === "forget") {
    offered.push("forget");
  } else if (kind !== null && (kind !== "command" || command !== null)) {
    offered.push("remove");
    questions.remove = {
      command: kind === "command" ? command : null,
      isNotice: kind !== "remove",
      words: removalWords(kind, machine.name),
    };
  }

  return {
    command,
    offered,
    questions,
    canForget: enroll,
    refusal: kind === "remove" ? refusal : null,
  };
};

interface RefusalProps {
  control: MachineActionControl;
  name: string;
  removal: ReturnType<typeof useRemoval>;
}

/**
 * Why a machine did not take a leave, and what is left to do: a hub on Cloudflare can forget it, and
 * any other can only say what to run there.
 */
export const Refusal = ({
  control,
  name,
  removal: { canForget, command, questions, refusal },
}: RefusalProps) =>
  refusal === null ? null : (
    <div className="enter border-line mt-4 flex flex-wrap items-center gap-x-4 gap-y-3 border-t pt-3 text-sm">
      <p aria-live="polite" className="max-w-(--measure)">
        {refusal}
        {canForget || command === null ? null : (
          <>
            {" "}
            <RunOn command={command} name={name} /> to take it off from there.
          </>
        )}
      </p>
      {canForget ? (
        <ActionButton
          action="forget"
          control={control}
          question={questions.forget}
        />
      ) : null}
    </div>
  );
