import type { FetchLike } from "@/lib/auth";
import { requestPeople } from "@/lib/people";
import type { Person } from "@/lib/people";
import { markSignedOut } from "@/lib/store";

interface PeopleState {
  readonly people: readonly Person[] | null;
  readonly why: string | null;
}

const ASKING: PeopleState = { people: null, why: null };

export const createPeopleStore = (
  request: FetchLike,
  onSignedOut = markSignedOut
) => {
  const listeners = new Set<() => void>();
  let state = ASKING;
  let turn = 0;

  const refresh = async () => {
    if (listeners.size === 0) {
      return;
    }

    turn += 1;
    const mine = turn;
    const answer = await requestPeople(request);

    if (mine !== turn) {
      return;
    }

    if (!answer.ok && answer.signedOut) {
      onSignedOut();

      return;
    }

    state = answer.ok
      ? { people: answer.value, why: null }
      : { ...state, why: answer.message };

    for (const listener of listeners) {
      listener();
    }
  };

  const subscribe = (listener: () => void) => {
    listeners.add(listener);

    if (listeners.size === 1) {
      void refresh();
    }

    return () => {
      listeners.delete(listener);

      if (listeners.size === 0) {
        turn += 1;
        state = ASKING;
      }
    };
  };

  return { refresh, subscribe, getState: () => state };
};

const ask: FetchLike = async (url, init) => await fetch(url, init);

export const peopleStore = createPeopleStore(ask);

export const getServerPeople = () => ASKING;
