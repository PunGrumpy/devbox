import { useSyncExternalStore } from "react";

import { PLACES, START, THINGS } from "./data";
import type { Agent, Copy, MachineId, Skill, Thing } from "./data";

interface State {
  readonly skills: readonly Skill[];
  readonly things: Record<MachineId, readonly Thing[]>;
  /** What was just done, in words, or null. */
  readonly said: string | null;
}

let state: State = { said: null, skills: START, things: THINGS };
const hears = new Set<() => void>();
let timer = 0;

const set = (next: Partial<State>) => {
  state = { ...state, ...next };
  for (const hear of hears) {
    hear();
  }
};

export const useShelf = () =>
  useSyncExternalStore(
    (hear) => {
      hears.add(hear);
      return () => hears.delete(hear);
    },
    () => state
  );

export const say = (said: string) => {
  clearTimeout(timer);
  set({ said });
  timer = window.setTimeout(() => set({ said: null }), 7000);
};

export const agentsOf = (id: MachineId) => PLACES.find((place) => place.id === id)?.agents ?? [];

/** Agents of a machine that has a skill, and do not see it. */
export const blindTo = (skill: Skill, id: MachineId): readonly Agent[] => {
  const copy = skill.on[id];
  return copy === undefined || skill.broken !== undefined ? [] : agentsOf(id).filter((agent) => !copy.sees.includes(agent));
};

const change = (names: ReadonlySet<string>, how: (skill: Skill) => Skill) => state.skills.map((skill) => (names.has(skill.name) ? how(skill) : skill));

export const link = (names: readonly string[], id: MachineId) => {
  set({
    skills: change(new Set(names), (skill) => {
      const copy = skill.on[id];
      return copy === undefined ? skill : { ...skill, on: { ...skill.on, [id]: { ...copy, own: undefined, sees: agentsOf(id) } } };
    }),
  });
  say(names.length === 1 ? `Every agent on ${id} sees ${names[0]} from its next start.` : `Every agent on ${id} sees all ${names.length} from its next start.`);
};

export const takeOff = (name: string, id: MachineId) => {
  set({
    skills: state.skills.flatMap((skill) => {
      if (skill.name !== name) {
        return [skill];
      }
      const { [id]: _, ...on } = skill.on;
      return Object.keys(on).length === 0 ? [] : [{ ...skill, on }];
    }),
  });
  say(`${name} is off ${id}.`);
};

export const giveTo = (names: readonly string[], id: MachineId) => {
  const copy = { days: 0, sees: agentsOf(id), text: "a" } satisfies Copy;
  set({ skills: change(new Set(names), (skill) => ({ ...skill, on: { ...skill.on, [id]: copy } })) });
  say(names.length === 1 ? `${names[0]} is on ${id}.` : `${names.length} skills are on ${id}.`);
};

export const nameSource = (names: readonly string[], source: string) => {
  set({ skills: change(new Set(names), (skill) => ({ ...skill, source })) });
  say(names.length === 1 ? `${names[0]} is from ${source} now. Any machine can have it.` : `${names.length} skills are from ${source} now. Any machine can have them.`);
};

export const evenOut = (name: string) => {
  set({ skills: change(new Set([name]), (skill) => ({ ...skill, on: Object.fromEntries(Object.entries(skill.on).map(([id, copy]) => [id, { ...copy, days: 0, text: "a" }])) })) });
  say(`${name} is the same on every machine that is on.`);
};

export const addSkill = (skill: Skill) => set({ skills: [...state.skills.filter(({ name }) => name !== skill.name), skill] });

export const addThing = (id: MachineId, thing: Thing) => set({ things: { ...state.things, [id]: [...state.things[id], thing] } });

export const dropThing = (id: MachineId, thing: Thing) => {
  set({ things: { ...state.things, [id]: state.things[id].filter((each) => each !== thing) } });
  say(`${thing.name} is off ${id}.`);
};

