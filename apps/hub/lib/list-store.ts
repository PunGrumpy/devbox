import type { settle } from "@/lib/ops";

interface ListState<Row> {
  readonly rows: readonly Row[] | null;
  readonly why: string | null;
}

type Answer<Row> = Awaited<ReturnType<typeof settle<readonly Row[]>>>;

/**
 * A list the hub keeps, asked for while something shows it and forgotten after. It keeps what it
 * last read when the hub stops saying, with why.
 */
export const createListStore = <Row>(
  request: () => Promise<Answer<Row>>,
  onSignedOut: () => void
) => {
  const asking: ListState<Row> = { rows: null, why: null };
  const listeners = new Set<() => void>();
  let state = asking;
  let turn = 0;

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

  const subscribe = (listener: () => void) => {
    listeners.add(listener);

    if (listeners.size === 1) {
      void refresh();
    }

    return () => {
      listeners.delete(listener);

      if (listeners.size === 0) {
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
