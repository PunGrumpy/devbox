import { HUB_ACTIONS } from "@/lib/actions";
import { newestRun } from "@/lib/activity";
import { countOf, driftOf, isSettingUp } from "@/lib/drift";
import type { Machine, Run } from "@/lib/machines";
import { sameSpec, toggled } from "@/lib/recipe";
import type { AppId, Spec, Tick } from "@/lib/recipe";
import { may } from "@/lib/roles";

type Request =
  | { readonly phase: "idle" }
  | {
      readonly phase: "sending";
      readonly spec: Spec;
      readonly after: string | null;
    }
  | {
      readonly phase: "sent";
      readonly spec: Spec;
      readonly after: string | null;
    }
  | { readonly phase: "running"; readonly spec: Spec; readonly run: string }
  | { readonly phase: "due"; readonly spec: Spec }
  | { readonly phase: "failed"; readonly spec: Spec };

interface Report {
  readonly chosen: Spec | null;
  readonly runs: readonly Run[] | null;
}

/** Whether the machine's spoke says which skills it chose, as refs. One from before skills were named by repo does not. */
export const saysSkills = ({ chosen }: Machine) =>
  chosen !== null && chosen.skills !== null;

/**
 * What the machine chose, as ticks, or null when its spoke does not say. Skills it does not say are
 * no ticks, and Add offers none for it.
 */
export const chosenSpec = ({ chosen }: Machine) =>
  chosen === null
    ? null
    : ({
        agents: chosen.agents,
        apps: chosen.apps,
        skills: chosen.skills ?? [],
        tools: chosen.tools,
      } satisfies Spec);

/** What the Users tab follows of a machine's report. */
export const reportOf = (machine: Machine) =>
  ({ chosen: chosenSpec(machine), runs: machine.runs }) satisfies Report;

/**
 * What a change sends for `ticks`. A machine that does not say its skills gets none named, so it keeps
 * the ones it saved, and a devbox that old ignores them anyway. A machine that takes any tool is told
 * that this page knows them all, since it keeps the ones that a page from before them leaves out.
 */
export const applyRequestOf = (machine: Machine, ticks: Spec) => {
  const { agents, apps, skills, tools } = ticks;

  const lists = saysSkills(machine)
    ? { agents, apps, skills, tools }
    : { agents, apps, tools };

  return machine.chosen?.anyTool === true ? { ...lists, anyTool: true } : lists;
};

export interface SetupState {
  /** The change on its way. It is `due` once its run ended well and another one waited for that. */
  readonly request: Request;
  /** What the page asks the machine to have, or null while they follow what the machine reports. */
  readonly edited: Spec | null;
  /** The hub's answer to the last change. */
  readonly message: { readonly ok: boolean; readonly text: string } | null;
  /** What the machine reported last, so a new report is noticed once. */
  readonly seen: Report;
  /** What the machine had chosen before the last change was sent, and before the failed ones it repeats. */
  readonly before: Spec | null;
  /** Whether the page could tell what devbox did not install when the last change was sent. */
  readonly isSure: boolean;
  /** The last run of this page's own that ended well. */
  readonly done: string | null;
}

/**
 * What happens to it. `held` is for a change that was to go by itself and cannot: the machine is
 * offline by then, or may not be changed from here any more.
 */
export type SetupEvent =
  | { readonly type: "dropped" }
  | { readonly type: "tick"; readonly tick: Tick }
  | { readonly type: "held" }
  | {
      readonly type: "sending";
      readonly isSure: boolean;
      readonly runs: readonly Run[] | null;
      readonly spec: Spec;
    }
  | {
      readonly type: "answered";
      readonly ok: boolean;
      readonly run: string | null;
      readonly sent: Spec;
      readonly text: string;
    }
  | ({ readonly type: "reported" } & Report);

const WORKING = new Set<Request["phase"]>([
  "sending",
  "sent",
  "running",
  "due",
]);

/** Whether a change is on its way, from the press that sends it until the run it starts ends, and the one that waits for it is sent. */
export const isWorking = ({ request }: Pick<SetupState, "request">) =>
  WORKING.has(request.phase);

/** Whether the page holds a change that goes once the one on its way has ended well. */
export const isWaiting = ({
  edited,
  request,
}: Pick<SetupState, "edited" | "request">) =>
  isWorking({ request }) &&
  request.phase !== "idle" &&
  edited !== null &&
  !sameSpec(edited, request.spec);

/** What the page asked the machine for last, while that goes or after it failed. */
export const askedSpec = ({ request }: SetupState) =>
  request.phase === "idle" ? null : request.spec;

/** What the machine had chosen before that. */
export const specBefore = ({ before, request }: SetupState) => {
  if (request.phase === "due") {
    return request.spec;
  }

  return request.phase === "idle" ? null : before;
};

const IDLE = { phase: "idle" } satisfies Request;

export const setupStart = ({ chosen, runs }: Report) =>
  ({
    before: null,
    done: null,
    edited: null,
    isSure: false,
    message: null,
    request: IDLE,
    seen: { chosen, runs },
  }) satisfies SetupState;