/** The machines that say what they have now, or said it last. */
const saying = PLACES.filter(({ state: how }) => how !== "old").map(({ id }) => id);

export const differs = ({ on }: Skill) => new Set(["desk", "laptop"].flatMap((id) => on[id as MachineId]?.text ?? [])).size > 1;
export const isUnseen = (skill: Skill, only: MachineId | null = null) => saying.some((id) => (only === null || only === id) && blindTo(skill, id).length > 0);
export const isNew = ({ on }: Skill, only: MachineId | null = null) => Object.entries(on).some(([id, { days }]) => (only === null || only === id) && days < 7);

/** Whether a newer text of it is on another machine. */
export const isOlder = (skill: Skill, id: MachineId) => {
  const [newest] = Object.values(skill.on).sort((a, b) => a.days - b.days);
  return differs(skill) && skill.on[id] !== undefined && skill.on[id]?.text !== newest?.text;
};

/** A folder that no agent can read is not a skill that lost its source. */
export const isLoose = ({ broken, source }: Skill) => source === null && broken === undefined;

export const FILTERS = [
  { key: "all", label: "All" },
  { key: "loose", label: "No source" },
  { key: "unseen", label: "Not seen" },
  { key: "differs", label: "Differs" },
  { key: "new", label: "New" },
  { key: "broken", label: "Broken" },
] as const;

export type Filter = (typeof FILTERS)[number]["key"];

export const passes = (skill: Skill, filter: Filter, only: MachineId | null = null) =>
  ({
    all: () => true,
    broken: () => skill.broken !== undefined,
    differs: () => differs(skill),
    loose: () => isLoose(skill),
    new: () => isNew(skill, only),
    unseen: () => isUnseen(skill, only),
  })[filter]();

export const holds = ({ about, name, source }: Skill, query: string) => {
  const word = query.trim().toLowerCase();
  return word === "" || name.toLowerCase().includes(word) || (source ?? "").toLowerCase().includes(word) || (about ?? "").toLowerCase().includes(word);
};

/** The skills by where they came from, the biggest first, then those without a source by their first word. */
export const groupsOf = (skills: readonly Skill[]) => {
  const repos = new Map<string, Skill[]>();
  const first = new Map<string, Skill[]>();

  for (const skill of skills.filter(({ broken }) => broken === undefined)) {
    const [at, key] = skill.source === null ? [first, skill.name.split("-")[0] ?? ""] : [repos, skill.source];
    at.set(key, [...(at.get(key) ?? []), skill]);
  }

  const big = [...first].filter(([, each]) => each.length > 2).sort((a, b) => b[1].length - a[1].length);
  const rest = [...first].filter(([, each]) => each.length <= 2).flatMap(([, each]) => each);

  const broken = skills.filter((skill) => skill.broken !== undefined);

  return {
    broken: broken.length === 0 ? [] : [{ key: "broken", label: "Folders no agent can read", skills: broken }],
    loose: [
      ...big.map(([word, each]) => ({ key: `${word}-`, label: `${word}-…`, skills: each })),
      ...(rest.length === 0 ? [] : [{ key: "rest", label: big.length === 0 ? "With no source" : "Other names", skills: rest }]),
    ],
    repos: [...repos].sort((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0])).map(([key, each]) => ({ key, label: key, skills: each })),
  };
};

export const listed = (words: readonly string[]) => (words.length < 2 ? (words[0] ?? "") : `${words.slice(0, -1).join(", ")} and ${words.at(-1)}`);
export const many = (count: number, one: string, more = `${one}s`) => `${count} ${count === 1 ? one : more}`;
export const held = (days: number) => (days === 0 ? "Put there just now." : days === 1 ? "There since yesterday." : `There for ${ago(days).replace(" ago", "")}.`);
export const ago = (days: number) => (days === 0 ? "just now" : days === 1 ? "yesterday" : days < 14 ? `${days} days ago` : days < 60 ? `${Math.round(days / 7)} weeks ago` : `${Math.round(days / 30)} months ago`);
