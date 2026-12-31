"use client";

import { useEffect, useEffectEvent, useReducer } from "react";

import { Frame } from "@/components/frame";
import type { HasProps } from "@/components/has";
import { hasPart } from "@/components/has-part";
import { Later } from "@/components/later";
import { Skeleton } from "@/components/skeleton-parts";
import { requestApply } from "@/lib/actions";
import { isSettingUp } from "@/lib/drift";
import type { Machine } from "@/lib/machines";
import type { Spec } from "@/lib/recipe";
import {
  applyRequestOf,
  canChange,
  canSayWhose,
  isNewReport,
  isWaiting,
  reportOf,
  setupReducer,
  setupStart,
} from "@/lib/setup";
import { markSignedOut } from "@/lib/store";

/**
 * One request to a machine to set itself up with a spec, followed until its run ends. `state`
 * holds what the Users tab shows of it, and `apply` sends a spec. What is ticked while a change is
 * on its way waits, and is sent from here once that one ended well.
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
    dispatch({
      spec,
      isSure: canSayWhose(machine),
      runs: machine.runs,
      type: "sending",
    });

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

  const goOn = useEffectEvent(() => {
    if (state.edited !== null && isWaiting(state) && canChange(machine)) {
      void apply(state.edited);
    } else {
      dispatch({ type: "held" });
    }
  });

  const isNext = state.request.phase === "due" && !isSettingUp(machine);

  useEffect(() => {
    if (isNext) {
      goOn();
    }
  }, [isNext]);

  return { apply, dispatch, state };
};

/** What a machine has, on its Users tab, once the code for it is here. */
export const SetupSection = (props: HasProps) => (
  <Later
    coming={
      <Frame
        action={<span className="h-(--control)" />}
        title={`What ${props.machine.name} has`}
      >
        <Skeleton className="h-78 w-full sm:h-52 lg:h-46" />
      </Frame>
    }
    name={`What ${props.machine.name} has`}
    part={hasPart}
    props={props}
  />
);