/**
 * Whether the hub finds T3 Code on a machine whose spoke leaves it out of the apps it chose: a
 * devbox from before T3 Code was one of the apps. That devbox refuses `t3` in an apply, so the
 * page shows T3 Code, lets no one take it off, and sends the ticks without it.
 */
export const isT3Locked = ({ chosen, t3 }: Machine) =>
  chosen !== null && !chosen.apps.includes("t3") && t3 !== null;

/** What a page shows as chosen: `ticks`, with T3 Code ticked where it is locked. */
export const shownTicks = (machine: Machine, ticks: Spec) => {
  const apps: readonly AppId[] = ["t3", ...ticks.apps];

  return isT3Locked(machine) ? { ...ticks, apps } : ticks;
};

/** Whether nothing here can take a thing off this machine. */
export const isLockedTick = (machine: Machine, { id }: Tick) =>
  id === "t3" && isT3Locked(machine);

/** What the page asks the machine to have, or what it chose. */
export const ticksOf = (state: SetupState, chosen: Spec | null) =>
  state.edited ?? chosen;

const sameOrBothNull = (a: Spec | null, b: Spec | null) =>
  a === null || b === null ? a === b : sameSpec(a, b);

const runsKey = (runs: readonly Run[] | null) =>
  runs?.map(({ id, status }) => `${id} ${status}`).join("\n") ?? null;

/** Whether a report differs from the last one the section saw. */
export const isNewReport = (state: SetupState, report: Report) =>
  !sameOrBothNull(state.seen.chosen, report.chosen) ||
  runsKey(state.seen.runs) !== runsKey(report.runs);

/** Whether the page holds a change that the machine did not take, and that nothing carries there now. */
export const isUnsent = (state: SetupState) =>
  !isWorking(state) &&
  state.edited !== null &&
  !sameOrBothNull(state.edited, state.seen.chosen);

const newestId = (runs: readonly Run[] | null) =>
  runs
    ?.map(({ id }) => id)
    .toSorted()
    .at(-1) ?? null;

const ownRun = (after: string | null, runs: readonly Run[]) => {
  const [first] = runs
    .flatMap(({ id, what }) =>
      what === "apply" && (after === null || id > after) ? [id] : []
    )
    .toSorted();

  return runs.find(({ id }) => id === first);
};

const settled = (state: SetupState, spec: Spec) =>
  ({
    ...state,
    edited:
      state.edited !== null && !sameSpec(state.edited, spec)
        ? state.edited
        : null,
    message: null,
    request: IDLE,
  }) satisfies SetupState;

const leftReport = (id: string, runs: readonly Run[]) =>
  runs.length > 0 && runs.every((run) => run.id > id);

const letGo = (state: SetupState, spec: Spec) =>
  state.seen.chosen !== null && sameSpec(state.seen.chosen, spec)
    ? settled(state, spec)
    : ({
        ...state,
        edited: state.edited ?? spec,
        message: null,
        request: IDLE,
      } satisfies SetupState);

const isUntouched = ({ before, seen: { chosen } }: SetupState, spec: Spec) =>
  chosen === null ||
  sameSpec(chosen, spec) ||
  (before !== null && sameSpec(chosen, before));

const endedWell = (state: SetupState, spec: Spec) =>
  isWaiting(state) && isUntouched(state, spec)
    ? ({
        ...state,
        message: null,
        request: { phase: "due", spec },
      } satisfies SetupState)
    : settled(state, spec);

const followed = (state: SetupState) => {
  const { request, seen } = state;

  if (request.phase === "due") {
    return endedWell(state, request.spec);
  }

  if (request.phase !== "sent" && request.phase !== "running") {
    return state;
  }

  if (seen.runs === null) {
    return seen.chosen !== null && sameSpec(seen.chosen, request.spec)
      ? settled(state, request.spec)
      : state;
  }

  const run =
    request.phase === "running"
      ? seen.runs.find(({ id }) => id === request.run)
      : ownRun(request.after, seen.runs);

  if (run === undefined) {
    return request.phase === "running" && leftReport(request.run, seen.runs)
      ? letGo(state, request.spec)
      : state;
  }

  if (run.status === "running") {
    return {
      ...state,
      request: { phase: "running", run: run.id, spec: request.spec },
    } satisfies SetupState;
  }

  if (run.status === "failed") {
    return {
      ...state,
      edited: state.edited ?? request.spec,
      request: { phase: "failed", spec: request.spec },
    } satisfies SetupState;
  }

  return run.status === "ok"
    ? endedWell({ ...state, done: run.id }, request.spec)
    : settled(state, request.spec);
};

const beforeNext = ({ before, request, seen }: SetupState) => {
  if (request.phase === "due") {
    return request.spec;
  }

  return request.phase === "failed" ? before : seen.chosen;
};

