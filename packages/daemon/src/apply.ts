import { parseAgentsFlag } from "@devbox/machine/agents.ts";
import { parseAppsFlag } from "@devbox/machine/apps.ts";
import type { Fields } from "@devbox/machine/signed.ts";
import { parseSkillsFlag } from "@devbox/machine/skills.ts";
import { parseToolsFlag } from "@devbox/machine/tools.ts";
import { Result } from "effect";

/**
 * The `--agents`, `--apps`, `--tools` and `--skills` values an apply runs `devbox up` with, rebuilt
 * from parsed ids. `skills` is null when the hub named none, as a hub from before skills were a
 * choice does, so `devbox up` keeps the ones the machine saved.
 */
export interface Choices {
  readonly agents: string;
  readonly apps: string;
  readonly tools: string;
  readonly skills: string | null;
}

const FLAGS = ["--agents", "--apps", "--tools", "--skills"] as const;

const named = (arg: string | undefined) => FLAGS.some((flag) => arg === flag);

type Parsed = Result.Result<
  | { readonly _tag: "Pick" }
  | { readonly _tag: "Set"; readonly ids: readonly string[] },
  string
>;

const flagValue = (
  key: keyof Choices,
  text: string | undefined,
  parse: (text: string) => Parsed
) => {
  if (text === undefined) {
    return Result.fail<string>("the hub names agents, apps and tools");
  }

  return Result.flatMap(parse(text), (flag) =>
    flag._tag === "Pick"
      ? Result.fail(
          `the hub names the ${key}; it cannot ask this machine to pick`
        )
      : Result.succeed(flag.ids.join(",") || "none")
  );
};

/**
 * What an apply asks for, each list parsed with the flag's own parser. The values are rebuilt from
 * the parsed ids, so nothing the hub sent reaches `devbox up` as it was sent.
 */
export const choicesOf = (fields: Fields) =>
  Result.all({
    agents: flagValue("agents", fields.agents, parseAgentsFlag),
    apps: flagValue("apps", fields.apps, parseAppsFlag),
    tools: flagValue("tools", fields.tools, parseToolsFlag),
    skills:
      fields.skills === undefined
        ? Result.succeed(null)
        : flagValue("skills", fields.skills, parseSkillsFlag),
  });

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
