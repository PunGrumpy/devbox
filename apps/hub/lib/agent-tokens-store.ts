import { requestAgentTokens } from "@/lib/agent-tokens";
import { createListStore, LIST_POLL_MS } from "@/lib/list-store";
import { markSignedOut } from "@/lib/store";

export const agentTokensStore = createListStore(
  requestAgentTokens,
  markSignedOut,
  { pollMs: LIST_POLL_MS }
);
