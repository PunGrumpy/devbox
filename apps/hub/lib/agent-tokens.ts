import { z } from "zod";

import type { FetchLike } from "@/lib/auth";
import { countText } from "@/lib/count";
import { jsonIn, settle } from "@/lib/ops";
import type { ProjectName } from "@/lib/projects";
import { WAIT_MS } from "@/lib/wait";

const PATH = "/api/agent-tokens";

const HTTP_OK = 200;
const HTTP_CREATED = 201;

const deploySchema = z.object({ machine: z.string(), project: z.string() });

const tokenSchema = z.object({
  deploys: z.array(deploySchema),
  id: z.string(),
  name: z.string(),
});

const madeSchema = tokenSchema.extend({ token: z.string().min(1) });

/** A project a token may deploy, by the machine it runs on. */
export type Deploy = z.infer<typeof deploySchema>;

/** What the hub says of an agent's token, which is never the token. */
export type AgentToken = z.infer<typeof tokenSchema>;

/** The hub's answer to making a token, the only one that holds it. */
export type MadeToken = z.infer<typeof madeSchema>;

const listSchema = z.object({ tokens: z.array(tokenSchema) });

/** The most projects the hub takes for one token. */
export const MAX_DEPLOYS = 50;

const NAME = /^[A-Za-z0-9](?:[A-Za-z0-9 ._-]{0,38}[A-Za-z0-9])?$/u;

export const NAME_PROBLEM =
  "A name takes up to 40 letters, digits, spaces, dots, dashes and underscores, and starts and ends with a letter or a digit.";

export const agentNameIn = (typed: string) => {
  const name = typed.trim();

  return NAME.test(name) ? name : null;
};

const send = (method: string, body?: Partial<Omit<AgentToken, "id">>) =>
  ({
    method,
    body: body === undefined ? null : JSON.stringify(body),
    cache: "no-store",
    headers: { "content-type": "application/json" },
    signal: AbortSignal.timeout(WAIT_MS["agent-tokens"]),
  }) satisfies RequestInit;

const pathOf = ({ id }: Pick<AgentToken, "id">) =>
  `${PATH}/${encodeURIComponent(id)}`;

export const requestAgentTokens = async (request: FetchLike = fetch) =>
  await settle(
    request(PATH, {
      cache: "no-store",
      signal: AbortSignal.timeout(WAIT_MS["agent-tokens"]),
    }),
    (status, _, body) => {
      const list = listSchema.safeParse(jsonIn(body));

      return status === HTTP_OK && list.success ? list.data.tokens : null;
    },
    "The hub did not say which agents have a token."
  );

const UNSEEN =
  "If the list shows it, remove it and make another, since its token was never shown.";

export const requestMake = async (
  name: string,
  deploys: readonly Deploy[],
  request: FetchLike = fetch
) =>
  await settle(
    request(PATH, send("POST", { deploys: [...deploys], name })),
    (status, _, body) => {
      const made = madeSchema.safeParse(jsonIn(body));

      return status === HTTP_CREATED && made.success ? made.data : null;
    },
    `The hub did not give a token for ${name}. ${UNSEEN}`,
    `may have made a token for ${name}. ${UNSEEN}`
  );

export const requestDeploys = async (
  token: AgentToken,
  deploys: readonly Deploy[],
  request: FetchLike = fetch
) =>
  await settle(
    request(pathOf(token), send("PUT", { deploys: [...deploys] })),
    (status) => (status === HTTP_OK ? token.id : null),
    `The hub did not change what ${token.name} may deploy.`,
    `may have changed what ${token.name} may deploy. The list shows whether it did.`
  );

export const requestRemoval = async (
  token: AgentToken,
  request: FetchLike = fetch
) =>
  await settle(
    request(pathOf(token), send("DELETE")),
    (status) => (status === HTTP_OK ? token.id : null),
    `The hub did not remove the token of ${token.name}.`,
    `may have removed the token of ${token.name}. The list shows whether it did.`
  );

export const removalQuestion = ({ name }: AgentToken) =>
  `Remove the token of ${name}? The hub refuses whoever holds it from the next request on. A deploy a machine already took goes on.`;

// WARNING: the hub takes a machine's name in any case, in packages/cli/src/hub/act.ts.
export const deployKey = ({ machine, project }: Deploy) =>
  `${machine.toLowerCase()}/${project}`;

/** `chosen` with `deploy` taken out where it is in, and put in where it is not. */
export const toggled = (chosen: readonly Deploy[], deploy: Deploy) => {
  const key = deployKey(deploy);
  const without = chosen.filter((each) => deployKey(each) !== key);

  return without.length < chosen.length ? without : [...chosen, deploy];
};

export interface DeployChoice extends Deploy {
  /** Whether the hub has no such project now. */
  readonly isGone: boolean;
  readonly key: string;
}

/**
 * What a token may be let deploy: first what it had, the gone ones ahead, then the rest of the
 * hub's projects by name. `projects` is null while the hub has not said which it has, and then
 * nothing counts as gone.
 */
export const deployChoices = (
  had: readonly Deploy[],
  projects: readonly ProjectName[] | null
) => {
  const known = new Map(
    (projects ?? [])
      .map(({ machine, name }) => ({ machine, project: name }))
      .toSorted(
        (one, other) =>
          one.project.localeCompare(other.project) ||
          one.machine.localeCompare(other.machine)
      )
      .map((deploy) => [deployKey(deploy), deploy] as const)
  );

  const kept = new Map(had.map((deploy) => [deployKey(deploy), deploy]));

  const choice = ([key, deploy]: readonly [string, Deploy]) =>
    ({
      ...deploy,
      isGone: projects !== null && !known.has(key),
      key,
    }) satisfies DeployChoice;

  return [
    ...[...kept]
      .map(choice)
      .toSorted((one, other) => Number(other.isGone) - Number(one.isGone)),
    ...[...known].flatMap((each) => (kept.has(each[0]) ? [] : [choice(each)])),
  ] satisfies readonly DeployChoice[];
};

export const choicesFound = (
  choices: readonly DeployChoice[],
  typed: string
) => {
  const words = typed.toLowerCase().split(/\s+/u).filter(Boolean);

  return choices.filter(({ machine, project }) => {
    const said = `${project} ${machine}`.toLowerCase();

    return words.every((word) => said.includes(word));
  });
};

export const chosenText = (count: number) => {
  if (count === 0) {
    return "With no project, it only reads.";
  }

  return count >= MAX_DEPLOYS
    ? `${MAX_DEPLOYS} projects chosen, the most a token can have.`
    : `${countText(count)} ${count === 1 ? "project" : "projects"} chosen.`;
};
