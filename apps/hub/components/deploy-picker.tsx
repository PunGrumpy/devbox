"use client";

import { useState } from "react";

import { PANEL } from "@/components/frame";
import { ToolSearch } from "@/components/list";
import { ChosenMark } from "@/components/mark";
import { choicesFound, deployKey, MAX_DEPLOYS } from "@/lib/agent-tokens";
import type { Deploy, DeployChoice } from "@/lib/agent-tokens";
import type { ProjectsState } from "@/lib/projects-store";

const LEAST_SEARCHED = 8;

const NOTHING = {
  absent: "This hub deploys no projects, so a token only reads.",
  asking: "Reading the projects…",
  failed: "The hub did not say which projects it has.",
  ready: "This hub has no projects yet, so a token only reads.",
} satisfies Record<ProjectsState["phase"], string>;

interface DeployPickerProps {
  busy: boolean;
  choices: readonly DeployChoice[];
  chosen: readonly Deploy[];
  onToggle: (deploy: Deploy) => void;
  phase: ProjectsState["phase"];
}

export const DeployPicker = ({
  busy,
  choices,
  chosen,
  onToggle,
  phase,
}: DeployPickerProps) => {
  const [typed, setTyped] = useState("");
  const on = new Set(chosen.map(deployKey));
  const isFull = on.size >= MAX_DEPLOYS;
  const isSearched = choices.length >= LEAST_SEARCHED;
  const found = isSearched ? choicesFound(choices, typed) : choices;

  return (
    <fieldset className="flex min-w-0 flex-col gap-2" disabled={busy}>
      <legend className="text-muted mb-2 text-sm">
        Projects it may deploy
      </legend>
      {isSearched ? (
        <div className="flex">
          <ToolSearch
            label="Find a project"
            onChange={setTyped}
            value={typed}
          />
        </div>
      ) : null}
      {found.length === 0 ? (
        <p className={`${PANEL} text-muted px-3 py-2 text-sm`}>
          {choices.length === 0 ? NOTHING[phase] : "No project by that name."}
        </p>
      ) : (
        <ul
          className={`${PANEL} divide-line max-h-66 divide-y overflow-y-auto overscroll-contain`}
        >
          {found.map((choice) => (
            <li key={choice.key}>
              <button
                aria-pressed={on.has(choice.key)}
                className="text-muted hover:text-fg aria-pressed:text-fg hover:bg-fg/4 flex min-h-10 w-full cursor-pointer items-center gap-3 px-3 py-2 text-left text-sm -outline-offset-2 transition-[color,background-color,opacity] duration-(--speed-quick) disabled:cursor-default disabled:opacity-50"
                disabled={isFull && !on.has(choice.key)}
                onClick={() => {
                  onToggle({
                    machine: choice.machine,
                    project: choice.project,
                  });
                }}
                type="button"
              >
                <ChosenMark on={on.has(choice.key)} />
                <span className="flex min-w-0 flex-1 flex-wrap items-baseline justify-between gap-x-4">
                  <span className="wrap-anywhere">{choice.project}</span>
                  <span className="text-muted text-xs wrap-anywhere">
                    <span className="sr-only">on </span>
                    {choice.machine}
                    {choice.isGone ? ", not on the hub now" : ""}
                  </span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {phase === "ready" || choices.length === 0 ? null : (
        <p className="text-muted text-xs leading-normal">{NOTHING[phase]}</p>
      )}
      {choices.some(({ isGone }) => isGone) ? (
        <p className="text-muted text-xs leading-normal">
          While a project that is gone stays chosen, the token may deploy a new
          one of the same name on that machine.
        </p>
      ) : null}
    </fieldset>
  );
};
