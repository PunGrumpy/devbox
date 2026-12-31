import { AGENTS } from "@devbox/machine/agent-list.ts";
import type { AgentId } from "@devbox/machine/agent-list.ts";
import {
  agentName,
  chooseAgents,
  isAgentId,
  normalize,
} from "@devbox/machine/agents.ts";
import { APP_IDS, appName } from "@devbox/machine/app-list.ts";
import type { AppId } from "@devbox/machine/app-list.ts";
import {
  chooseApps,
  chosenApps,
  normalizeApps,
  readSavedApps,
} from "@devbox/machine/apps.ts";
import type { AppChoice } from "@devbox/machine/apps.ts";
import { readInstalled } from "@devbox/machine/choice.ts";
import type { UpFlags } from "@devbox/machine/config.ts";
import { UsageError } from "@devbox/machine/errors.ts";
import { agentsHad, toolsHad } from "@devbox/machine/had.ts";
import {
  covers,
  normalizeRefs,
  refText,
  refsOfWord,
  sameRef,
  skillsFlagValue,
} from "@devbox/machine/skill-refs.ts";
import type { SkillRef, SkillRefs } from "@devbox/machine/skill-refs.ts";
import {
  chooseSkills,
  hadEverySkill,
  readSavedSkills,
  skillsBefore,
} from "@devbox/machine/skills.ts";
import { isListedTool, TOOL_IDS } from "@devbox/machine/tool-list.ts";
import type { ToolId } from "@devbox/machine/tool-read.ts";
import {
  chooseTools,
  normalizeTools,
  otherTools,
  TOOL_REGISTRY,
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

const removalOf = (text: Option.Option<string>, toolsHere: readonly ToolId[]) =>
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
      const tool = toolsHere.find((id) => id === word);

      if (isAgentId(word)) {
        agents.push(word);
      } else if (isApp(word)) {
        apps.push(word);
      } else if (isListedTool(word)) {
        tools.push(word);
      } else if (tool !== undefined) {
        tools.push(tool);
      } else if (Result.isSuccess(refs)) {
        skills.push(...refs.success);
      } else {
        return yield* new UsageError({
          message:
            word === ""
              ? "--remove has an empty name in it"
              : `--remove names ${word}, which is no agent, app, tool or skill devbox knows or put here`,
          hint: `name some of ${[...AGENTS.map(({ id }) => id), ...APP_IDS, ...TOOL_IDS, ...otherTools(toolsHere)].join(", ")}, or a skill as owner/repo@skill`,
        });
      }
    }

    return { agents, apps, tools, skills } satisfies Removal;
  });

interface List<Item, Items extends readonly Item[]> {
  readonly name: string;
  readonly asked: Option.Option<"pick" | Items>;
  readonly remove: readonly Item[];
  readonly has: (items: readonly Item[], item: Item) => boolean;
  readonly same: (a: Item, b: Item) => boolean;
  readonly nameOf: (item: Item) => string;
  readonly wordsOf: (items: readonly Item[]) => string;
  readonly normalize: (items: readonly Item[]) => Items;
}

const ofIds = <Id extends string, Ids extends readonly Id[]>(
  list: Pick<
    List<Id, Ids>,
    "name" | "asked" | "remove" | "nameOf" | "normalize"
  >
) =>
  ({
    ...list,
    has: (ids, id) => ids.includes(id),
    same: Object.is,
    wordsOf: (ids) => ids.join(","),
  }) satisfies List<Id, Ids>;

