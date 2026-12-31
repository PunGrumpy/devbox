import { withChoices } from "@devbox/daemon/apply.ts";
import { listsHere } from "@devbox/daemon/chosen.ts";
import type { Lists } from "@devbox/daemon/copy.ts";
import { agentName, isAgentId, normalize } from "@devbox/machine/agents.ts";
import { lastSetUp } from "@devbox/machine/config.ts";
import type { State } from "@devbox/machine/dotfiles-here.ts";
import type { DotLists } from "@devbox/machine/dotfiles.ts";
import { skillRefOf } from "@devbox/machine/fields.ts";
import { Host } from "@devbox/machine/host.ts";
import {
  covers,
  normalizeRefs,
  refText,
  sameRef,
  skillsFlagValue,
} from "@devbox/machine/skill-refs.ts";
import { readTool, toolName } from "@devbox/machine/tool-list.ts";
import { normalizeTools } from "@devbox/machine/tools.ts";
import { Effect, Option, Result } from "effect";

const refsIn = (words: readonly string[]) =>
  words.flatMap((word) =>
    Result.match(skillRefOf(word), {
      onFailure: () => [],
      onSuccess: (ref) => [ref],
    })
  );

const toolsIn = (words: readonly string[]) =>
  normalizeTools(
    words.flatMap((word) =>
      Result.match(readTool(word), {
        onFailure: () => [],
        onSuccess: (id) => [id],
      })
    )
  );

const known = (
  { agents, skills, tools }: DotLists,
  notTaken: readonly string[]
) => {
  const knows = {
    agents: agents.filter(isAgentId),
    skills: refsIn(skills),
    tools: toolsIn(tools.filter((word) => !notTaken.includes(word))),
  };

  return {
    ...knows,
    unknown: [
      ...agents.filter((word) => !isAgentId(word)),
      ...skills.filter((word) => refsIn([word]).length === 0),
      ...tools.filter(
        (word) => notTaken.includes(word) || toolsIn([word]).length === 0
      ),
    ],
  };
};

export const NO_LISTS: DotLists = { agents: [], skills: [], tools: [] };

const isEmpty = ({ agents, skills, tools }: DotLists) =>
  agents.length + skills.length + tools.length === 0;

const without = (words: readonly string[], gone: readonly string[]) =>
  words.filter((word) => !gone.includes(word));

/**
 * What a set does to the lists of a machine that has `had` and to which an earlier set brought `brought`.
 * `unknown` are words this devbox does not know, which it leaves out, as it does the tools its mise
 * does not take, `notTaken`.
 */
export const listsFor = (
  set: DotLists,
  had: Pick<Lists, "agents" | "skills" | "tools">,
  brought: DotLists = NO_LISTS,
  notTaken: readonly string[] = []
) => {
  const wants = known(set, notTaken);

  const add = {
    agents: wants.agents.filter((id) => !had.agents.includes(id)),
    skills: wants.skills.filter((ref) => !covers(had.skills, ref)).map(refText),
    tools: wants.tools.filter((id) => !had.tools.includes(id)),
  } satisfies DotLists;

  const remove = {
    agents: without(brought.agents, set.agents).filter((id) =>
      had.agents.some((each) => each === id)
    ),
    skills: without(brought.skills, set.skills).filter((word) =>
      refsIn([word]).some((ref) =>
        had.skills.some((each) => sameRef(each, ref))
      )
    ),
    tools: without(brought.tools, set.tools).filter((id) =>
      had.tools.some((each) => each === id)
    ),
  } satisfies DotLists;

  const stays = (key: keyof DotLists) => [
    ...brought[key].filter((word) => set[key].includes(word)),
    ...add[key],
  ];

  return {
    unknown: wants.unknown,
    owed: isEmpty(add) && isEmpty(remove) ? null : { add, remove },
    brought: {
      agents: stays("agents"),
      skills: stays("skills"),
      tools: stays("tools"),
    } satisfies DotLists,
  };
};

/** Names of what is in `lists`, as a person knows them. */
export const listed = ({ agents, skills, tools }: DotLists) => [
  ...agents.filter(isAgentId).map(agentName),
  ...toolsIn(tools).map(toolName),
  ...skills,
];

const flagOf = (ids: readonly string[]) => ids.join(",") || "none";

/**
 * Has `devbox up` add and take off what a set asks for, with the flags of its last run, and gives the
 * status it ended with. None where no `devbox up` has set this machine up.
 */
export const bringLists = (
  home: string,
  { add, remove }: NonNullable<State["owed"]>,
  restart: boolean
) =>
  Effect.gen(function* () {
    const host = yield* Host;
    const setUp = yield* lastSetUp(home);

    if (Option.isNone(setUp)) {
      return Option.none<number>();
    }

    const had = yield* listsHere(home);
    const gone = refsIn(remove.skills);

    const skills = [
      ...had.skills.filter((ref) => !gone.some((each) => sameRef(each, ref))),
      ...refsIn(add.skills),
    ];

    const up = withChoices(setUp.value.up, {
      apps: flagOf(had.apps),
      agents: flagOf(
        normalize([
          ...had.agents.filter((id) => !remove.agents.includes(id)),
          ...add.agents.filter(isAgentId),
        ])
      ),
      tools: flagOf(
        normalizeTools([
          ...had.tools.filter((id) => !remove.tools.includes(id)),
          ...toolsIn(add.tools),
        ])
      ),
      skills:
        add.skills.length + remove.skills.length === 0
          ? null
          : skillsFlagValue(normalizeRefs(skills)),
    });

    const goes = [...remove.agents, ...remove.tools, ...remove.skills];

    const ran = yield* host.run(
      [
        ...host.self,
        "up",
        ...up,
        ...(goes.length === 0 ? [] : ["--remove", goes.join(",")]),
        restart ? "--restart" : "--no-restart",
      ],
      { inherit: true }
    );

    return Option.some(ran.code);
  });
