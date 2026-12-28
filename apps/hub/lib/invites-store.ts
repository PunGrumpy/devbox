import { requestInvites } from "@/lib/invites";
import { createListStore, LIST_POLL_MS } from "@/lib/list-store";
import { markSignedOut } from "@/lib/store";

export const invitesStore = createListStore(requestInvites, markSignedOut, {
  pollMs: LIST_POLL_MS,
});
