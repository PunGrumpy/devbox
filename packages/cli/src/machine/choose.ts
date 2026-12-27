import { AGENTS } from "@devbox/machine/agent-list.ts";
import type { AgentId } from "@devbox/machine/agent-list.ts";
import {
  AgentsFlag,
  agentName,
  agentsBefore,
  chooseAgents,
  DEFAULT_AGENTS,
  isAgentId,
  normalize,
  readSavedAgents,
} from "@devbox/machine/agents.ts";
import { APP_IDS, appName } from "@devbox/machine/app-list.ts";
import type { AppId } from "@devbox/machine/app-list.ts";
import {
  AppsFlag,
  chooseApps,
  chosenApps,
  normalizeApps,
  readSavedApps,
} from "@devbox/machine/apps.ts";
import type { AppChoice } from "@devbox/machine/apps.ts";
import type { UpFlags } from "@devbox/machine/config.ts";
import { UsageError } from "@devbox/machine/errors.ts";
import {
  covers,
  normalizeRefs,
  refText,
  SkillsFlag,
  refsOfWord,
  sameRef,
  skillsFlagValue,
} from "@devbox/machine/skill-refs.ts";
import type { SkillRef } from "@devbox/machine/skill-refs.ts";
import {
  chooseSkills,
  hadEverySkill,
  readSavedSkills,
  skillsBefore,
} from "@devbox/machine/skills.ts";
import { TOOL_IDS } from "@devbox/machine/tool-list.ts";
import type { ToolId } from "@devbox/machine/tool-list.ts";
import {
  chooseTools,
  DEFAULT_TOOLS,
  normalizeTools,
  readSavedTools,
  TOOL_REGISTRY,
  ToolsFlag,
  toolsBefore,
} from "@devbox/machine/tools.ts";
import { Effect, Option, Result } from "effect";

interface Removal {
  readonly agents: readonly AgentId[];
  readonly apps: readonly AppId[];
  readonly tools: readonly ToolId[];
  readonly skills: readonly SkillRef[];
}

const NOTHING: Removal = { agents: [], apps: [], tools: [], skills: [] };

const isApp = (word: string): word is AppId =>
  APP_IDS.some((id) => id === word);

const isTool = (word: string): word is ToolId =>
  TOOL_IDS.some((id) => id === word);

const removalOf = (text: Option.Option<string>) =>
  Effect.gen(function* () {
    if (Option.isNone(text)) {
      return NOTHING;
    }

    const agents: AgentId[] = [];
    const apps: AppId[] = [];
    const tools: ToolId[] = [];
    const skills: SkillRef[] = [];

    for (const word of text.value.split(",").map((each) => each.trim())) {
      const refs = refsOfWord(word);

      if (isAgentId(word)) {
        agents.push(word);
      } else if (isApp(word)) {
        apps.push(word);
      } else if (isTool(word)) {
        tools.push(word);
      } else if (Result.isSuccess(refs)) {
        skills.push(...refs.success);
      } else {
        return yield* new UsageError({
          message:
            word === ""
              ? "--remove has an empty name in it"
              : `--remove names ${word}, which is no agent, app, tool or skill devbox knows`,
          hint: `name some of ${[...AGENTS.map(({ id }) => id), ...APP_IDS, ...TOOL_IDS].join(", ")}, or a skill as owner/repo@skill`,
        });
      }
    }

    return { agents, apps, tools, skills } satisfies Removal;
  });

interface List<Item, Flag> {
  readonly name: string;
  readonly asked: Option.Option<Flag>;
  readonly named: readonly Item[] | null;
  readonly remove: readonly Item[];
  readonly has: (items: readonly Item[], item: Item) => boolean;
  readonly same: (a: Item, b: Item) => boolean;
  readonly nameOf: (item: Item) => string;
  readonly wordsOf: (items: readonly Item[]) => string;
  readonly set: (items: readonly Item[]) => Flag;
}

const ofIds = <
  Id extends string,
  Flag extends
    | { readonly _tag: "Pick" }
    | { readonly _tag: "Set"; readonly ids: readonly Id[] },
>(
  list: Pick<List<Id, Flag>, "name" | "asked" | "remove" | "nameOf" | "set">
) =>
  ({
    ...list,
    named: Option.match(list.asked, {
      onNone: () => null,
      onSome: (flag) => (flag._tag === "Set" ? flag.ids : null),
    }),
    has: (ids, id) => ids.includes(id),
    same: Object.is,
    wordsOf: (ids) => ids.join(","),
  }) satisfies List<Id, Flag>;

const without = <Item, Flag>(
  list: List<Item, Flag>,
  current: readonly Item[]
) =>
  Effect.gen(function* () {
    const { asked, has, name, named, remove, same, set, wordsOf } = list;

    if (named !== null) {
      const both = named.find((item) =>
        remove.some((gone) => same(gone, item))
      );

      return both === undefined
        ? asked
        : yield* new UsageError({
            message: `${name} names ${wordsOf([both])}, and --remove takes it off`,
            hint: "name it in one of the two",
          });
    }

    const left = current.filter((item) => !has(remove, item));

    return Option.isSome(asked) || left.length === current.length
      ? asked
      : Option.some(set(left));
  });

