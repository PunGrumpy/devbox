import { randomBytes } from "node:crypto";

import { z } from "zod";

import { agentNameIn, MAX_DEPLOYS, NAME_PROBLEM } from "@/lib/agent-tokens";
import type { AgentToken, Deploy } from "@/lib/agent-tokens";

import { datasetOf, worstNameOf } from "./datasets";
import type { Dataset } from "./datasets";
import { LONG_PROJECT } from "./projects";

const HTTP_CREATED = 201;
const HTTP_BAD_REQUEST = 400;
const HTTP_NOT_FOUND = 404;
const HTTP_CONFLICT = 409;
const HTTP_UNAVAILABLE = 503;

const MAKE_MS = 700;

const on = (machine: string, ...projects: readonly string[]) =>
  projects.map((project) => ({ machine, project })) satisfies Deploy[];

const numbered = (count: number) =>
  Array.from({ length: count }, (_, index) => {
    const number = String(index + 1).padStart(3, "0");

    return { machine: `node-${number}`, project: `project-${number}` };
  }) satisfies Deploy[];

const token = (id: string, name: string, deploys: readonly Deploy[] = []) =>
  ({ id, name, deploys: [...deploys] }) satisfies AgentToken;

const kept = new Map<Dataset, readonly AgentToken[]>([
  [
    "demo",
    [
      token("1", "Codex on edge-7", on("edge-7", "shop", "docs")),
      token("2", "Nightly report"),
      token("4", "Release bot", [
        ...on("node-8", "status"),
        ...on("edge-7", "old-shop"),
      ]),
    ],
  ],
  ["one", [token("1", "Codex", on("edge-7", "shop"))]],
  [
    "worst",
    [
      token("999999999999999", "customer-onboarding-eu-west-1-deploy-bot", [
        ...on(worstNameOf("edge-7"), LONG_PROJECT, "docs", "api", "sandbox"),
        ...on(worstNameOf("node-8"), "status", "forum"),
        ...on("m".repeat(64), "p".repeat(32), "retired-storefront"),
      ]),
      token("2", "X"),
      token("3", "Aleksandra Wisniewska-Kowalczyk.s agents", [
        ...on(worstNameOf("edge-7").toUpperCase(), "docs"),
      ]),
    ],
  ],
  [
    "many",
    Array.from({ length: 60 }, (_, index) =>
      token(
        String(index + 1),
        `agent-${index + 1}`,
        numbered(index % (MAX_DEPLOYS + 1))
      )
    ).toReversed(),
  ],
]);

const refuse = (status: number, error: string) =>
  Response.json({ error }, { status });

const deploysSchema = z
  .array(z.object({ machine: z.string(), project: z.string() }))
  .max(MAX_DEPLOYS);

const makingSchema = z.object({ deploys: deploysSchema, name: z.string() });
const changingSchema = z.object({ deploys: deploysSchema });

const make = async (request: Request, tokens: readonly AgentToken[]) => {
  const body = makingSchema.safeParse(await request.json());

  if (!body.success || agentNameIn(body.data.name) !== body.data.name) {
    return refuse(HTTP_BAD_REQUEST, NAME_PROBLEM);
  }

  const { deploys, name } = body.data;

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

  const made = token(String(Date.now()), name, deploys);
  kept.set(datasetOf(request), [...tokens, made]);

  return Response.json(
    { ...made, token: `devbox_${randomBytes(32).toString("base64url")}` },
    { status: HTTP_CREATED }
  );
};

export const agentTokensRoute = async (
  request: Request,
  id: string | undefined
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

  const body = changingSchema.safeParse(await request.json());

  if (!body.success) {
    return refuse(
      HTTP_BAD_REQUEST,
      "Send the projects the token may deploy, 50 at most."
    );
  }

  const changed = { ...found, ...body.data } satisfies AgentToken;

  kept.set(
    dataset,
    tokens.map((each) => (each === found ? changed : each))
  );

  return Response.json(changed);
};
