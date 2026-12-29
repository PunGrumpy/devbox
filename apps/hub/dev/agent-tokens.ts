import { randomBytes } from "node:crypto";

import { z } from "zod";

import {
  agentNameIn,
  LASTS,
  MAX_DEPLOYS,
  MAX_MACHINES,
  NAME_PROBLEM,
  reads,
} from "@/lib/agent-tokens";
import type { AgentToken, Deploy, Limits } from "@/lib/agent-tokens";

import { datasetOf, worstNameOf } from "./datasets";
import type { Dataset } from "./datasets";
import { LONG_PROJECT } from "./projects";
import { refuse } from "./refuse";

const HTTP_CREATED = 201;
const HTTP_BAD_REQUEST = 400;
const HTTP_NOT_FOUND = 404;
const HTTP_CONFLICT = 409;
const HTTP_UNAVAILABLE = 503;

const MAKE_MS = 700;
const HOUR_MS = 60 * 60_000;
const DAY_MS = 24 * HOUR_MS;
const DEFAULT_DAYS = 90;
const MAKER = "octocat";

const inDays = (days: number) =>
  new Date(Date.now() + days * DAY_MS).toISOString();

const hourOf = (hoursAgo: number) =>
  new Date(
    (Math.floor(Date.now() / HOUR_MS) - hoursAgo) * HOUR_MS
  ).toISOString();

const on = (machine: string, ...projects: readonly string[]) =>
  projects.map((project) => ({ machine, project })) satisfies Deploy[];

const numbered = (count: number) =>
  Array.from({ length: count }, (_, index) => {
    const number = String(index + 1).padStart(3, "0");

    return { machine: `node-${number}`, project: `project-${number}` };
  }) satisfies Deploy[];

const token = (id: string, name: string, given: Partial<AgentToken> = {}) =>
  ({
    id,
    name,
    deploys: [],
    ended: false,
    endsAt: inDays(DEFAULT_DAYS - 12),
    machines: "all",
    madeAt: inDays(-12),
    madeBy: MAKER,
    usedAt: null,
    ...given,
  }) satisfies AgentToken;

const OLDER = { endsAt: null, madeAt: null, madeBy: null };

const GONE_MACHINE =
  "ci-runner-prod-eu-west-1-arm64-graviton4-ultra-large-0003.corp";

const kept = new Map<Dataset, readonly AgentToken[]>([
  [
    "demo",
    [
      token("1", "Codex on edge-7", {
        deploys: on("edge-7", "shop", "docs"),
        machines: ["edge-7"],
        usedAt: hourOf(0),
      }),
      token("2", "Nightly report", { ...OLDER, usedAt: hourOf(19) }),
      token("4", "Release bot", {
        deploys: [...on("node-8", "status"), ...on("edge-7", "old-shop")],
        machines: ["edge-7", "node-8", "old-box"],
      }),
      token("5", "Trial agent", {
        ended: true,
        endsAt: inDays(-3),
        madeAt: inDays(-33),
        usedAt: hourOf(80),
      }),
    ],
  ],
  ["one", [token("1", "Codex", { deploys: on("edge-7", "shop") })]],
  [
    "worst",
    [
      token("999999999999999", "customer-onboarding-eu-west-1-deploy-bot", {
        deploys: [
          ...on(worstNameOf("edge-7"), LONG_PROJECT, "docs", "api", "sandbox"),
          ...on(worstNameOf("node-8"), "status", "forum"),
          ...on(
            GONE_MACHINE,
            "invoice-rendering-eu-west-1-gone",
            "retired-storefront"
          ),
        ],
        machines: [worstNameOf("edge-7"), worstNameOf("node-8"), GONE_MACHINE],
        madeBy: "konstantin-papadopoulos-northwind-indus",
      }),
      token("2", "X", OLDER),
      token("3", "Aleksandra Wisniewska-Kowalczyk.s agents", {
        deploys: on(worstNameOf("edge-7").toUpperCase(), "docs"),
      }),
    ],
  ],
  [
    "many",
    Array.from({ length: 60 }, (_, index) => {
      const deploys = numbered(index % (MAX_DEPLOYS + 1));

      return token(String(index + 1), `agent-${index + 1}`, {
        deploys,
        machines:
          deploys.length === 0 ? "all" : deploys.map(({ machine }) => machine),
      });
    }).toReversed(),
  ],
]);

