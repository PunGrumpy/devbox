import { requestSignInWay } from "@/lib/auth";
import type { FetchLike, SignedIn } from "@/lib/auth";
import { createTurns } from "@/lib/turns";
import { typed } from "@/lib/typed";

export interface Me {
  /** Whether the hub has answered or was given up on. */
  readonly asked: boolean;
  readonly user: SignedIn | null;
}

const ASKING: Me = { asked: false, user: null };

const POLL_MS = 60_000;
const TIMEOUT_MS = 5000;

const isSame = (one: SignedIn | null, other: SignedIn | null) =>
  JSON.stringify(one) === JSON.stringify(other);

interface MeStoreOptions {
  /** Told of the account before the page shows it. `isOpening` while the page has not shown anything yet. */
  readonly onUser?: (id: string, isOpening: boolean) => void;
  readonly pollMs?: number;
  readonly timeoutMs?: number;
}

/**
 * An owner can change a role while the page is open, so this asks again. The page waits for the
 * first answer, so it is given up on early.
 */
export const createMeStore = (
  request: FetchLike = fetch,
  { onUser, pollMs = POLL_MS, timeoutMs = TIMEOUT_MS }: MeStoreOptions = {}
) => {
  const listeners = new Set<() => void>();
  const turns = createTurns();
  let state = ASKING;
  let poll: ReturnType<typeof setInterval> | undefined;

  const refresh = async () => {
    const turn = turns.ask();

    const way = await requestSignInWay(
      async (url, init) =>
        await request(url, { ...init, signal: AbortSignal.timeout(timeoutMs) })
    );

    const said = way.signIn === "ready" ? way.user : null;

    if (!turns.lands(turn, said !== null)) {
      return;
    }

    const user = said ?? state.user;

    if (!state.asked || !isSame(user, state.user)) {
      if (user !== null) {
        onUser?.(user.id, !state.asked);
      }

      state = { asked: true, user };

      for (const listener of listeners) {
        listener();
      }
    }
  };

  const refreshWhenVisible = () => {
    if (!document.hidden) {
      void refresh();
    }
  };

  const subscribe = (listener: () => void) => {
    listeners.add(listener);

    if (listeners.size === 1) {
      void refresh();
      poll = setInterval(refreshWhenVisible, pollMs);
      document.addEventListener("visibilitychange", refreshWhenVisible);
    }

    return () => {
      listeners.delete(listener);

      if (listeners.size === 0) {
        clearInterval(poll);
        document.removeEventListener("visibilitychange", refreshWhenVisible);
        turns.drop();
        state = ASKING;
      }
    };
  };

  return { refresh, subscribe, getState: () => state };
};

const ask: FetchLike = async (url, init) => await fetch(url, init);

export const meStore = createMeStore(ask, { onUser: typed.isOf });

export const getServerMe = () => ASKING;
