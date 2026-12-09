"use client";

import { useReducer } from "react";

import { UntrustedNote } from "@/components/actions";
import { BusyLabel, CARD, CardFoot, PANEL, PRIMARY } from "@/components/frame";
import { RunLog } from "@/components/run-log";
import { SpecPicker } from "@/components/spec-picker";
import { HUB_ACTIONS, requestApply } from "@/lib/actions";
import { driftSentences, missingNote, removalSentence } from "@/lib/drift";
import type { Drift } from "@/lib/drift";
import type { Machine } from "@/lib/machines";
import type { Spec, Tick } from "@/lib/recipe";
import {
  applyLabel,
  applyRequestOf,
  canApply,
  chosenSpec,
  isLockedTick,
  isNewReport,
  isT3Locked,
  reportOf,
  saysSkills,
  setupReducer,
  setupStart,
  setupStatus,
  shownDrift,
  shownTicks,
  ticksOf,
} from "@/lib/setup";
import type { SkillRef } from "@/lib/skills";
import { markSignedOut } from "@/lib/store";

const noteOf = (machine: Machine, drift: Drift | null, tick: Tick) => {
  if (isLockedTick(machine, tick)) {
    return "update devbox first";
  }

  return drift === null ? null : missingNote(machine, drift, tick);
};

const unknownSentence = ({ name, spoke }: Machine) =>
  spoke === null
    ? `${name}'s agents, apps, tools and skills show here once it runs the devbox spoke.`
    : `${name} runs an older devbox. Update it, then its agents, apps, tools and skills show here.`;

/**
 * One request to a machine to set itself up with a spec, followed until its run ends. `state`
 * holds what the Setup section shows, and `apply` sends a spec.
 */
export const useApply = (machine: Machine) => {
  const [state, dispatch] = useReducer(setupReducer, machine, (first) =>
    setupStart(reportOf(first))
  );

  const report = reportOf(machine);

  if (isNewReport(state, report)) {
    dispatch({ ...report, type: "reported" });
  }

  const apply = async (spec: Spec) => {
    dispatch({ runs: machine.runs, type: "sending" });

    const outcome = await requestApply(
      machine.name,
      applyRequestOf(machine, spec)
    );

    if (outcome.signedOut) {
      markSignedOut();
    }

    dispatch({
      ok: outcome.ok,
      sent: spec,
      text: outcome.message,
      run: outcome.run,
      type: "answered",
    });
  };

  return { apply, dispatch, state };
};

interface SetupSectionProps {
  /** The skills the fleet's machines report, which Skills offers. */
  fleet: readonly SkillRef[];
  hubKey: string | null;
  machine: Machine;
  setup: ReturnType<typeof useApply>;
}

/**
 * What a machine has, and a form that asks it to set itself up with something else. `setup` is
 * the machine's `useApply`, held by the page so its tabs can tell how an Apply goes.
 */
export const SetupSection = ({
  fleet,
  hubKey,
  machine,
  setup,
}: SetupSectionProps) => {
  const { apply, dispatch, state } = setup;
  const ticks = ticksOf(state, chosenSpec(machine));

  if (ticks === null) {
    return (
      <section className={`${PANEL} p-4`}>
        <p className="text-nav text-soft max-w-(--measure)">
          {unknownSentence(machine)}
        </p>
      </section>
    );
  }

  const status = setupStatus(machine, state);
  const untrusted = machine.spoke !== "trusted";
  const drift = shownDrift(machine, state);
  const said = drift === null ? null : driftSentences(machine, drift);

  return (
    <form
      className={CARD}
      onSubmit={(event) => {
        event.preventDefault();
        void apply(ticks);
      }}
    >
      <div className="flex flex-col gap-5 p-4">
        <SpecPicker
          fleet={fleet}
          lockedOf={(tick) => isLockedTick(machine, tick)}
          noteOf={(tick) => noteOf(machine, drift, tick)}
          onTick={(tick) => {
            dispatch({ tick, type: "tick" });
          }}
          noSkills={
            saysSkills(machine)
              ? null
              : `${machine.name} runs a devbox from before skills were named by repo. Update it, then its skills can be chosen here.`
          }
          spec={shownTicks(machine, ticks)}
          started={state.started}
        />
        {isT3Locked(machine) ? (
          <p className="text-nav text-ink max-w-(--measure)">
            {`${machine.name} runs a devbox from before T3 Code was one of its apps. Update it, then T3 Code can be unticked here.`}
          </p>
        ) : null}
        {said === null || said.missing === null ? null : (
          <p className="text-nav text-ink max-w-(--measure)">{said.missing}</p>
        )}
        {said === null || said.extra === null ? null : (
          <p className="text-nav text-muted max-w-(--measure)">{said.extra}</p>
        )}
        <p
          aria-live="polite"
          className={`text-nav empty:hidden ${status?.ok === false ? "text-ink" : "text-soft"}`}
        >
          {status?.text}
        </p>
        {state.request.phase === "running" ? (
          <RunLog
            key={state.request.run}
            machine={machine.name}
            run={state.request.run}
            tail={[]}
          />
        ) : null}
      </div>
      <CardFoot
        note={
          <p>
            {removalSentence(machine, ticks)}
            {untrusted
              ? ` Apply is off because ${machine.name} does not trust this hub yet.`
              : null}
            <UntrustedNote
              hubKey={hubKey}
              name={machine.name}
              show={untrusted}
            />
          </p>
        }
      >
        <button
          aria-busy={state.request.phase === "sending"}
          className={PRIMARY}
          disabled={!canApply(machine, state)}
          type="submit"
        >
          <BusyLabel
            busy={state.request.phase === "sending"}
            idle={applyLabel(machine, state)}
            working={HUB_ACTIONS.apply.busyLabel}
          />
        </button>
      </CardFoot>
    </form>
  );
};
