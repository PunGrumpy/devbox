import type { FetchLike } from "@/lib/auth";
import { createListStore } from "@/lib/list-store";
import { requestPeople } from "@/lib/people";
import { markSignedOut } from "@/lib/store";

const REST_MS = 15_000;

export const createPeopleStore = (
  request: FetchLike,
  onSignedOut = markSignedOut
) =>
  createListStore(
    async () => await requestPeople(request),
    onSignedOut,
    REST_MS
  );

const ask: FetchLike = async (url, init) => await fetch(url, init);

export const peopleStore = createPeopleStore(ask);
