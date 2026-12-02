import { HUB_ACTIONS } from "@/lib/actions";
import type { Machine, Run } from "@/lib/machines";
import { sameSpec, templateSpec, toggled } from "@/lib/recipe";
import type { Spec, Template, Tick } from "@/lib/recipe";

export interface SetupState {
  /** What the hub last took for this machine, until the machine reports it has it. */
  readonly asked: Spec | null;
  /** The ids of the runs the machine had reported when Apply was pressed, so a newer one is its run. */
  readonly before: readonly string[] | null;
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
  | { readonly type: "sending"; readonly runs: readonly Run[] | null }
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
    before: null,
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
      return {
        ...state,
        before: event.runs?.map(({ id }) => id) ?? null,
        message: null,
        sending: true,
      };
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

/** The newest apply run the machine started after Apply was pressed, once its report shows one. */
export const applyRun = (state: SetupState, runs: readonly Run[] | null) => {
  if (state.asked === null || state.before === null || runs === null) {
    return null;
  }

  const before = new Set(state.before);

  return (
    runs.find(({ id, what }) => what === "apply" && !before.has(id)) ?? null
  );
};

const pending = (state: SetupState, runs: readonly Run[] | null) =>
  applyRun(state, runs)?.status === "failed" ? null : state.asked;

const asksForMore = (ticks: Spec, machine: Machine, state: SetupState) => {
  const asked = pending(state, machine.runs);

  return (
    machine.chosen !== null &&
    !sameSpec(ticks, machine.chosen) &&
    (asked === null || !sameSpec(ticks, asked))
  );
};

/** The line under Apply: what is being sent, how the machine's run of it goes, or the hub's answer. */
export const setupStatus = (machine: Machine, state: SetupState) => {
  if (state.sending) {
    return { ok: true, text: HUB_ACTIONS.apply.sending(machine.name) };
  }

  const status = applyRun(state, machine.runs)?.status;

  if (status === "running") {
    return { ok: true, text: `${machine.name} is setting itself up.` };
  }

  if (status === "failed") {
    return {
      ok: false,
      text: `${machine.name} could not set itself up. What it printed last is under Activity.`,
    };
  }

  return state.message;
};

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
