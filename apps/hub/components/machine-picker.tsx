"use client";

import { useState } from "react";

import { ToolSearch } from "@/components/list";
import { Pick, PickList } from "@/components/pick-list";
import { machineToggled, MAX_MACHINES, reads } from "@/lib/agent-tokens";
import type { MachineChoice, Reads } from "@/lib/agent-tokens";

const LEAST_SEARCHED = 8;

interface MachinePickerProps {
  busy: boolean;
  choices: readonly MachineChoice[];
  chosen: Reads;
  onChoose: (chosen: Reads) => void;
}

/** Which machines a token reads: all, with those that join later, or the ones chosen. */
export const MachinePicker = ({
  busy,
  choices,
  chosen,
  onChoose,
}: MachinePickerProps) => {
  const [typed, setTyped] = useState("");
  const isAll = chosen === "all";
  const isFull = !isAll && chosen.length >= MAX_MACHINES;
  const isSearched = choices.length >= LEAST_SEARCHED;
  const word = isSearched ? typed.trim().toLowerCase() : "";

  const found = choices.filter(({ name }) => name.toLowerCase().includes(word));

  return (
    <fieldset className="flex min-w-0 flex-col gap-2" disabled={busy}>
      <legend className="text-muted mb-2 text-sm">Machines it reads</legend>
      {isSearched ? (
        <div className="flex">
          <ToolSearch
            label="Find a machine"
            onChange={setTyped}
            value={typed}
          />
        </div>
      ) : null}
      <PickList>
        <Pick
          on={isAll}
          onToggle={() => {
            onChoose("all");
          }}
        >
          <span>All machines</span>
          <span className="text-muted text-xs">and any that join later</span>
        </Pick>
        {found.map(({ isGone, name }) => {
          const on = !isAll && reads(chosen, name);

          return (
            <Pick
              disabled={isFull && !on}
              key={name}
              on={on}
              onToggle={() => {
                onChoose(machineToggled(chosen, name));
              }}
            >
              <span className="wrap-anywhere">{name}</span>
              {isGone ? (
                <span className="text-muted text-xs">not on the hub now</span>
              ) : null}
            </Pick>
          );
        })}
      </PickList>
      {isFull ? (
        <p className="text-muted text-xs leading-normal">
          {`${MAX_MACHINES} machines chosen, the most a token can have.`}
        </p>
      ) : null}
      {choices.some(({ isGone }) => isGone) ? (
        <p className="text-muted text-xs leading-normal">
          A token knows a machine by its name, so choose one that was renamed
          again. While a name that is gone stays chosen, the token reads any new
          machine that takes it.
        </p>
      ) : null}
    </fieldset>
  );
};
