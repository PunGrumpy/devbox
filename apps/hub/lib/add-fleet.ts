import { thingsHere } from "@/lib/has";
import type { Machine } from "@/lib/machines";
import { otherTool } from "@/lib/mise-tools";
import type { MiseTools } from "@/lib/mise-tools";
import { isOther } from "@/lib/other-tools";
import { AGENTS, APPS } from "@/lib/recipe";
import { chosenSpec, reportOf, setupStart } from "@/lib/setup";
import type { SetupState } from "@/lib/setup";
import { thingKey } from "@/lib/setups-view";
import { repoOf, skillOf, skillRefOf } from "@/lib/skills";
import type { SkillRef } from "@/lib/skills";
import type { SkillsAnswer, SkillsList } from "@/lib/skills-list";

import type { Thing } from "../../../packages/machine/src/setup";

/** What Add reads of a machine's list of skills. */
export interface ToldSkills {
  readonly knowsSources: boolean;
  readonly skills: readonly Pick<
    SkillsList["skills"][number],
    "broken" | "name" | "source"
  >[];
}

/** The lists the hub keeps, by machine. One with no list has null, or is not among them. */
export type ToldLists = ReadonlyMap<string, ToldSkills | null>;

/** The list of each machine in the hub's answer to a question about the skills of `name`. */
export const listsIn = (
  name: string,
  { list, others }: Pick<SkillsAnswer, "list" | "others">
) =>
  new Map<string, ToldSkills | null>([
    [name, list],
    ...others.map((each) => [each.machine, each.list] as const),
  ]) satisfies ToldLists;

/** Something your machines have, and which of them. */
export interface FleetThing {
  readonly on: readonly string[];
  readonly thing: Thing;
}

/** A skill that nothing can add, since it has no source that devbox can add it from. */
export interface LooseSkill {
  readonly hasSource: boolean;
  readonly name: string;
  readonly on: readonly string[];
}

/** What your machines have, each thing once. */
export interface Fleet {
  readonly loose: readonly LooseSkill[];
  readonly things: readonly FleetThing[];
}

/** What a place has or was asked to get, which Add does not offer for it. */
export interface Holds {
  readonly keys: ReadonlySet<string>;
  /** The skills there by name, each with its repo, or null where none is known. */
  readonly named: ReadonlyMap<string, string | null>;
  readonly things: readonly Thing[];
}

const OURS = new Set<string>([...AGENTS, ...APPS].map(({ id }) => id));

const KIND_OF = { agents: "agent", apps: "app", tools: "tool" } as const;

/** A skill as Add and a setup hold it. */
export const skillThing = (ref: SkillRef) =>
  ({ about: null, id: ref, kind: "skill", name: ref }) satisfies Thing;

const usable = ({ skills }: ToldSkills) =>
  skills.filter(({ broken }) => broken === null);

const refFrom = ({ name, source }: ToldSkills["skills"][number]) =>
  source === null ? null : skillRefOf(`${source}@${name}`);

const refsTold = (list: ToldSkills) =>
  usable(list).flatMap((skill) => refFrom(skill) ?? []);

/** The keys of `things`, for `holdsIt`. */
export const keysOf = (things: readonly Thing[]) =>
  new Set(things.map(thingKey)) satisfies ReadonlySet<string>;

/** Whether `keys` have a thing, a skill by itself or by its whole repo. */
export const holdsIt = (keys: ReadonlySet<string>, thing: Thing) => {
  const key = thingKey(thing);

  return (
    keys.has(key) ||
    (thing.kind === "skill" && keys.has(key.split("@")[0] ?? key))
  );
};

const byMise = (thing: Thing, mise: MiseTools | null) => {
  if (!isOther(thing)) {
    return thing;
  }

  const id = mise?.idOf(thing.id) ?? null;

  return id === null ? null : otherTool(id);
};

