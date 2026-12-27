import type { settle } from "@/lib/ops";
import { createTurns } from "@/lib/turns";

interface ListState<Rows> {
  readonly rows: Rows | null;
  readonly why: string | null;
}

/** Why a list is asked for by itself: a while went by, or the page came back into view. */
export type AskedBy = "poll" | "return";

interface Options {
  page?: () => Pick<
    Document,
    "addEventListener" | "hidden" | "removeEventListener"
  >;
  pollMs?: number;
}

/** How often a list that others can change is asked for again. */
export const LIST_POLL_MS = 15_000;

type Answer<Rows> = Awaited<ReturnType<typeof settle<Rows>>>;

/**
 * A list the hub keeps, asked for while something shows it and forgotten after. It keeps what it
 * last read when the hub stops saying, with why. With `pollMs` it asks again that often while the
 * page can be seen, and when it comes back into view. What `waitWhile` is given can hold those two
 * back, until what it answers is called or `catchUp` finds the list free. A `refresh` never waits.
 */
export const createListStore = <Rows>(
  request: () => Promise<Answer<Rows>>,
  onSignedOut: () => void,
  { page = () => document, pollMs }: Options = {}
) => {
  const asking: ListState<Rows> = { rows: null, why: null };
  const listeners = new Set<() => void>();
  const turns = createTurns();
  let state = asking;
  let last = 0;
  let answered = 0;
  let isBehind = false;
  let isInUse: ((by: AskedBy) => boolean) | null = null;
  let poll: ReturnType<typeof setInterval> | undefined;

  const refresh = async () => {
    if (listeners.size === 0) {
      return;
    }

    isBehind = false;
    const turn = turns.ask();

    last = turn;

    const answer = await request();

    answered = Math.max(answered, turn);

    if (!turns.lands(turn, answer.ok)) {
      return;
    }

    if (!answer.ok && answer.signedOut) {
      onSignedOut();

      return;
    }

    state = answer.ok
      ? { rows: answer.value, why: null }
      : { ...state, why: answer.message };

    for (const listener of listeners) {
      listener();
    }
  };

  const askBy = (by: AskedBy) => {
    if (page().hidden || answered !== last) {
      return;
    }

    if (isInUse?.(by) === true) {
      isBehind = true;
    } else {
      void refresh();
    }
  };

  const pollNow = () => {
    askBy("poll");
  };

  const comeBack = () => {
    askBy("return");
  };

  const subscribe = (listener: () => void) => {
    listeners.add(listener);

    if (listeners.size === 1) {
      void refresh();

      if (pollMs !== undefined) {
        poll = setInterval(pollNow, pollMs);
        page().addEventListener("visibilitychange", comeBack);
      }
    }

    return () => {
      listeners.delete(listener);

      if (listeners.size === 0) {
        clearInterval(poll);
        page().removeEventListener("visibilitychange", comeBack);
        turns.drop();
        isBehind = false;
        state = asking;
      }
    };
  };

  return {
    refresh,
    subscribe,
    catchUp: () => {
      if (isBehind) {
        pollNow();
      }
    },
    waitWhile: (inUse: (by: AskedBy) => boolean) => {
      isInUse = inUse;

      return () => {
        isInUse = null;
      };
    },
    getServerState: () => asking,
    getState: () => state,
  };
};
