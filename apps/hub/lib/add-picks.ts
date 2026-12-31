import { holdsIt, keysOf, skillThing } from "@/lib/add-fleet";
import type { Holds } from "@/lib/add-fleet";
import { countText, listed } from "@/lib/count";
import { isOther } from "@/lib/other-tools";
import { AGENTS, APPS, toolIdOf, toolName, toolsInOrder } from "@/lib/recipe";
import type { Spec, Tick } from "@/lib/recipe";
import { calledOf, isWholeRepo, repoIn, thingKey } from "@/lib/setups-view";
import { skillRefOf } from "@/lib/skills";

import type { Thing } from "../../../packages/machine/src/setup";

/**
 * `picked` with `thing` in it, or without it where it was. A whole repo takes the place of its single
 * skills, and brings those that a person ticks after it.
 */
export const pickedWith = (picked: readonly Thing[], thing: Thing) => {
  const key = thingKey(thing);
  const own = keysOf([thing]);

  if (picked.some((each) => thingKey(each) === key)) {
    return picked.filter((each) => thingKey(each) !== key);
  }

  return holdsIt(keysOf(picked), thing)
    ? picked
    : [...picked.filter((each) => !holdsIt(own, each)), thing];
};

/** What of `picked` the place did not get in the meantime. */
export const stillPicked = (picked: readonly Thing[], { keys }: Holds) =>
  picked.filter((thing) => !holdsIt(keys, thing));

const NAMED = 6;

/** What a person should know of the tools from mise among `picked`, or null where there are none. */
export const miseWords = (picked: readonly Thing[]) => {
  const names = picked.flatMap((thing) => (isOther(thing) ? [thing.id] : []));

  if (names.length === 0) {
    return null;
  }

  const isOne = names.length === 1;

  const what =
    names.length > NAMED ? `these ${countText(names.length)}` : listed(names);

  return `A tool runs as you. mise gets ${what} from where ${isOne ? "its" : "their"} makers publish ${isOne ? "it" : "them"}, and what it checks of the download depends on the tool.`;
};

/** What a person should know of the skills among `picked`, or null where there are none. */
export const fromWords = (picked: readonly Thing[]) => {
  const all = picked.flatMap((thing) => repoIn(thing) ?? []);
  const repos = [...new Set(all)];

  if (repos.length === 0) {
    return null;
  }

  const who = all.length === 1 ? "This one is" : "These are";

  const whose =
    repos.length > NAMED ? `${countText(repos.length)} repos` : listed(repos);

  return `Your agents do what a skill says. ${who} from ${whose}.`;
};

/** A thing with its repo, for where its name alone could be another's. */
export const fullNameOf = (thing: Thing) => {
  const repo = repoIn(thing);
  const name = isWholeRepo(thing) ? "every skill" : calledOf(thing);

  return repo === null ? name : `${name} from ${repo}`;
};

/** The names two of `picked` share. */
export const namesTwice = (picked: readonly Thing[]) => {
  const names = picked.map(calledOf);

  return new Set(names.filter((name, at) => names.indexOf(name) !== at));
};

const TICKS = new Map<string, Tick>([
  ...AGENTS.map(({ id }) => [`agent/${id}`, { id, kind: "agents" }] as const),
  ...APPS.map(({ id }) => [`app/${id}`, { id, kind: "apps" }] as const),
]);

const tickOf = (thing: Thing) => {
  const tool = thing.kind === "tool" ? toolIdOf(thing.id) : null;

  return tool === null
    ? TICKS.get(thingKey(thing))
    : ({ id: tool, kind: "tools" } satisfies Tick);
};

/** What a person picked as a machine is asked for it. */
export const ticksIn = (picked: readonly Thing[]) =>
  picked.flatMap((thing) => {
    const ref = thing.kind === "skill" ? skillRefOf(thing.id) : null;
    const tick = tickOf(thing);

    if (ref !== null) {
      return [{ id: ref, kind: "skills" } satisfies Tick];
    }

    return tick === undefined ? [] : [tick];
  });

/** What a machine is asked for as things, in the order the page shows them. */
export const thingsOf = ({ agents, apps, skills, tools }: Spec) => {
  const ids = { agent: agents, app: apps } as const;
  const lists = { agent: AGENTS, app: APPS } as const;

  return [
    ...(["agent", "app"] as const).flatMap((kind) => {
      const asked = new Set<string>(ids[kind]);

      return lists[kind].flatMap(({ id, name }) =>
        asked.has(id) ? [{ about: null, id, kind, name } satisfies Thing] : []
      );
    }),
    ...toolsInOrder(tools).map(
      (id) =>
        ({ id, about: null, kind: "tool", name: toolName(id) }) satisfies Thing
    ),
    ...skills.map(skillThing),
  ];
};
