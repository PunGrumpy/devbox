import { newestRun } from "@/lib/activity";
import { appsOf } from "@/lib/apps";
import type { AppView } from "@/lib/apps";
import { countText, listed } from "@/lib/count";
import { isSettingUp, isStoppedApp } from "@/lib/drift";
import { t3Answers } from "@/lib/machines";
import type { Machine } from "@/lib/machines";
import { AGENTS, APPS, toggled, TOOLS } from "@/lib/recipe";
import type { AppId, Spec, Tick } from "@/lib/recipe";
import {
  chosenSpec,
  isLockedTick,
  isUnsent,
  isWorking,
  shownDrift,
  ticksOf,
} from "@/lib/setup";
import type { SetupState } from "@/lib/setup";
import { covers, refWords } from "@/lib/skills";
import type { SkillRef } from "@/lib/skills";

export type ThingKind = Exclude<Tick["kind"], "skills">;

/** An agent, app or tool on a machine. */
export interface HereThing {
  readonly id: string;
  /** Whether a change takes it off, or would if the machine had taken it. */
  readonly isGoing: boolean;
  /** Whether devbox did not install it, so devbox does not take it off either. */
  readonly isOwn: boolean;
  readonly name: string;
  readonly note: string | null;
  /** What takes it off, or null where nothing here does. */
  readonly tick: Tick | null;
  readonly version: string | null;
}

export interface HereSkill {
  readonly note: string | null;
  readonly ref: SkillRef;
  readonly tick: Tick | null;
}

interface Listed {
  readonly name: string;
  readonly tick: Exclude<Tick, { kind: "skills" }>;
  readonly why: string;
}

const CATALOGUE: readonly Listed[] = [
  ...AGENTS.map(({ id, name, why }) => ({
    tick: { id, kind: "agents" } satisfies Tick,
    name,
    why,
  })),
  ...APPS.map(({ id, name, why }) => ({
    tick: { id, kind: "apps" } satisfies Tick,
    name,
    why,
  })),
  ...TOOLS.map(({ id, name, why }) => ({
    tick: { id, kind: "tools" } satisfies Tick,
    name,
    why,
  })),
];

const KNOWN = new Set<string>(APPS.map(({ id }) => id));

/** Whether a spec asks for what a tick names, by itself or, for a skill, by its whole repo. */
export const isIn = (spec: Spec, { id, kind }: Tick) => {
  if (kind === "skills") {
    return covers(spec.skills, id);
  }

  const ids: readonly string[] = spec[kind];

  return ids.includes(id);
};

/** A spec with each of `ticks` flipped. */
export const withTicks = (spec: Spec, ticks: readonly Tick[]) => {
  let next = spec;

  for (const tick of ticks) {
    next = toggled(next, tick);
  }

  return next;
};

const t3App = (machine: Machine, isBusy: boolean) => {
  const { chosen, state, t3 } = machine;
  const isChosen = chosen?.apps.includes("t3") === true;

  return t3 === null && (!isChosen || isBusy)
    ? []
    : [
        {
          id: "t3",
          version: t3?.version ?? null,
          state:
            state === "offline" || t3Answers(machine) ? "running" : "stopped",
        } satisfies Pick<AppView, "id" | "state" | "version">,
      ];
};

const stoppedNote = (id: string) =>
  id === "t3" ? "not answering" : "not running";

