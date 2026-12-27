import type { FetchLike } from "@/lib/auth";
import { requestInvites } from "@/lib/invites";
import { createListStore, LIST_POLL_MS } from "@/lib/list-store";
import { markSignedOut } from "@/lib/store";

export const createInvitesStore = (
  request: FetchLike,
  onSignedOut = markSignedOut,
  pollMs = LIST_POLL_MS
) =>
  createListStore(async () => await requestInvites(request), onSignedOut, {
    pollMs,
  });

const ask: FetchLike = async (url, init) => await fetch(url, init);

export const invitesStore = createInvitesStore(ask);
