import { appsOf } from "@/lib/apps";
import type { AppView } from "@/lib/apps";
import { countText, listed } from "@/lib/count";
import { isSettingUp, isStoppedApp } from "@/lib/drift";
import { t3Answers } from "@/lib/machines";
import type { Machine } from "@/lib/machines";
import {
  AGENTS,
  APPS,
  toggled,
  toolName,
  TOOLS,
  toolsInOrder,
} from "@/lib/recipe";
import type { AppId, Spec, Tick, ToolId } from "@/lib/recipe";
import {
  askedSpec,
  canSayWhose,
  chosenSpec,
  isWaiting,
  isWorking,
  shownDrift,
  ticksOf,
} from "@/lib/setup";
import type { SetupState } from "@/lib/setup";
import {
  isLockedTick,
  isOwnChange,
  isUnsent,
  specBefore,
} from "@/lib/setup-change";
import { coveredBy, covers, refWords } from "@/lib/skills";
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
}

const PROGRAMS: readonly Listed[] = [
  ...AGENTS.map(({ id, name }) => ({
    tick: { id, kind: "agents" } satisfies Tick,
    name,
  })),
  ...APPS.map(({ id, name }) => ({
    tick: { id, kind: "apps" } satisfies Tick,
    name,
  })),
];

const TOOL_IDS: readonly ToolId[] = TOOLS.map(({ id }) => id);

