"use client";

import { useReducer } from "react";

import { UntrustedNote } from "@/components/actions";
import { PANEL, PRIMARY } from "@/components/frame";
import { SpecPicker } from "@/components/spec-picker";
import { HUB_ACTIONS, requestApply } from "@/lib/actions";
import type { Machine } from "@/lib/machines";
import {
  canApply,
  isNewReport,
  setupReducer,
  setupStart,
  ticksOf,
} from "@/lib/setup";
import type { SetupState } from "@/lib/setup";
import { markSignedOut } from "@/lib/store";

const unknownSentence = ({ name, spoke }: Machine) =>
  spoke === null
    ? `${name}'s agents, apps and tools show here once it runs the devbox spoke.`
    : `${name} runs an older devbox. Update it, then its agents, apps and tools show here.`;

const statusOf = (name: string, state: SetupState) => {
  if (state.sending) {
    return { ok: true, text: HUB_ACTIONS.apply.sending(name) };
  }

  return state.message;
};

interface SetupSectionProps {
  hubKey: string | null;
  machine: Machine;
}

/** What a machine has, and a form that asks it to set itself up with something else. */
export const SetupSection = ({ hubKey, machine }: SetupSectionProps) => {
  const [state, dispatch] = useReducer(
    setupReducer,
    machine.chosen,
    setupStart
  );

  if (isNewReport(state, machine.chosen)) {
    dispatch({ chosen: machine.chosen, type: "reported" });
  }

  const ticks = ticksOf(state, machine.chosen);

  if (ticks === null) {
    return (
      <section className={`${PANEL} p-4`}>
        <p className="text-nav text-soft max-w-(--measure)">
          {unknownSentence(machine)}
        </p>
      </section>
    );
  }

  const apply = async () => {
    dispatch({ type: "sending" });
    const outcome = await requestApply(machine.name, ticks);

    if (outcome.signedOut) {
      markSignedOut();
    }

    dispatch({
      ok: outcome.ok,
      sent: ticks,
      text: outcome.message,
      type: "answered",
    });
  };

  const status = statusOf(machine.name, state);
  const untrusted = machine.spoke !== "trusted";

  return (
    <form
      className={`${PANEL} flex flex-col gap-5 p-4`}
      onSubmit={(event) => {
        event.preventDefault();
        void apply();
      }}
    >
      <SpecPicker
        onTemplate={(id) => {
          dispatch({ id, type: "template" });
        }}
        onTick={(tick) => {
          dispatch({ tick, type: "tick" });
        }}
        spec={ticks}
      />
      <div className="border-rule flex flex-wrap items-center justify-between gap-3 border-t pt-3">
        <p className="text-nav text-muted min-w-0 flex-[1_1_14rem]">
          Dropping something leaves it installed on the machine.
          {untrusted ? ` ${machine.name} does not trust this hub yet.` : null}
          <UntrustedNote hubKey={hubKey} name={machine.name} show={untrusted} />
        </p>
        <button
          className={PRIMARY}
          disabled={!canApply(machine, state)}
          type="submit"
        >
          {state.sending
            ? HUB_ACTIONS.apply.busyLabel
            : HUB_ACTIONS.apply.label}
        </button>
      </div>
      <p
        aria-live="polite"
        className={`text-nav empty:hidden ${status?.ok === false ? "text-ink" : "text-soft"}`}
      >
        {status?.text}
      </p>
    </form>
  );
};
