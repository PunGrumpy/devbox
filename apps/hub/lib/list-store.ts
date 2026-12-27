import type { settle } from "@/lib/ops";
import { createTurns } from "@/lib/turns";

interface ListState<Rows> {
  readonly rows: Rows | null;
  readonly why: string | null;
}

type Answer<Rows> = Awaited<ReturnType<typeof settle<Rows>>>;

/**
 * A list the hub keeps, asked for while something shows it and forgotten after. It keeps what it
 * last read when the hub stops saying, with why. With `restMs` it asks again that long after each
 * answer, for a list that somebody else can change and no other store tells of.
 */
export const createListStore = <Rows>(
  request: () => Promise<Answer<Rows>>,
  onSignedOut: () => void,
  restMs: number | null = null
) => {
  const asking: ListState<Rows> = { rows: null, why: null };
  const listeners = new Set<() => void>();
  const turns = createTurns();
  let state = asking;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const plan = (ask: () => void) => {
    clearTimeout(timer);

    if (restMs === null || listeners.size === 0) {
      return;
    }

    timer = setTimeout(() => {
      if (document.hidden) {
        plan(ask);
      } else {
        ask();
      }
    }, restMs);
  };

  const refresh = async () => {
    if (listeners.size === 0) {
      return;
    }

    const turn = turns.ask();
    const answer = await request();

    if (!turns.lands(turn, answer.ok)) {
      return;
    }

    if (!answer.ok && answer.signedOut) {
      clearTimeout(timer);
      onSignedOut();

      return;
    }

    state = answer.ok
      ? { rows: answer.value, why: null }
      : { ...state, why: answer.message };

    for (const listener of listeners) {
      listener();
    }

    plan(() => {
      void refresh();
    });
  };

  const subscribe = (listener: () => void) => {
    listeners.add(listener);

    if (listeners.size === 1) {
      void refresh();
    }

    return () => {
      listeners.delete(listener);

      if (listeners.size === 0) {
        clearTimeout(timer);
        turns.drop();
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
