import { requestAgentTokens } from "@/lib/agent-tokens";
import type { FetchLike } from "@/lib/auth";
import { createListStore } from "@/lib/list-store";
import { markSignedOut } from "@/lib/store";

const ask: FetchLike = async (url, init) => await fetch(url, init);

const REST_MS = 15_000;

export const agentTokensStore = createListStore(
  async () => await requestAgentTokens(ask),
  markSignedOut,
  REST_MS
);
