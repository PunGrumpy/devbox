import { agentTokensIn } from "../../src/hub/agent-tokens.ts";
import type { AgentToken } from "../../src/hub/agent-tokens.ts";
import { mcpTokensOf } from "../../src/hub/mcp.ts";
import type { McpSettings, McpTokens } from "../../src/hub/mcp.ts";
import { memorySql } from "./record.ts";

/** Made-up tokens, each long enough for a hub to take. */
export const READ_TOKEN = "made-up-read-token-0123456789-abcdef";
export const DEPLOY_TOKEN = "made-up-deploy-token-0123456789-abcdef";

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

export const tokensOf = (settings: McpSettings, agents = noAgentTokens()) =>
  ({ ...mcpTokensOf(settings).tokens, agents }) satisfies McpTokens;

/** A hub with neither token set, where `/mcp` is not there. */
export const NO_TOKENS = tokensOf({});

/** A hub with both set. */
export const BOTH_TOKENS = tokensOf({
  HUB_READ_TOKEN: READ_TOKEN,
  HUB_DEPLOY_TOKEN: DEPLOY_TOKEN,
});
