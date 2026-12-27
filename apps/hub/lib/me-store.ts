import { requestSignInWay } from "@/lib/auth";
import type { FetchLike, SignedIn } from "@/lib/auth";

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

/**
 * An owner can change a role while the page is open, so this asks again. The page waits for the
 * first answer, so it is given up on early.
 */
export const createMeStore = (
  request: FetchLike = fetch,
  { pollMs = POLL_MS, timeoutMs = TIMEOUT_MS } = {}
) => {
  const listeners = new Set<() => void>();
  let state = ASKING;
  let turn = 0;
  let poll: ReturnType<typeof setInterval> | undefined;

  const refresh = async () => {
    turn += 1;
    const mine = turn;

    const way = await requestSignInWay(
      async (url, init) =>
        await request(url, { ...init, signal: AbortSignal.timeout(timeoutMs) })
    );

    if (mine !== turn) {
      return;
    }

    const user = (way.signIn === "ready" ? way.user : null) ?? state.user;

    if (!state.asked || !isSame(user, state.user)) {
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
        turn += 1;
        state = ASKING;
      }
    };
  };

  return { refresh, subscribe, getState: () => state };
};

const ask: FetchLike = async (url, init) => await fetch(url, init);

export const meStore = createMeStore(ask);

export const getServerMe = () => ASKING;