/** What a list this run names leaves out, of what the machine chose before. */
export interface Loss {
  readonly names: readonly string[];
  /** The same, as `--remove` takes them. */
  readonly ids: readonly string[];
  /** The flag that names the list and what it leaves out. */
  readonly keep: string;
}

const lossOf = <Item, Flag>(
  list: List<Item, Flag>,
  before: readonly Item[],
  from: string,
  chosen: readonly Item[]
) => {
  const { has, name, nameOf, remove, wordsOf } = list;

  const gone =
    from === "flag"
      ? before.filter((item) => !has(chosen, item) && !has(remove, item))
      : [];

  return gone.length === 0
    ? []
    : [
        {
          names: gone.map(nameOf),
          ids: wordsOf(gone).split(","),
          keep: `${name} ${wordsOf([...chosen, ...gone])}`,
        } satisfies Loss,
      ];
};

const withT3Gone = (apps: AppChoice, removal: Removal) =>
  removal.apps.includes("t3")
    ? {
        from: "flag" as const,
        ids: normalizeApps(apps.ids.filter((id) => id !== "t3")),
        keptT3: null,
      }
    : apps;

/**
 * The agents, apps, tools and skills this run sets up, what the machine had chosen before, and what
 * the lists it names leave out without `--remove` naming it. `--remove` takes its names off the saved
 * lists, so nobody has to type what stays. `t3Goes` is whether somebody named T3 Code to go, in this
 * run or before, or is asked about it for `losses`.
 */
export const chooseLists = (
  flags: Pick<UpFlags, "agents" | "apps" | "tools" | "skills" | "rex">,
  remove: Option.Option<string>,
  data: string,
  setUpBefore: boolean
) =>
  Effect.gen(function* () {
    const removal = yield* removalOf(remove);
    const savedAgents = yield* readSavedAgents(data);
    const savedApps = yield* readSavedApps(data);
    const savedTools = yield* readSavedTools(data);
    const savedSkills = yield* readSavedSkills(data);
    const hadAllSkills = yield* hadEverySkill(data);
    const appsNow = yield* chosenApps(savedApps, flags.rex, data);

    const agentList = ofIds({
      name: "--agents",
      asked: flags.agents,
      remove: removal.agents,
      nameOf: agentName,
      set: (ids) => AgentsFlag.Set({ ids: normalize(ids) }),
    });

    const appList = ofIds({
      name: "--apps",
      asked: flags.apps,
      remove: removal.apps,
      nameOf: appName,
      set: (ids) => AppsFlag.Set({ ids: normalizeApps(ids) }),
    });

    const toolList = ofIds({
      name: "--tools",
      asked: flags.tools,
      remove: removal.tools,
      nameOf: TOOL_REGISTRY.nameOf,
      set: (ids) => ToolsFlag.Set({ ids: normalizeTools(ids) }),
    });

    const skillList = {
      name: "--skills",
      asked: flags.skills,
      named: Option.match(flags.skills, {
        onNone: () => null,
        onSome: (flag) => (flag._tag === "Set" ? flag.refs : null),
      }),
      remove: removal.skills,
      has: covers,
      same: sameRef,
      nameOf: refText,
      wordsOf: (refs) => skillsFlagValue(normalizeRefs(refs)),
      set: (refs) => SkillsFlag.Set({ refs: normalizeRefs(refs) }),
    } satisfies List<SkillRef, SkillsFlag>;

    const had = {
      agents: agentsBefore(savedAgents, setUpBefore),
      tools: toolsBefore(savedTools, setUpBefore),
      skills: skillsBefore(savedSkills, hadAllSkills),
    };

    const agentsFlag = yield* without(
      agentList,
      Option.getOrElse(savedAgents, () => DEFAULT_AGENTS)
    );

    const appsFlag = yield* without(appList, appsNow.ids);

    const toolsFlag = yield* without(
      toolList,
      Option.getOrElse(savedTools, () => DEFAULT_TOOLS)
    );

    const skillsFlag = yield* without(skillList, had.skills);
    const agents = yield* chooseAgents(agentsFlag, savedAgents);

    const apps = withT3Gone(
      yield* chooseApps(appsFlag, savedApps, flags.rex, data),
      removal
    );

    const tools = yield* chooseTools(toolsFlag, savedTools);
    const skills = yield* chooseSkills(skillsFlag, savedSkills, hadAllSkills);

    const losses = [
      ...lossOf(agentList, had.agents, agents.from, agents.ids),
      ...lossOf(appList, appsNow.ids, apps.from, apps.ids),
      ...lossOf(toolList, had.tools, tools.from, tools.ids),
      ...lossOf(skillList, had.skills, skills.from, skills.refs),
    ];

    const t3Goes =
      apps.from === "picked" ||
      removal.apps.includes("t3") ||
      losses.some(({ ids }) => ids.includes("t3")) ||
      Option.exists(savedApps, (ids) => !ids.includes("t3"));

    return {
      agents,
      apps,
      tools,
      skills,
      t3Goes,
      savedAgents,
      savedApps,
      had,
      losses,
    };
  });