/**
 * What a place holds: `things`, and every skill of its own `list` where it has one. A tool goes by the
 * name mise has for it, since a person may have installed it by a second one, such as `rg` for ripgrep.
 */
export const holdsOf = (
  things: readonly Thing[],
  list: ToldSkills | null = null,
  mise: MiseTools | null = null
) => {
  const named = new Map<string, string | null>();
  const told = list === null ? [] : usable(list);

  for (const { id, kind } of things) {
    const ref = kind === "skill" ? skillRefOf(id) : null;
    const name = ref === null ? null : skillOf(ref);

    if (ref !== null && name !== null) {
      named.set(name, repoOf(ref));
    }
  }

  for (const { name, source } of told) {
    named.set(name, source ?? named.get(name) ?? null);
  }

  const all = [
    ...things.map((thing) => byMise(thing, mise) ?? thing),
    ...told.flatMap((skill) => {
      const ref = refFrom(skill);

      return ref === null ? [] : [skillThing(ref)];
    }),
  ];

  const once = new Map(all.map((thing) => [thingKey(thing), thing]));

  return {
    named,
    keys: new Set(once.keys()),
    things: [...once.values()],
  } satisfies Holds;
};

/** The agents and apps on a machine that devbox knows, and every tool of mise's there. */
export const partsOn = (machine: Machine, state: SetupState) => {
  const here = thingsHere(machine, state);

  return (["agents", "apps", "tools"] as const).flatMap((kind) =>
    here[kind].flatMap(({ id, name }) =>
      kind === "tools" || OURS.has(id)
        ? [{ id, name, about: null, kind: KIND_OF[kind] } satisfies Thing]
        : []
    )
  );
};

const chosenRefs = (machine: Machine) => chosenSpec(machine)?.skills ?? [];

const skillsOn = (machine: Machine, list: ToldSkills | null) => {
  if (list === null) {
    return { loose: [], refs: chosenRefs(machine) };
  }

  const refs = list.knowsSources ? refsTold(list) : chosenRefs(machine);

  return {
    refs,
    loose: usable(list).filter((skill) =>
      list.knowsSources
        ? refFrom(skill) === null
        : !refs.some((ref) => skillOf(ref) === skill.name)
    ),
  };
};

/**
 * What `machines` have, with the ones that have each. Skills come from the lists in `lists`, whoever
 * put them there. A machine that sent none, or that cannot say where its skills are from, gives the
 * ones chosen for it. `more` is what else is known of them. A tool outside devbox's own list is among
 * them once `mise` is there to know it, whoever installed it.
 */
export const fleetOf = (
  machines: readonly Machine[],
  lists: ToldLists,
  more: readonly { readonly machine: string; readonly thing: Thing }[] = [],
  mise: MiseTools | null = null
) => {
  const things = new Map<string, FleetThing>();
  const loose = new Map<string, LooseSkill>();

  const add = (found: Thing, machine: string) => {
    const thing = byMise(found, mise);

    if (thing === null) {
      return;
    }

    const key = thingKey(thing);
    const before = things.get(key);

    if (before?.on.includes(machine) !== true) {
      things.set(key, {
        on: [...(before?.on ?? []), machine],
        thing: before?.thing ?? thing,
      });
    }
  };

  for (const machine of machines) {
    const { name } = machine;
    const skills = skillsOn(machine, lists.get(name) ?? null);

    for (const thing of [
      ...partsOn(machine, setupStart(reportOf(machine))),
      ...skills.refs.map(skillThing),
    ]) {
      add(thing, name);
    }

    for (const skill of skills.loose) {
      const before = loose.get(skill.name);

      loose.set(skill.name, {
        hasSource: before?.hasSource === true || skill.source !== null,
        name: skill.name,
        on: [...(before?.on ?? []), name],
      });
    }
  }

  for (const { machine, thing } of more) {
    add(thing, machine);
  }

  return {
    loose: [...loose.values()],
    things: [...things.values()],
  } satisfies Fleet;
};
