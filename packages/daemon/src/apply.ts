import { parseAgentsFlag } from "@devbox/machine/agents.ts";
import { parseAppsFlag } from "@devbox/machine/apps.ts";
import type { Fields } from "@devbox/machine/signed.ts";
import { parseToolsFlag } from "@devbox/machine/tools.ts";
import { Result } from "effect";

/** The `--agents`, `--apps` and `--tools` values an apply runs `devbox up` with, rebuilt from parsed ids. */
export interface Choices {
  readonly agents: string;
  readonly apps: string;
  readonly tools: string;
}

const FLAGS = ["--agents", "--apps", "--tools"] as const;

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
  });

/**
 * The recorded flags of `devbox up` with these agents, apps and tools in place of any it named.
 * A legacy `--rex` stays: an explicit `--apps` wins over it, and on a machine that saved no apps it
 * still tells `up` that Rex was there before, so dropping Rex says how to stop it.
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
  ];
};
