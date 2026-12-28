import { Option, Schema } from "effect";

import { agentTokensIn } from "../../src/hub/agent-tokens.ts";
import type { AgentToken } from "../../src/hub/agent-tokens.ts";
import { readJson } from "./json.ts";
import { memorySql } from "./record.ts";

export const noAgentTokens = () => agentTokensIn(memorySql(), Date.now);

/** One that reads all machines, deploys nothing and has no end, apart from what `given` says. */
export const agentToken = (given: Partial<AgentToken> = {}) =>
  ({
    id: "1",
    name: "Codex",
    machines: "all",
    deploys: [],
    madeBy: "octocat",
    madeAt: Date.parse("2026-12-01T10:00:00.000Z"),
    endsAt: null,
    usedAt: null,
    ended: false,
    ...given,
  }) satisfies AgentToken;

const twoAgents = () => {
  const tokens = noAgentTokens();

  const secretOf = (name: string, deploys: AgentToken["deploys"]) =>
    Option.getOrThrow(
      tokens.add({ name, deploys, machines: "all", days: null }, "octocat")
    ).token;

  return {
    tokens,
    read: secretOf("Reader", []),
    deploy: secretOf("Deployer", [{ machine: "edge-7", project: "web" }]),
  };
};

const two = twoAgents();

/** What the agent that only reads opens a hub with. */
export const READ_TOKEN = two.read;

/** What the agent that also deploys `web` on edge-7 opens a hub with. */
export const DEPLOY_TOKEN = two.deploy;

/** The tokens of a hub with both agents. */
export const BOTH_TOKENS = two.tokens;

/** Those of a hub with no agent, where `/mcp` is not there. */
export const NO_TOKENS = noAgentTokens();

const Made = Schema.Struct({ id: Schema.String, token: Schema.String });

/** Makes an agent's token on the hub at `base` as its page does, one that reads all machines. */
export const madeOnPage = async (
  base: string,
  cookie: string,
  wanted: Pick<AgentToken, "deploys" | "name">
) => {
  const reply = await fetch(`${base}/api/agent-tokens`, {
    method: "POST",
    headers: { "content-type": "application/json", cookie },
    body: JSON.stringify({ machines: "all", ...wanted }),
  });

  return readJson(Made, await reply.text());
};
