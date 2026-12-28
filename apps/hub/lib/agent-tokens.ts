import { z } from "zod";

import { longDay } from "@/lib/activity";
import { askOnce } from "@/lib/ask-once";
import type { FetchLike } from "@/lib/auth";
import { countText } from "@/lib/count";
import { ago } from "@/lib/machines";
import type { Machine } from "@/lib/machines";
import { jsonIn, settle } from "@/lib/ops";
import type { ProjectName } from "@/lib/projects";
import { WAIT_MS } from "@/lib/wait";

const PATH = "/api/agent-tokens";

const HTTP_OK = 200;
const HTTP_CREATED = 201;

const deploySchema = z.object({ machine: z.string(), project: z.string() });

const machinesSchema = z.union([z.literal("all"), z.array(z.string())]);

const tokenSchema = z.object({
  deploys: z.array(deploySchema),
  ended: z.boolean(),
  endsAt: z.string().nullable(),
  id: z.string(),
  machines: machinesSchema,
  madeAt: z.string().nullable(),
  madeBy: z.string().nullable(),
  name: z.string(),
  usedAt: z.string().nullable(),
});

const madeSchema = tokenSchema.extend({ token: z.string().min(1) });

export type Deploy = z.infer<typeof deploySchema>;

export type AgentToken = z.infer<typeof tokenSchema>;

/** An empty list is a choice nobody finished, which the hub refuses. */
export type Reads = "all" | readonly string[];

export interface Limits {
  readonly deploys: readonly Deploy[];
  readonly machines: Reads;
}

/** The hub's answer to making or replacing a token, the only ones that hold it. */
export type MadeToken = z.infer<typeof madeSchema>;

const listSchema = z.object({ tokens: z.array(tokenSchema) });

export const MAX_DEPLOYS = 50;

export const MAX_MACHINES = 50;

export const LASTS = [
  { days: 30, label: "Ends in 30 days", value: "30" },
  { days: 90, label: "Ends in 90 days", value: "90" },
  { days: 365, label: "Ends in a year", value: "365" },
  { days: null, label: "Never ends", value: "none" },
] as const;

export type Lasts = (typeof LASTS)[number]["value"];

export const DEFAULT_LASTS: Lasts = "90";

export const lastsNamed = (value: string) =>
  LASTS.find((each) => each.value === value)?.value ?? null;

const daysOf = (lasts: Lasts) =>
  LASTS.find(({ value }) => value === lasts)?.days ?? null;

const NAME = /^[A-Za-z0-9](?:[A-Za-z0-9 ._-]{0,38}[A-Za-z0-9])?$/u;

export const NAME_PROBLEM =
  "A name takes up to 40 letters, digits, spaces, dots, dashes and underscores, and starts and ends with a letter or a digit.";

export const agentNameIn = (typed: string) => {
  const name = typed.trim();

  return NAME.test(name) ? name : null;
};

interface Sent extends Partial<Limits> {
  readonly days?: number | null;
  readonly name?: string;
}

const send = (method: string, body?: Sent) =>
  ({
    method,
    body: body === undefined ? null : JSON.stringify(body),
    cache: "no-store",
    headers: { "content-type": "application/json" },
    signal: AbortSignal.timeout(WAIT_MS["agent-tokens"]),
  }) satisfies RequestInit;

const pathOf = ({ id }: Pick<AgentToken, "id">) =>
  `${PATH}/${encodeURIComponent(id)}`;

export const requestAgentTokens = async (request: FetchLike = askOnce) =>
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

const UNSEEN = "Replace it to get one, since its token was never shown.";

const madeIn = (body: string) =>
  madeSchema.safeParse(jsonIn(body)).data ?? null;

export const requestMake = async (
  name: string,
  { deploys, machines }: Limits,
  lasts: Lasts,
  request: FetchLike = askOnce
) =>
  await settle(
    request(
      PATH,
      send("POST", { days: daysOf(lasts), deploys, machines, name })
    ),
    (status, _, body) => (status === HTTP_CREATED ? madeIn(body) : null),
    `The hub did not give a token for ${name}. If the list shows it: ${UNSEEN}`,
    `may have made a token for ${name}. If the list shows it: ${UNSEEN}`
  );