const withToolsOf = (specs: readonly (Pick<Spec, "tools"> | null)[]) => [
  ...PROGRAMS,
  ...toolsInOrder([
    ...TOOL_IDS,
    ...specs.flatMap((spec) => spec?.tools ?? []),
  ]).map(
    (id) =>
      ({ name: toolName(id), tick: { id, kind: "tools" } }) satisfies Listed
  ),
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

const t3App = (machine: Machine, isExpected: boolean) => {
  const { state, t3 } = machine;

  return t3 === null && !isExpected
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

const goingNote = (state: SetupState, tick: Tick) => {
  if (!isWorking(state)) {
    return "not taken off yet";
  }

  return isInOne([askedSpec(state)], tick) ? "comes off next" : "coming off";
};

const stoppedNote = (id: string) =>
  id === "t3" ? "not answering" : "not running";

const T3 = { id: "t3", kind: "apps" } satisfies Tick;

const isInOne = (specs: readonly (Spec | null)[], tick: Tick) =>
  specs.some((spec) => spec !== null && isIn(spec, tick));

const viewOf = (machine: Machine, state: SetupState, wants: Spec) => {
  const { installed } = machine;
  const chosen = chosenSpec(machine);
  const asked = askedSpec(state);
  const isOurs = isOwnChange(machine, state);
  const isBusy = isOurs || isSettingUp(machine);
  const isSure = isOurs ? state.isSure : canSayWhose(machine);

  const wasThere = (tick: Tick) =>
    isBusy ? isOurs && isInOne([state.before], tick) : isInOne([chosen], tick);

  const apps = new Map(
    [...t3App(machine, wasThere(T3)), ...appsOf(machine)].map((app) => [
      app.id,
      app,
    ])
  );

  const isChosen = (tick: Tick) =>
    isInOne([chosen, asked, specBefore(state)], tick);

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

  const isAsked = (tick: Tick) =>
    isInOne([wants, isOurs ? state.before : null], tick) ||
    isChosen(tick) ||
    isLockedTick(machine, tick);

  const isOwn = (tick: Tick) => isSure && tick.id !== "node" && !isAsked(tick);

  const isGoing = (tick: Tick) => !isIn(wants, tick) && isChosen(tick);

  const noteOf = (tick: Tick) => {
    if (isIn(wants, tick)) {
      if (tick.kind === "tools" && installed?.tools === null) {
        return "not checked";
      }

      return (!isBusy || wasThere(tick)) &&
        apps.get(tick.id)?.state === "stopped"
        ? stoppedNote(tick.id)
        : null;
    }

    if (isGoing(tick)) {
      return goingNote(state, tick);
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
 * each. A machine that does not say what is installed has what it chose. An app or a tool this page
 * does not know goes by its id. What a machine chose and lacks is not among them.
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

  const seen = withToolsOf([
    wants,
    chosenSpec(machine),
    askedSpec(state),
    specBefore(state),
    { tools: machine.installed?.tools ?? [] },
  ]);

  for (const { name, tick } of seen) {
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

const skillsHeld = (machine: Machine, state: SetupState) => {
  const chosen = chosenSpec(machine)?.skills ?? [];
  const before = specBefore(state)?.skills ?? [];
  const isChosen = coveredBy(chosen);

  return isWorking(state)
    ? before
    : [...chosen, ...before.filter((ref) => !isChosen(ref))];
};

/** The skills chosen for a machine, which are the ones the hub can name. */
export const skillsChosen = (machine: Machine, state: SetupState) => {
  const wants = ticksOf(state, chosenSpec(machine));

  return skillsHeld(machine, state).map((ref) => {
    const tick = { id: ref, kind: "skills" } satisfies Tick;
    const isWanted = wants === null || isIn(wants, tick);

    return {
      ref,
      note: isWanted ? null : goingNote(state, tick),
      tick: isWanted ? tick : null,
    } satisfies HereSkill;
  });
};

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
export const tickName = ({ id, kind }: Tick) => {
  if (kind === "skills") {
    return refWords(id);
  }

  return kind === "tools"
    ? toolName(id)
    : (PROGRAMS.find(({ tick }) => tick.kind === kind && tick.id === id)
        ?.name ?? id);
};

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

const said = (names: readonly string[], one: string, many: string) =>
  names.length === 0
    ? null
    : `${short(names)} ${names.length === 1 ? one : many}.`;

const sentenceOf = (parts: readonly (string | null)[]) => {
  const words = parts.filter((part) => part !== null);

  return words.length === 0 ? null : words.join(" ");
};

const goingOf = (machine: Machine, state: SetupState) => {
  const { agents, apps, tools } = thingsHere(machine, state);

  return [
    ...[...agents, ...apps, ...tools].flatMap(({ isGoing, name, note }) =>
      isGoing ? [{ name, note }] : []
    ),
    ...skillsChosen(machine, state).flatMap(({ note, ref }) =>
      note === null ? [] : [{ note, name: refWords(ref) }]
    ),
  ];
};

const newIn = (spec: Spec, isNew: (tick: Tick) => boolean) => [
  ...withToolsOf([spec]).flatMap(({ name, tick }) =>
    isIn(spec, tick) && isNew(tick) ? [name] : []
  ),
  ...spec.skills.flatMap((id) =>
    isNew({ id, kind: "skills" }) ? [refWords(id)] : []
  ),
];

/**
 * What of a change is still to come: on its way while the machine works on it, next where it waits
 * for that, or not taken where the hub or the machine did not. Null where there is none.
 */
export const changeWords = (machine: Machine, state: SetupState) => {
  const chosen = chosenSpec(machine);
  const wants = ticksOf(state, chosen);

  if (wants === null || !(isWorking(state) || isUnsent(state))) {
    return null;
  }

  const here = thingsHere(machine, state);
  const isHeld = coveredBy(skillsHeld(machine, state));
  const going = goingOf(machine, state);

  const goingAs = (note: string) =>
    going.flatMap((each) => (each.note === note ? [each.name] : []));

  const isHere = ({ id, kind }: Tick) =>
    kind === "skills"
      ? isHeld(id)
      : here[kind].some((thing) => thing.id === id);

  const asked = askedSpec(state);

  if (!isWorking(state) || asked === null) {
    const coming = newIn(
      wants,
      (tick) => !isInOne([chosen], tick) && !isHere(tick)
    );

    return sentenceOf([
      said(coming, "is not added yet", "are not added yet"),
      said(
        goingAs("not taken off yet"),
        "is not taken off yet",
        "are not taken off yet"
      ),
    ]);
  }

  const coming =
    state.request.phase === "due" ? [] : newIn(asked, (tick) => !isHere(tick));

  const next = newIn(wants, (tick) => !isIn(asked, tick));

  return sentenceOf([
    said(coming, "is on the way", "are on the way"),
    said(goingAs("coming off"), "is coming off", "are coming off"),
    said(next, "is added next", "are added next"),
    said(goingAs("comes off next"), "comes off next", "come off next"),
    isWaiting(state)
      ? `Stay on ${machine.name}'s page until then, or what waits is lost.`
      : null,
  ]);
};

/** What a machine chose and has not got, each as the tick that stops asking for it. */
export const ticksLacking = (machine: Machine, state: SetupState) => {
  const missing = shownDrift(machine, state)?.missing;

  return missing === undefined
    ? []
    : withToolsOf([missing]).flatMap(({ tick }) => {
        const ids: readonly string[] = missing[tick.kind];

        return ids.includes(tick.id) && !isStoppedApp(machine, tick.id)
          ? [tick]
          : [];
      });
};
