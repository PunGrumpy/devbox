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
  readonly textOf: (item: Item) => string;
  readonly has: (items: readonly Item[], item: Item) => boolean;
  readonly same: (a: Item, b: Item) => boolean;
  readonly named: readonly Item[] | null;
  readonly asked: Option.Option<Flag>;
  readonly current: readonly Item[];
  readonly remove: readonly Item[];
  readonly set: (items: readonly Item[]) => Flag;
}

const without = <Item, Flag>(list: List<Item, Flag>) =>
  Effect.gen(function* () {
    const { asked, current, has, name, named, remove, same, textOf } = list;

    if (named !== null) {
      const both = named.find((item) =>
        remove.some((gone) => same(gone, item))
      );

      return both === undefined
        ? asked
        : yield* new UsageError({
            message: `${name} names ${textOf(both)}, and --remove takes it off`,
            hint: "name it in one of the two",
          });
    }

    const left = current.filter((item) => !has(remove, item));

    return Option.isSome(asked) || left.length === current.length
      ? asked
      : Option.some(list.set(left));
  });

/** What a list this run names leaves out, of what the machine chose before. */
export interface Loss {
  readonly names: readonly string[];
  /** The same, as `--remove` takes them. */
  readonly ids: readonly string[];
  /** The flag that names the list and what it leaves out. */
  readonly keep: string;
}

const lossOf = <Item>(list: {
  readonly name: string;
  readonly from: string;
  readonly before: readonly Item[];
  readonly chosen: readonly Item[];
  readonly remove: readonly Item[];
  readonly has: (items: readonly Item[], item: Item) => boolean;
  readonly wordsOf: (items: readonly Item[]) => string;
  readonly nameOf: (item: Item) => string;
}) => {
  const gone =
    list.from === "flag"
      ? list.before.filter(
          (item) => !list.has(list.chosen, item) && !list.has(list.remove, item)
        )
      : [];

  return gone.length === 0
    ? []
    : [
        {
          names: gone.map(list.nameOf),
          ids: list.wordsOf(gone).split(","),
          keep: `${list.name} ${list.wordsOf([...list.chosen, ...gone])}`,
        } satisfies Loss,
      ];
};

const holds = <Id>(ids: readonly Id[], id: Id) => ids.includes(id);

const idText = (id: string) => id;

const idWords = (ids: readonly string[]) => ids.join(",");

const refWords = (refs: readonly SkillRef[]) =>
  skillsFlagValue(normalizeRefs(refs));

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

    const agentsFlag = yield* without({
      name: "--agents",
      textOf: idText,
      has: holds<AgentId>,
      same: Object.is,
      asked: flags.agents,
      named: Option.match(flags.agents, {
        onNone: () => null,
        onSome: (flag) => (flag._tag === "Set" ? flag.ids : null),
      }),
      current: Option.getOrElse(savedAgents, () => DEFAULT_AGENTS),
      remove: removal.agents,
      set: (ids) => AgentsFlag.Set({ ids: normalize(ids) }),
    });

    const appsFlag = yield* without({
      name: "--apps",
      textOf: idText,
      has: holds<AppId>,
      same: Object.is,
      asked: flags.apps,
      named: Option.match(flags.apps, {
        onNone: () => null,
        onSome: (flag) => (flag._tag === "Set" ? flag.ids : null),
      }),
      current: appsNow.ids,
      remove: removal.apps,
      set: (ids) => AppsFlag.Set({ ids: normalizeApps(ids) }),
    });

    const toolsFlag = yield* without({
      name: "--tools",
      textOf: idText,
      has: holds<ToolId>,
      same: Object.is,
      asked: flags.tools,
      named: Option.match(flags.tools, {
        onNone: () => null,
        onSome: (flag) => (flag._tag === "Set" ? flag.ids : null),
      }),
      current: Option.getOrElse(savedTools, () => DEFAULT_TOOLS),
      remove: removal.tools,
      set: (ids) => ToolsFlag.Set({ ids: normalizeTools(ids) }),
    });

    const skillsHad = skillsBefore(savedSkills, hadAllSkills);

    const skillsFlag = yield* without({
      name: "--skills",
      textOf: refText,
      has: covers,
      same: sameRef,
      asked: flags.skills,
      named: Option.match(flags.skills, {
        onNone: () => null,
        onSome: (flag) => (flag._tag === "Set" ? flag.refs : null),
      }),
      current: skillsHad,
      remove: removal.skills,
      set: (refs) => SkillsFlag.Set({ refs: normalizeRefs(refs) }),
    });

    const agents = yield* chooseAgents(agentsFlag, savedAgents);

    const apps = withT3Gone(
      yield* chooseApps(appsFlag, savedApps, flags.rex, data),
      removal
    );

    const tools = yield* chooseTools(toolsFlag, savedTools);
    const skills = yield* chooseSkills(skillsFlag, savedSkills, hadAllSkills);

    const had = {
      agents: agentsBefore(savedAgents, setUpBefore),
      tools: toolsBefore(savedTools, setUpBefore),
      skills: skillsHad,
    };

    const losses = [
      ...lossOf({
        name: "--agents",
        from: agents.from,
        before: had.agents,
        chosen: agents.ids,
        remove: removal.agents,
        has: holds<AgentId>,
        wordsOf: idWords,
        nameOf: agentName,
      }),
      ...lossOf({
        name: "--apps",
        from: apps.from,
        before: appsNow.ids,
        chosen: apps.ids,
        remove: removal.apps,
        has: holds<AppId>,
        wordsOf: idWords,
        nameOf: appName,
      }),
      ...lossOf({
        name: "--tools",
        from: tools.from,
        before: had.tools,
        chosen: tools.ids,
        remove: removal.tools,
        has: holds<ToolId>,
        wordsOf: idWords,
        nameOf: TOOL_REGISTRY.nameOf,
      }),
      ...lossOf({
        name: "--skills",
        from: skills.from,
        before: had.skills,
        chosen: skills.refs,
        remove: removal.skills,
        has: covers,
        wordsOf: refWords,
        nameOf: refText,
      }),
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