const viewOf = (machine: Machine, state: SetupState, wants: Spec) => {
  const { chosen, installed } = machine;
  const isBusy = isWorking(state) || isSettingUp(machine);

  const apps = new Map(
    [...t3App(machine, isBusy), ...appsOf(machine)].map((app) => [app.id, app])
  );

  const isChosen = (tick: Tick) =>
    [chosen, isWorking(state) ? state.before : null].some(
      (spec) =>
        spec !== null && isIn({ ...spec, skills: spec.skills ?? [] }, tick)
    );

  const isHere = (tick: Tick) => {
    if (tick.kind === "apps") {
      return apps.has(tick.id);
    }

    const ids: readonly string[] | null =
      installed === null || tick.kind === "skills"
        ? null
        : installed[tick.kind];

    return ids === null ? isChosen(tick) : ids.includes(tick.id);
  };

  const canSayWhose = !isBusy && newestRun(machine)?.status !== "failed";

  const isAsked = (tick: Tick) =>
    isIn(wants, tick) || isChosen(tick) || isLockedTick(machine, tick);

  const isOwn = (tick: Tick) =>
    canSayWhose && tick.id !== "node" && !isAsked(tick);

  const isGoing = (tick: Tick) => !isIn(wants, tick) && isChosen(tick);

  const noteOf = (tick: Tick) => {
    if (isIn(wants, tick)) {
      if (tick.kind === "tools" && installed?.tools === null) {
        return "not checked";
      }

      return !isBusy && apps.get(tick.id)?.state === "stopped"
        ? stoppedNote(tick.id)
        : null;
    }

    if (isGoing(tick)) {
      return isWorking(state) ? "coming off" : "not taken off yet";
    }

    if (isLockedTick(machine, tick)) {
      return null;
    }

    return isOwn(tick) ? "not by devbox" : "not chosen here";
  };

  return { apps, isGoing, isHere, isOwn, noteOf };
};

/**
 * The agents, apps and tools that are on a machine, in catalogue order, and what stands out about
 * each. A machine that does not say what is installed has what it chose. An app this page does not
 * know goes by its id. What a machine chose and lacks is not among them.
 */
export const thingsHere = (machine: Machine, state: SetupState) => {
  const wants = ticksOf(state, chosenSpec(machine));

  const here: Record<ThingKind, HereThing[]> = {
    agents: [],
    apps: [],
    tools: [],
  };

  if (wants === null) {
    return here;
  }

  const { apps, isGoing, isHere, isOwn, noteOf } = viewOf(
    machine,
    state,
    wants
  );

  for (const { name, tick } of CATALOGUE) {
    if (isHere(tick)) {
      here[tick.kind].push({
        name,
        id: tick.id,
        isGoing: isGoing(tick),
        isOwn: isOwn(tick),
        note: noteOf(tick),
        tick: isIn(wants, tick) ? tick : null,
        version: apps.get(tick.id)?.version ?? null,
      });
    }
  }

  for (const { id, name, version } of appsOf(machine)) {
    if (!KNOWN.has(id)) {
      here.apps.push({
        id,
        name,
        version,
        isGoing: false,
        isOwn: false,
        note: null,
        tick: null,
      });
    }
  }

  return here;
};

/** The skills chosen for a machine, which are the ones the hub can name. */
export const skillsChosen = (machine: Machine, state: SetupState) => {
  const chosen = chosenSpec(machine);
  const wants = ticksOf(state, chosen);

  return (chosen?.skills ?? []).map((ref) => {
    const isWanted = wants === null || covers(wants.skills, ref);
    const going = isWorking(state) ? "coming off" : "not taken off yet";

    return {
      ref,
      note: isWanted ? null : going,
      tick: isWanted ? { id: ref, kind: "skills" } : null,
    } satisfies HereSkill;
  });
};

/** The agents, apps and tools that are not on a machine and that nobody asked for yet. */
export const thingsToAdd = (machine: Machine, state: SetupState) => {
  const wants = ticksOf(state, chosenSpec(machine));
  const here = thingsHere(machine, state);

  return wants === null
    ? []
    : CATALOGUE.filter(
        ({ tick }) =>
          !isIn(wants, tick) &&
          !here[tick.kind].some(({ id }) => id === tick.id)
      );
};

export type Addable = ReturnType<typeof thingsToAdd>[number];

const NAMED = 6;

const short = (names: readonly string[], more: readonly string[] = []) => {
  const rest = names.length - NAMED;

  return listed([
    ...names.slice(0, rest === 1 ? names.length : NAMED),
    ...(rest > 1 ? [`${countText(rest)} more`] : []),
    ...more,
  ]);
};

/** The line of a row that has something in it: the first names, then how many devbox did not install. */
export const thingWords = (things: readonly HereThing[]) => {
  const own = things.filter(({ isOwn }) => isOwn);
  const names = things.flatMap(({ isOwn, name }) => (isOwn ? [] : [name]));

  if (names.length === 0) {
    return `${short(own.map(({ name }) => name))}, not by devbox`;
  }

  return short(
    names,
    own.length === 0
      ? []
      : [`${countText(own.length)} that devbox did not install`]
  );
};