export const setupReducer: (
  state: SetupState,
  event: SetupEvent
) => SetupState = (state, event) => {
  switch (event.type) {
    case "tick": {
      const ticks = state.edited ?? state.seen.chosen;

      return ticks === null
        ? state
        : {
            ...state,
            edited: toggled(ticks, event.tick),
            message: isWorking(state) ? state.message : null,
          };
    }

    case "held": {
      return state.request.phase === "due"
        ? settled(state, state.request.spec)
        : state;
    }

    case "dropped": {
      if (isWorking(state)) {
        return followed({ ...state, edited: askedSpec(state) });
      }

      return { ...state, edited: null, message: null, request: IDLE };
    }

    case "sending": {
      return {
        ...state,
        before: beforeNext(state),
        edited: state.edited === null ? null : event.spec,
        isSure: event.isSure,
        message: null,
        request: {
          after: newestId(event.runs),
          phase: "sending",
          spec: event.spec,
        },
      };
    }

    case "answered": {
      const after =
        state.request.phase === "sending" ? state.request.after : null;

      if (!event.ok) {
        return followed({
          ...state,
          message: { ok: false, text: event.text },
          request: IDLE,
        });
      }

      return followed({
        ...state,
        message: { ok: true, text: event.text },
        request:
          event.run === null
            ? { after, phase: "sent", spec: event.sent }
            : { phase: "running", run: event.run, spec: event.sent },
      });
    }

    case "reported": {
      return followed({
        ...state,
        seen: { chosen: event.chosen, runs: event.runs },
      });
    }

    default: {
      return event satisfies never;
    }
  }
};

const stillSettingUp = (machine: Machine) =>
  isSettingUp(machine)
    ? {
        ok: true,
        text: `${machine.name} is still setting itself up. What it chose may still be on its way, so nothing is marked missing until it is done.`,
      }
    : null;

/** The line under what a machine has: what is being sent, how the machine's run of it goes, or the hub's answer. */
export const setupStatus = (
  machine: Machine,
  { edited, message, request }: SetupState
) => {
  switch (request.phase) {
    case "sending": {
      return { ok: true, text: HUB_ACTIONS.apply.sending(machine.name) };
    }

    case "running": {
      return { ok: true, text: `${machine.name} is setting itself up.` };
    }

    case "failed": {
      const isSame = edited === null || sameSpec(edited, request.spec);

      return {
        ok: false,
        text: `${machine.name} could not set itself up. What it printed last is under Activity, and Try again sends ${isSame ? "the same change" : "all of it"}.`,
      };
    }

    case "due": {
      return stillSettingUp(machine);
    }

    case "idle": {
      return message ?? stillSettingUp(machine);
    }

    case "sent": {
      return message;
    }

    default: {
      return request satisfies never;
    }
  }
};

/** Whether what a machine works on is this page's own change, which it may still be after the run of it ended. */
export const isOwnChange = (machine: Machine, state: SetupState) =>
  isWorking(state) ||
  (isSettingUp(machine) && newestRun(machine)?.id === state.done);

/** Whether what a machine has and did not choose is known not to be on its way in or out. */
export const canSayWhose = (machine: Machine) =>
  !isSettingUp(machine) && newestRun(machine)?.status !== "failed";

/** Whether this person may change a machine from here now. */
export const canChange = ({ role, spoke, state }: Machine) =>
  may(role, "apply") && spoke === "trusted" && state !== "offline";

/**
 * What the machine chose and does not have, or null while that is unknown or the machine is known
 * to be working on it: from the press that sends a change until its run ends, and while its newest
 * run goes.
 */
export const shownDrift = (machine: Machine, { request }: SetupState) =>
  isWorking({ request }) || isSettingUp(machine) ? null : driftOf(machine);

/**
 * What the Users tab marks, so another tab shows it too: a change on its way, from the press that
 * sends it until its run ends, or the last one failed, whether the hub refused it or the run did.
 */
export const applyMark = ({ message, request }: SetupState) => {
  if (isWorking({ request })) {
    return "applying";
  }

  return request.phase === "failed" || message?.ok === false ? "failed" : null;
};

const lacksSomething = (machine: Machine, state: SetupState) => {
  const drift = shownDrift(machine, state);

  return drift !== null && countOf(drift.missing) > 0;
};

/**
 * Whether a change can go: the machine trusts this hub, reports what it has, and the ticks ask
 * for something it does not have. After a failed run, or when the machine lacks something it
 * chose, the same ticks can go again. While a change is on its way the next one waits for it.
 */
export const canApply = (machine: Machine, state: SetupState) => {
  if (!may(machine.role, "apply")) {
    return false;
  }

  const chosen = chosenSpec(machine);
  const ticks = ticksOf(state, chosen);
  const { request } = state;

  if (
    machine.spoke !== "trusted" ||
    chosen === null ||
    ticks === null ||
    isWorking(state)
  ) {
    return false;
  }

  return (
    !sameSpec(ticks, chosen) ||
    (request.phase === "failed"
      ? sameSpec(ticks, request.spec)
      : lacksSomething(machine, state))
  );
};
