import { askOnce } from "@/lib/ask-once";
import type { FetchLike } from "@/lib/auth";
import { createListStore, LIST_POLL_MS } from "@/lib/list-store";
import { requestPeople } from "@/lib/people";
import { markSignedOut } from "@/lib/store";

export const createPeopleStore = (
  request: FetchLike,
  onSignedOut = markSignedOut
) =>
  createListStore(async () => await requestPeople(request), onSignedOut, {
    pollMs: LIST_POLL_MS,
  });

export const peopleStore = createPeopleStore(askOnce);
