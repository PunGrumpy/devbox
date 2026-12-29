import { createContext, use, useEffect } from "react";

import type { AddPhase } from "@/lib/adding";

/** What a form in the add dialog tells the dialog around it. */
interface Around {
  /** Puts the dialog away. */
  readonly close: () => void;
  /** Whether the person still has the dialog open. */
  readonly isShown: () => boolean;
  /** Says in one sentence what was added, in the place of the form. */
  readonly onDone: (said: string) => void;
  readonly onPhase: (phase: AddPhase) => void;
}

/** The add dialog a form is in, or null for one on a page of its own. */
export const AroundContext = createContext<Around | null>(null);

/** Tells the add dialog around a form how far it is, so that closing it loses no answer. */
export const useAddPhase = (phase: AddPhase) => {
  const around = use(AroundContext);

  useEffect(() => {
    around?.onPhase(phase);
  }, [around, phase]);
};

/** How far a form is that waits for the hub's answer, had a no, or neither. */
export const phaseOf = (isSending: boolean, isRefused: boolean) => {
  if (isSending) {
    return "going";
  }

  return isRefused ? "stopped" : "idle";
};
