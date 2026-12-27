import type { FetchLike } from "@/lib/auth";
import { requestInvites } from "@/lib/invites";
import { createListStore } from "@/lib/list-store";
import { markSignedOut } from "@/lib/store";

export const createInvitesStore = (
  request: FetchLike,
  onSignedOut = markSignedOut
) => createListStore(async () => await requestInvites(request), onSignedOut);

const ask: FetchLike = async (url, init) => await fetch(url, init);

export const invitesStore = createInvitesStore(ask);
