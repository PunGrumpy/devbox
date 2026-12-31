import { AccountToAdd } from "@devbox/machine/accounts.ts";
import { AGENTS } from "@devbox/machine/agent-list.ts";
import { APPS } from "@devbox/machine/app-list.ts";
import type { DotLists } from "@devbox/machine/dotfiles.ts";
import { skillRefOf } from "@devbox/machine/fields.ts";
import { accountOf } from "@devbox/machine/setup.ts";
import type {
  Thing,
  ThingAsked,
  ThingId,
  ThingKind,
} from "@devbox/machine/setup.ts";
import { notATool } from "@devbox/machine/tool-id.ts";
import { TOOLS } from "@devbox/machine/tool-list.ts";
import { Option, Result, Schema } from "effect";

const NAMES: ReadonlyMap<string, string> = new Map([
  ...AGENTS.map(({ id, name }) => [`agent/${id}`, name] as const),
  ...APPS.map(({ id, name }) => [`app/${id}`, name] as const),
  ...TOOLS.map(({ id, name }) => [`tool/${id}`, name] as const),
]);

/** What a hub calls a thing that is no account: a skill is its ref, and one it does not know its id. */
export const plainThing = (kind: ThingKind, id: string) =>
  ({
    kind,
    id,
    name: NAMES.get(`${kind}/${id}`) ?? id,
    about: null,
  }) satisfies Thing;

const accountIn = Schema.decodeUnknownOption(AccountToAdd);

const WHY = {
  agent: "One of the agents is none devbox knows.",
  app: "One of the apps is none devbox knows.",
  tool: "One of the tools has a name no machine takes.",
  skill: "One of the skills is not owner/repo or owner/repo@skill.",
  account:
    "One of the accounts is none a machine takes: it needs an id, a name and one of claudeAgent and codex.",
} satisfies Record<ThingKind, string>;

const isFit = ({ id, kind }: ThingId) => {
  if (kind === "account") {
    return Option.isSome(accountIn({ ...accountOf(id), name: "A name" }));
  }

  return kind === "skill"
    ? Result.isSuccess(skillRefOf(id))
    : NAMES.has(`${kind}/${id}`) ||
        (kind === "tool" && notATool(id) === undefined);
};

/** Why no request may name one of `things`, by the patterns `copy` has, or null when each may be. */
export const thingsTrouble = (things: readonly ThingId[]) => {
  const bad = things.find((thing) => !isFit(thing));

  return bad === undefined ? null : WHY[bad.kind];
};

/** `asked` as the hub keeps it: an account by the name it came with, and any other by its own. */
export const thingOf = ({ about = null, id, kind, name }: ThingAsked) => {
  if (kind !== "account") {
    return isFit({ id, kind })
      ? Result.succeed<Thing>(plainThing(kind, id))
      : Result.fail(WHY[kind]);
  }

  const sent = { ...accountOf(id), name };

  return Option.match(
    accountIn(about === null ? sent : { ...sent, color: about }),
    {
      onNone: () => Result.fail(WHY.account),
      onSome: (taken) =>
        Result.succeed<Thing>({ id, kind, about, name: taken.name }),
    }
  );
};

/** The agents, skills and tools of a version of dotfiles, as things of its setup. */
export const thingsIn = ({ agents, skills, tools }: DotLists) => [
  ...agents.map((id) => plainThing("agent", id)),
  ...tools.map((id) => plainThing("tool", id)),
  ...skills.map((id) => plainThing("skill", id)),
];

const MOST_NAMED = 40;

/** `words` in one text for the record, which names the first and counts the others. */
export const listOf = (words: readonly string[]) =>
  words.length > MOST_NAMED
    ? `${words.slice(0, MOST_NAMED).join(",")},+${words.length - MOST_NAMED}`
    : words.join(",");

/** The ids of `things` for the record. An account goes by its own id, as its name may be an email. */
export const idsOf = (things: readonly ThingId[] = []) =>
  listOf(
    things.map(({ id, kind }) => (kind === "account" ? accountOf(id).id : id))
  );
