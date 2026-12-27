import { requestAgentTokens } from "@/lib/agent-tokens";
import type { FetchLike } from "@/lib/auth";
import { createListStore, LIST_POLL_MS } from "@/lib/list-store";
import { markSignedOut } from "@/lib/store";

const ask: FetchLike = async (url, init) => await fetch(url, init);

export const agentTokensStore = createListStore(
  async () => await requestAgentTokens(ask),
  markSignedOut,
  { pollMs: LIST_POLL_MS }
);
