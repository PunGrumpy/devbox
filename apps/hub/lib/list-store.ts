import type { settle } from "@/lib/ops";

interface ListState<Rows> {
  readonly rows: Rows | null;
  readonly why: string | null;
}

interface Options {
  pollMs?: number;
}

/** How often a list that others can change is asked for again. */
export const LIST_POLL_MS = 15_000;

type Answer<Rows> = Awaited<ReturnType<typeof settle<Rows>>>;

/**
 * A list the hub keeps, asked for while something shows it and forgotten after. It keeps what it
 * last read when the hub stops saying, with why. With `pollMs` it asks again that often while the
 * page can be seen, and when it comes back into view.
 */
export const createListStore = <Rows>(
  request: () => Promise<Answer<Rows>>,
  onSignedOut: () => void,
  { pollMs }: Options = {}
) => {
  const asking: ListState<Rows> = { rows: null, why: null };
  const listeners = new Set<() => void>();
  let state = asking;
  let turn = 0;
  let answered = 0;
  let poll: ReturnType<typeof setInterval> | undefined;

  const refresh = async () => {
    if (listeners.size === 0) {
      return;
    }

    turn += 1;
    const mine = turn;
    const answer = await request();

    if (mine !== turn) {
      return;
    }

    answered = mine;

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

  const refreshWhenVisible = () => {
    if (!document.hidden && answered === turn) {
      void refresh();
    }
  };

  const subscribe = (listener: () => void) => {
    listeners.add(listener);

    if (listeners.size === 1) {
      void refresh();

      if (pollMs !== undefined) {
        poll = setInterval(refreshWhenVisible, pollMs);
        document.addEventListener("visibilitychange", refreshWhenVisible);
      }
    }

    return () => {
      listeners.delete(listener);

      if (listeners.size === 0) {
        clearInterval(poll);
        document.removeEventListener("visibilitychange", refreshWhenVisible);
        turn += 1;
        state = asking;
      }
    };
  };

  return {
    refresh,
    subscribe,
    getServerState: () => asking,
    getState: () => state,
  };
};
