import { actionsHere } from "@devbox/daemon/actions.ts";
import type { Fields } from "@devbox/machine/signed.ts";
import { linkFields, LinkTold } from "@devbox/machine/skill-link.ts";
import type { LinkAct, LinkAsk, Places } from "@devbox/machine/skill-link.ts";
import type { SkillsList } from "@devbox/machine/skills-list.ts";
import { Effect, Option } from "effect";
import { constVoid } from "effect/Function";

import { cleanReader } from "../../src/clean/reader.ts";
import { newSkillsReader } from "../../src/machine/skills-here.ts";
import type { FakeMachine } from "./host.ts";
import { readJson } from "./json.ts";
import { runWith } from "./run.ts";
import type { SkillsAnswer } from "./skill-lists.ts";
import { listFrom } from "./skill-lists.ts";

/** What `m` answers a hub that asks it to link skills with `fields`, as its spoke does. */
export const askedToLink = async (
  m: FakeMachine,
  fields: Fields,
  hasMore = false
) => {
  const { value } = await runWith(
    m,
    Effect.scoped(
      Effect.gen(function* () {
        const actions = yield* actionsHere({
          cleanReader,
          home: m.home,
          skillsReader: newSkillsReader(),
          untrust: constVoid,
          who: "spoke",
        });

        const link = actions.get("link");

        if (link === undefined) {
          throw new Error("a spoke has no action for link");
        }

        const { body, status } = yield* link({
          fields,
          hasMore,
          hubUrl: Option.none(),
          key: "",
          via: "socket",
        });

        return { status, body: JSON.stringify(body) } satisfies SkillsAnswer;
      })
    )
  );

  return value;
};

const placesOf = (names: readonly string[] | "all", all: readonly string[]) =>
  (names === "all"
    ? "all"
    : names.map((name) => all.indexOf(name))) satisfies Places;

/** Which skills and accounts a press names. */
export interface Press {
  readonly skills?: readonly string[] | "all";
  readonly accounts?: readonly string[] | "all";
}

/** A press on `list`, by the names of the skills and the accounts. */
export const pressAsk = (
  { accounts, rev, skills }: SkillsList,
  act: LinkAct,
  press: Press = {}
) =>
  ({
    act,
    rev,
    skills: placesOf(
      press.skills ?? "all",
      skills.map(({ name }) => name)
    ),
    accounts: placesOf(press.accounts ?? "all", accounts),
  }) satisfies LinkAsk;

/** A press on the newest list of `m`, and what the machine told of it. */
export const press = async (
  m: FakeMachine,
  act: LinkAct,
  picked: Press = {}
) => {
  const { list } = await listFrom(m);

  const { body, status } = await askedToLink(
    m,
    linkFields(pressAsk(list, act, picked))
  );

  if (status !== 200) {
    throw new Error(`the machine answered ${status}: ${body}`);
  }

  return readJson(LinkTold, body);
};