const limits = {
  deploys: z
    .array(z.object({ machine: z.string(), project: z.string() }))
    .max(MAX_DEPLOYS),
  machines: z.union([
    z.literal("all"),
    z.array(z.string()).min(1).max(MAX_MACHINES),
  ]),
};

const daysSchema = z
  .union([z.null(), z.number()])
  .refine((sent) => LASTS.some(({ days }) => days === sent))
  .default(DEFAULT_DAYS);

const withinReach = ({ deploys, machines }: Limits) =>
  deploys.every(({ machine }) => reads(machines, machine));

const makingSchema = z
  .object({ ...limits, days: daysSchema, name: z.string() })
  .refine(withinReach);

const changingSchema = z.object(limits).refine(withinReach);

const replacingSchema = z.strictObject({ days: daysSchema });

const freshly = (days: number | null) => ({
  ended: false,
  endsAt: days === null ? null : inDays(days),
  madeAt: inDays(0),
  madeBy: MAKER,
  usedAt: null,
});

const newSecret = () => `devbox_${randomBytes(32).toString("base64url")}`;

const make = async (request: Request, tokens: readonly AgentToken[]) => {
  const body = makingSchema.safeParse(await request.json());

  if (!body.success || agentNameIn(body.data.name) !== body.data.name) {
    return refuse(HTTP_BAD_REQUEST, NAME_PROBLEM);
  }

  const { days, deploys, machines, name } = body.data;

  await Bun.sleep(MAKE_MS);

  if (name === "full") {
    return refuse(
      HTTP_UNAVAILABLE,
      "The hub could not read or save its agents' tokens. Its disk may be full."
    );
  }

  if (tokens.some((each) => each.name.toLowerCase() === name.toLowerCase())) {
    return refuse(
      HTTP_CONFLICT,
      `This hub has a token named ${name} already. Pick another name, or remove that one first.`
    );
  }

  const made = token(String(Date.now()), name, {
    deploys,
    machines,
    ...freshly(days),
  });

  kept.set(datasetOf(request), [...tokens, made]);

  return Response.json(
    { ...made, token: newSecret() },
    { status: HTTP_CREATED }
  );
};

const changeOf = async (request: Request, what: string | undefined) => {
  const sent = z.json().parse(await request.json());

  if (what !== "replace") {
    return changingSchema.safeParse(sent).data ?? null;
  }

  const replacing = replacingSchema.safeParse(sent);

  return replacing.success ? freshly(replacing.data.days) : null;
};

export const agentTokensRoute = async (
  request: Request,
  id: string | undefined,
  what: string | undefined
) => {
  const dataset = datasetOf(request);
  const tokens = kept.get(dataset) ?? [];

  if (id === undefined) {
    return request.method === "POST"
      ? await make(request, tokens)
      : Response.json({ tokens });
  }

  const found = tokens.find((each) => each.id === id);

  if (found === undefined) {
    return refuse(HTTP_NOT_FOUND, "No agent's token on this hub has that id.");
  }

  if (request.method === "DELETE") {
    kept.set(
      dataset,
      tokens.filter((each) => each !== found)
    );

    return Response.json(found);
  }

  const change = await changeOf(request, what);

  if (change === null) {
    return refuse(
      HTTP_BAD_REQUEST,
      "Send the machines the token reads and the projects it may deploy, or how long it lasts."
    );
  }

  const changed = { ...found, ...change } satisfies AgentToken;

  kept.set(
    dataset,
    tokens.map((each) => (each === found ? changed : each))
  );

  return Response.json(
    what === "replace" ? { ...changed, token: newSecret() } : changed
  );
};
