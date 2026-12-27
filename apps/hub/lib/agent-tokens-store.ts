import { requestAgentTokens } from "@/lib/agent-tokens";
import type { FetchLike } from "@/lib/auth";
import { createListStore } from "@/lib/list-store";
import { markSignedOut } from "@/lib/store";

const ask: FetchLike = async (url, init) => await fetch(url, init);

export const agentTokensStore = createListStore(
  async () => await requestAgentTokens(ask),
  markSignedOut
);
