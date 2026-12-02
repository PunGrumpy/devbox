import type { Machine } from "@/lib/machines";
import { sameSpec, templateSpec, toggled } from "@/lib/recipe";
import type { Spec, Template, Tick } from "@/lib/recipe";

export interface SetupState {
  /** What the hub last took for this machine, until the machine reports it has it. */
  readonly asked: Spec | null;
  /** The ticks on the page, or null while they follow what the machine reports. */
  readonly edited: Spec | null;
  readonly message: { readonly ok: boolean; readonly text: string } | null;
  readonly sending: boolean;
  /** What the machine reported last, so a new report is noticed once. */
  readonly seen: Spec | null;
}

export type SetupEvent =
  | { readonly type: "tick"; readonly tick: Tick }
  | { readonly type: "template"; readonly id: Template["id"] }
  | { readonly type: "sending" }
  | {
      readonly type: "answered";
      readonly ok: boolean;
      readonly sent: Spec;
      readonly text: string;
    }
  | { readonly type: "reported"; readonly chosen: Spec | null };

export const setupStart = (chosen: Spec | null) =>
  ({
    asked: null,
    edited: null,
    message: null,
    sending: false,
    seen: chosen,
  }) satisfies SetupState;

/** The ticks the page shows: the user's own, or what the machine has. */
export const ticksOf = (state: SetupState, chosen: Spec | null) =>
  state.edited ?? chosen;

const sameOrBothNull = (a: Spec | null, b: Spec | null) =>
  a === null || b === null ? a === b : sameSpec(a, b);

/** Whether a report differs from the last one the section saw. */
export const isNewReport = (state: SetupState, chosen: Spec | null) =>
  !sameOrBothNull(state.seen, chosen);

const reported = (state: SetupState, chosen: Spec | null) => {
  if (
    state.asked !== null &&
    chosen !== null &&
    sameSpec(state.asked, chosen)
  ) {
    const unsent =
      state.edited !== null && !sameSpec(state.edited, state.asked);

    return {
      ...setupStart(chosen),
      edited: unsent ? state.edited : null,
    } satisfies SetupState;
  }

  return { ...state, seen: chosen } satisfies SetupState;
};

export const setupReducer: (
  state: SetupState,
  event: SetupEvent
) => SetupState = (state, event) => {
  switch (event.type) {
    case "tick": {
      const ticks = state.edited ?? state.seen;

      return ticks === null
        ? state
        : { ...state, edited: toggled(ticks, event.tick), message: null };
    }

    case "template": {
      const spec = templateSpec(event.id);

      return spec === null ? state : { ...state, edited: spec, message: null };
    }

    case "sending": {
      return { ...state, message: null, sending: true };
    }

    case "answered": {
      return {
        ...state,
        asked: event.ok ? event.sent : state.asked,
        message: { ok: event.ok, text: event.text },
        sending: false,
      };
    }

    case "reported": {
      return reported(state, event.chosen);
    }

    default: {
      return event satisfies never;
    }
  }
};

const asksForMore = (ticks: Spec, machine: Machine, state: SetupState) =>
  machine.chosen !== null &&
  !sameSpec(ticks, machine.chosen) &&
  (state.asked === null || !sameSpec(ticks, state.asked));

/**
 * Whether Apply can send: the machine trusts this hub, reports what it has, and the ticks ask
 * for something it neither has nor was already asked for.
 */
export const canApply = (machine: Machine, state: SetupState) => {
  const ticks = ticksOf(state, machine.chosen);

  if (machine.spoke !== "trusted" || ticks === null || state.sending) {
    return false;
  }

  return asksForMore(ticks, machine, state);
};
