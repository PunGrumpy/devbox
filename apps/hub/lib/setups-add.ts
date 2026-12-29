import type { AccountDriver } from "@/lib/copy-ask";
import type { Machine } from "@/lib/machines";
import { AGENTS, APPS, TOOLS } from "@/lib/recipe";
import {
  calledOf,
  holdsWords,
  namesIt,
  repoIn,
  thingKey,
  thingsIn,
} from "@/lib/setups-view";
import type { SetupView } from "@/lib/setups-view";
import { covers, refsOf } from "@/lib/skills";
import type { SkillRef } from "@/lib/skills";

import { accountOf, accountThingId } from "../../../packages/machine/src/setup";
import type {
  Setup,
  Thing,
  ThingKind,
} from "../../../packages/machine/src/setup";

const LISTS = { agent: AGENTS, app: APPS, tool: TOOLS } as const;

/** The things a person can add without naming them: what some machine has, then what devbox installs. */
export const offeredOf = (
  setup: Setup,
  { alone, found }: Pick<SetupView, "alone" | "found">,
  kind: ThingKind
) => {
  const own =
    kind === "account" || kind === "skill"
      ? []
      : LISTS[kind].map(({ id, name }) => ({ about: null, id, kind, name }));

  const offered = new Map<string, Thing>();

  for (const thing of [
    ...found.map((row) => row.thing),
    ...alone.map((row) => row.thing),
    ...own,
  ]) {
    const key = thingKey(thing);

    if (
      thing.kind === kind &&
      !offered.has(key) &&
      !namesIt(thingsIn(setup), thing)
    ) {
      offered.set(key, thing);
    }
  }

  return [...offered.values()].toSorted((a, b) =>
    kind === "account" || kind === "skill"
      ? calledOf(a).localeCompare(calledOf(b))
      : 0
  );
};

/** `things` as a search leaves them. */
export const searched = (things: readonly Thing[], query: string) =>
  query.trim() === ""
    ? things
    : things.filter((thing) => holdsWords(thing, query));

/** A skill as a setup holds it. */
export const skillThing = (ref: SkillRef) =>
  ({ about: null, id: ref, kind: "skill", name: ref }) satisfies Thing;

/** Whether `things` bring the skill already, by itself or with its whole repo. */
export const bringsSkill = (things: readonly Thing[], ref: SkillRef) =>
  covers(
    refsOf(things.flatMap(({ id, kind }) => (kind === "skill" ? [id] : []))),
    ref
  );

/** What each driver's agent is called where a person makes an account. */
export const DRIVER_NAME = {
  claudeAgent: "Claude Code",
  codex: "Codex",
} satisfies Record<AccountDriver, string>;

const MAX_NAME = 64;

const slugOf = (name: string) =>
  (name.toLowerCase().match(/[a-z0-9]+/gu) ?? []).join("_").slice(0, 32);

const accountsIn = (
  setup: Setup,
  picked: readonly Thing[],
  machines: readonly Machine[]
) => [
  ...[...setup.things, ...picked].flatMap((thing) =>
    thing.kind === "account"
      ? [{ ...accountOf(thing.id), name: thing.name }]
      : []
  ),
  ...machines.flatMap(({ accounts = [], copying }) => [
    ...accounts,
    ...(copying?.rest ?? []),
  ]),
];

/** Why no account of the agent can be called `name`, or null when one can. */
export const accountWhyNot = (
  setup: Setup,
  picked: readonly Thing[],
  { driver, name }: { readonly driver: AccountDriver; readonly name: string }
) => {
  const typed = name.trim();

  if (typed === "") {
    return "Give it a name.";
  }

  if (typed.length > MAX_NAME) {
    return `A name has up to ${MAX_NAME} characters.`;
  }

  return [...thingsIn(setup), ...picked].some(
    (thing) =>
      thing.kind === "account" &&
      accountOf(thing.id).driver === driver &&
      thing.name.trim().toLowerCase() === typed.toLowerCase()
  )
    ? `${setup.name} has a ${DRIVER_NAME[driver]} account with that name already.`
    : null;
};

/**
 * A new account as a setup holds it, with an id that no account of the hub has: T3 Code calls the
 * same id the same account.
 */
export const accountThing = (
  setup: Setup,
  picked: readonly Thing[],
  machines: readonly Machine[],
  { driver, name }: { readonly driver: AccountDriver; readonly name: string }
) => {
  const taken = new Set(
    accountsIn(setup, picked, machines).map(({ id }) => id.toLowerCase())
  );

  const slug = slugOf(name);
  const first = `${driver}_${slug === "" ? "account" : slug}`;
  let id = first;
  let at = 1;

  while (taken.has(id.toLowerCase())) {
    at += 1;
    id = `${first}_${at}`;
  }

  return {
    about: null,
    id: accountThingId({ driver, id }),
    kind: "account",
    name: name.trim(),
  } satisfies Thing;
};

/** `picked` with `thing` in it, or without it where it was. */
export const flipped = (picked: readonly Thing[], thing: Thing) => {
  const rest = picked.filter((each) => thingKey(each) !== thingKey(thing));

  return rest.length === picked.length ? [...picked, thing] : rest;
};

/** The whole repos that `things` bring skills from. */
export const reposOf = (things: readonly Thing[]) => [
  ...new Set(things.flatMap((thing) => repoIn(thing) ?? [])),
];
