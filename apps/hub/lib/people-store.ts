import type { FetchLike } from "@/lib/auth";
import { createListStore } from "@/lib/list-store";
import { requestPeople } from "@/lib/people";
import { markSignedOut } from "@/lib/store";

export const createPeopleStore = (
  request: FetchLike,
  onSignedOut = markSignedOut
) => createListStore(async () => await requestPeople(request), onSignedOut);

const ask: FetchLike = async (url, init) => await fetch(url, init);

export const peopleStore = createPeopleStore(ask);