export const requestLimits = async (
  token: AgentToken,
  { deploys, machines }: Limits,
  request: FetchLike = askOnce
) =>
  await settle(
    request(pathOf(token), send("PUT", { deploys, machines })),
    (status) => (status === HTTP_OK ? token.id : null),
    `The hub did not change what ${token.name} reads and deploys.`,
    `may have changed what ${token.name} reads and deploys. The list shows whether it did.`
  );

export const requestReplacement = async (
  token: AgentToken,
  lasts: Lasts,
  request: FetchLike = askOnce
) =>
  await settle(
    request(`${pathOf(token)}/replace`, send("POST", { days: daysOf(lasts) })),
    (status, _, body) => (status === HTTP_OK ? madeIn(body) : null),
    `The hub did not show a new token for ${token.name}. Replace it again, since the one before may be gone.`,
    `may have replaced the token of ${token.name}. Replace it again, since the new one was never shown.`
  );

export const requestRemoval = async (
  token: AgentToken,
  request: FetchLike = askOnce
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
const machineKey = (name: string) => name.toLowerCase();

export const reads = (machines: Reads, name: string) =>
  machines === "all" ||
  machines.some((each) => machineKey(each) === machineKey(name));

/** `machines` with `name` put in or taken out. Out of all machines, it leaves only that one. */
export const machineToggled = (machines: Reads, name: string) => {
  if (machines === "all") {
    return [name];
  }

  return reads(machines, name)
    ? machines.filter((each) => machineKey(each) !== machineKey(name))
    : [...machines, name];
};

/** What a token keeps of its limits: a project goes with the machine it is on. */
export const limited = ({ deploys, machines }: Limits) =>
  ({
    deploys: deploys.filter(({ machine }) => reads(machines, machine)),
    machines,
  }) satisfies Limits;

export const deployKey = ({ machine, project }: Deploy) =>
  `${machineKey(machine)}/${project}`;

export const toggled = (chosen: readonly Deploy[], deploy: Deploy) => {
  const key = deployKey(deploy);
  const without = chosen.filter((each) => deployKey(each) !== key);

  return without.length < chosen.length ? without : [...chosen, deploy];
};

export interface MachineChoice {
  readonly isGone: boolean;
  readonly name: string;
}

/** `machines` is null while the hub has not said which it has, and then nothing counts as gone. */
export const machineChoices = (
  had: Reads,
  machines: readonly Pick<Machine, "name">[] | null
) => {
  const known = (machines ?? []).map(({ name }) => name);
  const kept = had === "all" ? [] : had;

  const gone = kept.filter((name) => !reads(known, name));

  return [
    ...gone.map((name) => ({ name, isGone: machines !== null })),
    ...known.map((name) => ({ name, isGone: false })),
  ] satisfies readonly MachineChoice[];
};

export interface DeployChoice extends Deploy {
  readonly isGone: boolean;
  readonly key: string;
}

/** `projects` is null while the hub has not said which it has, and then nothing counts as gone. */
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

const HOUR_MS = 60 * 60_000;

/** The hub notes a use to the hour. */
export const usedText = ({ usedAt }: AgentToken, now: number) => {
  if (usedAt === null) {
    return "No use seen yet.";
  }

  return now - Date.parse(usedAt) < HOUR_MS
    ? "Used within the hour."
    : `Last used about ${ago(usedAt, now)}.`;
};

export const madeText = ({ madeAt, madeBy }: AgentToken) =>
  madeBy === null || madeAt === null
    ? "Its maker is not known."
    : `Made by ${madeBy} on ${longDay(madeAt)}.`;

export const endText = ({ ended, endsAt }: AgentToken) => {
  if (endsAt === null) {
    return "It has no end date.";
  }

  return ended
    ? `It ended on ${longDay(endsAt)} and opens nothing.`
    : `It ends on ${longDay(endsAt)}.`;
};

export const chosenText = ({ deploys, machines }: Limits) => {
  const count = deploys.length;

  if (machines.length === 0) {
    return "Choose a machine for it to read.";
  }

  if (count === 0) {
    return "With no project, it only reads.";
  }

  return count >= MAX_DEPLOYS
    ? `${MAX_DEPLOYS} projects chosen, the most a token can have.`
    : `${countText(count)} ${count === 1 ? "project" : "projects"} chosen.`;
};
