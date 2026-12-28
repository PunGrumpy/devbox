import { parseAccounts } from "@devbox/machine/accounts.ts";
import type { AccountToAdd } from "@devbox/machine/accounts.ts";
import { normalize, parseAgentsFlag } from "@devbox/machine/agents.ts";
import type { AgentIds } from "@devbox/machine/agents.ts";
import { normalizeApps, parseAppsFlag } from "@devbox/machine/apps.ts";
import type { AppIds } from "@devbox/machine/apps.ts";
import type { Fields } from "@devbox/machine/signed.ts";
import {
  normalizeRefs,
  parseSkillsFlag,
  skillsFlagValue,
} from "@devbox/machine/skill-refs.ts";
import type { SkillRefs } from "@devbox/machine/skill-refs.ts";
import { normalizeTools, parseToolsFlag } from "@devbox/machine/tools.ts";
import type { ToolIds } from "@devbox/machine/tools.ts";
import { Result, Schema } from "effect";

import { withChoices } from "./apply.ts";

/** The agents, apps, tools and skills a machine has, or those a copy adds to them. */
export interface Lists {
  readonly agents: AgentIds;
  readonly apps: AppIds;
  readonly tools: ToolIds;
  readonly skills: SkillRefs;
}

/**
 * What a copy of a setup asks of the machine it is for. The lists are what to add, so nothing in it
 * can say what to take off.
 */
export interface CopyAsk {
  readonly add: Lists;
  readonly accounts: readonly AccountToAdd[];
  /** Whether a person agreed that T3 Code restarts, which ends the agent sessions open in it. */
  readonly restart: boolean;
}

/** What a machine answers, with 400, to a copy with nothing in it. */
export const NOTHING_TO_COPY = "the hub names nothing to copy";

const listed = <Ids>(
  what: string,
  text: string | undefined,
  parse: (text: string) => Result.Result<"pick" | Ids, string>
) =>
  Result.flatMap(parse(text ?? "none"), (ids) =>
    ids === "pick"
      ? Result.fail(
          `the hub names the ${what}; it cannot ask this machine to pick`
        )
      : Result.succeed(ids)
  );

/** What a request asks to copy, each list by the parser of the flag it becomes, or why it is refused. */
export const copyAskOf = (fields: Fields) =>
  Result.all({
    agents: listed("agents", fields.agents, parseAgentsFlag),
    apps: listed("apps", fields.apps, parseAppsFlag),
    tools: listed("tools", fields.tools, parseToolsFlag),
    skills: listed("skills", fields.skills, parseSkillsFlag),
    accounts: parseAccounts(fields.accounts ?? "[]"),
  }).pipe(
    Result.map(
      ({ accounts, ...add }) =>
        ({
          accounts,
          add,
          restart: fields.restart === "yes",
        }) satisfies CopyAsk
    ),
    Result.filterOrFail(
      ({ accounts, add }) => accounts.length > 0 || addsToLists(add),
      () => NOTHING_TO_COPY
    )
  );

/** Whether a copy adds an agent, app, tool or skill, which `devbox up` installs. */
export const addsToLists = ({ agents, apps, skills, tools }: Lists) =>
  [agents, apps, tools, skills].some((list) => list.length > 0);

const flagOf = (ids: readonly string[]) => ids.join(",") || "none";

/** The input of `devbox copy`, which `readCopy` reads: rebuilt from the parsed ids, as `choicesOf` does. */
export const copyInput = ({ accounts, add, restart }: CopyAsk) =>
  JSON.stringify({
    agents: flagOf(add.agents),
    apps: flagOf(add.apps),
    tools: flagOf(add.tools),
    skills: skillsFlagValue(add.skills),
    accounts: JSON.stringify(accounts),
    restart: restart ? "yes" : "no",
  } satisfies Fields);

const Input = Schema.fromJsonString(
  Schema.Struct({
    agents: Schema.String,
    apps: Schema.String,
    tools: Schema.String,
    skills: Schema.String,
    accounts: Schema.String,
    restart: Schema.String,
  })
);

/** What `copyInput` wrote, checked again. */
export const readCopy = (text: string) =>
  Result.flatMap(
    Result.mapError(
      Schema.decodeUnknownResult(Input)(text),
      () => NOTHING_TO_COPY
    ),
    copyAskOf
  );

/**
 * The recorded flags of `devbox up` with what `had` and `add` hold between them. The machine puts the
 * two together, not the hub, so a page that shows an old list cannot take off what was added since.
 */
export const withAdded = (up: readonly string[], had: Lists, add: Lists) =>
  withChoices(up, {
    agents: flagOf(normalize([...had.agents, ...add.agents])),
    apps: flagOf(normalizeApps([...had.apps, ...add.apps])),
    tools: flagOf(normalizeTools([...had.tools, ...add.tools])),
    skills:
      add.skills.length === 0
        ? null
        : skillsFlagValue(normalizeRefs([...had.skills, ...add.skills])),
  });
