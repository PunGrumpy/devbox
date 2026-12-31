import { parseAgentsFlag } from "@devbox/machine/agents.ts";
import { parseAppsFlag } from "@devbox/machine/apps.ts";
import type { Fields } from "@devbox/machine/signed.ts";
import {
  parseSkillsFlag,
  skillsFlagValue,
} from "@devbox/machine/skill-refs.ts";
import { otherTools, parseToolsFlag } from "@devbox/machine/tools.ts";
import type { ToolIds } from "@devbox/machine/tools.ts";
import { Result } from "effect";

/**
 * The `--agents`, `--apps`, `--tools` and `--skills` values an apply runs `devbox up` with, rebuilt
 * from parsed ids and refs. `skills` is null when the hub named none, as a hub from before skills
 * were a choice does, so `devbox up` keeps the ones the machine saved.
 */
export interface Choices {
  readonly agents: string;
  readonly apps: string;
  readonly tools: string;
  readonly skills: string | null;
}

const FLAGS = ["--agents", "--apps", "--tools", "--skills"] as const;

const named = (arg: string | undefined) => FLAGS.some((flag) => arg === flag);

const flagValue = (
  key: keyof Choices,
  text: string | undefined,
  parse: (text: string) => Result.Result<"pick" | readonly string[], string>
) => {
  if (text === undefined) {
    return Result.fail<string>("the hub names agents, apps and tools");
  }

  return Result.flatMap(parse(text), (ids) =>
    ids === "pick"
      ? Result.fail(
          `the hub names the ${key}; it cannot ask this machine to pick`
        )
      : Result.succeed(ids.join(",") || "none")
  );
};

const skillsValue = (text: string | undefined) => {
  if (text === undefined) {
    return Result.succeed<string | null>(null);
  }

  return Result.flatMap(parseSkillsFlag(text), (refs) =>
    refs === "pick"
      ? Result.fail(
          "the hub names the skills; it cannot ask this machine to pick"
        )
      : Result.succeed<string | null>(skillsFlagValue(refs))
  );
};

/**
 * What an apply asks for, each list parsed with the flag's own parser. The values are rebuilt from
 * the parsed ids and refs, so nothing the hub sent reaches `devbox up` as it was sent.
 */
export const choicesOf = (fields: Fields) =>
  Result.all({
    agents: flagValue("agents", fields.agents, parseAgentsFlag),
    apps: flagValue("apps", fields.apps, parseAppsFlag),
    tools: flagValue("tools", fields.tools, parseToolsFlag),
    skills: skillsValue(fields.skills),
  });

/**
 * An apply's choices, with the tools outside devbox's own list that the machine has. A page from
 * before a machine took those cannot show them, so what it sends is the whole list of all it knows,
 * and its person never asked to take off what it left out.
 */
export const keepingOthers = (
  choices: Choices,
  { anyTool }: Fields,
  had: ToolIds
) => {
  const others = otherTools(had);

  return anyTool === "yes" || others.length === 0
    ? choices
    : {
        ...choices,
        tools: [...new Set([...choices.tools.split(","), ...others])]
          .filter((id) => id !== "none")
          .join(","),
      };
};

/**
 * The recorded flags of `devbox up` with these choices in place of any it named. Without skills no
 * `--skills` goes, so `devbox up` keeps the saved ones. A legacy `--rex` stays: an explicit `--apps`
 * wins over it, and on a machine that saved no apps it still tells `up` that Rex was there before,
 * so dropping Rex says how to stop it.
 */
export const withChoices = (up: readonly string[], choices: Choices) => {
  const kept = up.filter(
    (arg, i) =>
      !named(arg) &&
      !named(up[i - 1]) &&
      !FLAGS.some((flag) => arg.startsWith(`${flag}=`))
  );

  return [
    ...kept,
    "--agents",
    choices.agents,
    "--apps",
    choices.apps,
    "--tools",
    choices.tools,
    ...(choices.skills === null ? [] : ["--skills", choices.skills]),
  ];
};
