"use client";

import { useReducer } from "react";

import type { HasProps } from "@/components/has";
import { hasPart } from "@/components/has-part";
import { Later } from "@/components/later";
import { HasWords } from "@/components/skeleton-has";
import { requestApply } from "@/lib/actions";
import type { Machine } from "@/lib/machines";
import type { Spec } from "@/lib/recipe";
import {
  applyRequestOf,
  isNewReport,
  reportOf,
  setupReducer,
  setupStart,
} from "@/lib/setup";
import { markSignedOut } from "@/lib/store";

/**
 * One request to a machine to set itself up with a spec, followed until its run ends. `state`
 * holds what the Users tab shows of it, and `apply` sends a spec.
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

/** What a machine has, on its Users tab, once the code for it is here. */
export const SetupSection = (props: HasProps) => (
  <Later
    coming={<HasWords machine={props.machine.name} />}
    name={`What ${props.machine.name} has`}
    part={hasPart}
    props={props}
  />
);