/** The line of the Skills row where the machine does not say how many it has. */
export const chosenWords = (refs: readonly SkillRef[]) =>
  short(refs.map(refWords));

/** What a tick is called in a sentence. */
export const tickName = ({ id, kind }: Tick) =>
  kind === "skills"
    ? refWords(id)
    : (CATALOGUE.find(({ tick }) => tick.kind === kind && tick.id === id)
        ?.name ?? id);

const NODE_APPS = new Set<AppId>(["board", "agent-browser"]);

const nodeLine = (users: readonly string[]) =>
  users.length === 0
    ? "Node.js comes off unless devbox's own npm runs on it."
    : `Node.js stays, since ${listed(users)} ${users.length === 1 ? "runs" : "run"} on it.`;

/**
 * What the page asks before it takes one thing off a machine. Node.js stays while an app in `ticks`
 * runs on it, and while devbox's own npm does, which the page cannot see.
 */
export const takeOffWords = (name: string, ticks: Spec, tick: Tick) => {
  const asked = `Take ${tickName(tick)} off ${name}?`;

  if (tick.kind === "skills") {
    return `${asked} Add can bring it back.`;
  }

  if (tick.id === "node") {
    const users = ticks.apps.flatMap((id) =>
      NODE_APPS.has(id) ? [tickName({ id, kind: "apps" })] : []
    );

    return `${asked} ${nodeLine(users)}`;
  }

  return [
    asked,
    tick.id === "t3" ? `That ends every agent session on ${name}.` : null,
    "Its settings and data stay.",
  ]
    .filter((part) => part !== null)
    .join(" ");
};

const notIn = (refs: readonly SkillRef[], others: readonly SkillRef[]) =>
  refs.flatMap((ref) => (covers(others, ref) ? [] : [refWords(ref)]));

const are = (names: readonly string[], words: string) =>
  names.length === 0
    ? null
    : `${short(names)} ${names.length === 1 ? "is" : "are"} ${words}.`;

/**
 * What of a change is still to come: on its way while the machine works on it, or waiting where the
 * hub or the machine did not take it. Null where there is none.
 */
export const changeWords = (machine: Machine, state: SetupState) => {
  const isBusy = isWorking(state);
  const wants = ticksOf(state, chosenSpec(machine));

  if (wants === null || !(isBusy || isUnsent(state))) {
    return null;
  }

  const here = thingsHere(machine, state);
  const chosen = chosenSpec(machine);
  const skills = chosen?.skills ?? [];

  const isHere = ({ id, kind }: Listed["tick"]) =>
    here[kind].some((thing) => thing.id === id);

  const isNew = (tick: Listed["tick"]) =>
    isBusy || chosen === null || !isIn(chosen, tick);

  const coming = [
    ...CATALOGUE.flatMap(({ name, tick }) =>
      isIn(wants, tick) && isNew(tick) && !isHere(tick) ? [name] : []
    ),
    ...notIn(wants.skills, skills),
  ];

  const going = [
    ...[...here.agents, ...here.apps, ...here.tools].flatMap(
      ({ isGoing, name }) => (isGoing ? [name] : [])
    ),
    ...notIn(skills, wants.skills),
  ];

  const said = [
    are(coming, isBusy ? "on the way" : "not added yet"),
    are(going, isBusy ? "coming off" : "not taken off yet"),
  ].filter((words) => words !== null);

  return said.length === 0 ? null : said.join(" ");
};

/** What a machine chose and has not got, each as the tick that stops asking for it. */
export const ticksLacking = (machine: Machine, state: SetupState) => {
  const missing = shownDrift(machine, state)?.missing;

  return missing === undefined
    ? []
    : CATALOGUE.flatMap(({ tick }) => {
        const ids: readonly string[] = missing[tick.kind];

        return ids.includes(tick.id) && !isStoppedApp(machine, tick.id)
          ? [tick]
          : [];
      });
};