const without = <Item, Items extends readonly Item[]>(
  list: List<Item, Items>,
  current: readonly Item[]
) =>
  Effect.gen(function* () {
    const { asked, has, name, remove, same, wordsOf } = list;

    if (Option.isSome(asked) && asked.value !== "pick") {
      const both = asked.value.find((item) =>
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
      : Option.some(list.normalize(left));
  });

/** What a list this run names leaves out, of what the machine chose before. */
export interface Loss {
  readonly names: readonly string[];
  /** The same, as `--remove` takes them. */
  readonly ids: readonly string[];
  /** The flag that names the list and what it leaves out. */
  readonly keep: string;
}

const lossOf = <Item, Items extends readonly Item[]>(
  list: List<Item, Items>,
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
 * The agents, apps, tools and skills this run sets up, what the machine had chosen before in `data`,
 * and what the lists it names leave out without `--remove` naming it. `--remove` takes its names off
 * the saved lists, so nobody has to type what stays. `t3Goes` is whether somebody named T3 Code to
 * go, in this run or before, or is asked about it for `losses`. An agent that is not there is no loss,
 * so nobody is asked about it, and it is not one of `agentsDropped`, the ones this run may take off.
 */
export const chooseLists = (
  flags: Pick<UpFlags, "agents" | "apps" | "tools" | "skills" | "rex">,
  remove: Option.Option<string>,
  { home, data }: { readonly home: string; readonly data: string }
) =>
  Effect.gen(function* () {
    const agentsWere = yield* agentsHad(home, data);
    const savedApps = yield* readSavedApps(data);
    const toolsWere = yield* toolsHad(home, data);

    const removal = yield* removalOf(remove, [
      ...toolsWere.ids,
      ...(yield* readInstalled(TOOL_REGISTRY, data, [])),
    ]);

    const savedSkills = yield* readSavedSkills(data);
    const hadAllSkills = yield* hadEverySkill(data);
    const appsNow = yield* chosenApps(savedApps, flags.rex, data);

    const agentList = ofIds({
      name: "--agents",
      asked: flags.agents,
      remove: removal.agents,
      nameOf: agentName,
      normalize,
    });

    const appList = ofIds({
      name: "--apps",
      asked: flags.apps,
      remove: removal.apps,
      nameOf: appName,
      normalize: normalizeApps,
    });

    const toolList = ofIds({
      name: "--tools",
      asked: flags.tools,
      remove: removal.tools,
      nameOf: TOOL_REGISTRY.nameOf,
      normalize: normalizeTools,
    });

    const skillList = {
      name: "--skills",
      asked: flags.skills,
      remove: removal.skills,
      has: covers,
      same: sameRef,
      nameOf: refText,
      wordsOf: (refs) => skillsFlagValue(normalizeRefs(refs)),
      normalize: normalizeRefs,
    } satisfies List<SkillRef, SkillRefs>;

    const had = {
      agents: agentsWere.ids,
      tools: toolsWere.ids,
      skills: skillsBefore(savedSkills, hadAllSkills),
    };

    const agentsFlag = yield* without(agentList, had.agents);
    const appsFlag = yield* without(appList, appsNow.ids);
    const toolsFlag = yield* without(toolList, had.tools);
    const skillsFlag = yield* without(skillList, had.skills);
    const agents = yield* chooseAgents(agentsFlag, agentsWere);

    const apps = withT3Gone(
      yield* chooseApps(appsFlag, savedApps, flags.rex, data),
      removal
    );

    const tools = yield* chooseTools(toolsFlag, toolsWere);
    const skills = yield* chooseSkills(skillsFlag, savedSkills, hadAllSkills);

    const losses = [
      ...lossOf(agentList, agentsWere.there, agents.from, agents.ids),
      ...lossOf(appList, appsNow.ids, apps.from, apps.ids),
      ...lossOf(toolList, had.tools, tools.from, tools.ids),
      ...lossOf(skillList, had.skills, skills.from, skills.refs),
    ];

    const isAskedAbout = (id: AgentId) =>
      agents.from !== "flag" ||
      agentsWere.there.includes(id) ||
      removal.agents.includes(id);

    const agentsDropped = normalize([...had.agents, ...removal.agents]).filter(
      (id) => !agents.ids.includes(id) && isAskedAbout(id)
    );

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
      agentsDropped,
      savedApps,
      had,
      losses,
      agentsThere: agentsWere.there,
    };
  });
