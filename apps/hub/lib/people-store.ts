import type { FetchLike } from "@/lib/auth";
import { createListStore, LIST_POLL_MS } from "@/lib/list-store";
import { requestPeople } from "@/lib/people";
import { markSignedOut } from "@/lib/store";

export const createPeopleStore = (
  request: FetchLike,
  onSignedOut = markSignedOut,
  pollMs = LIST_POLL_MS
) =>
  createListStore(async () => await requestPeople(request), onSignedOut, {
    pollMs,
  });

const ask: FetchLike = async (url, init) => await fetch(url, init);

export const peopleStore = createPeopleStore(ask);
