import { askOnce } from "@/lib/ask-once";
import { requestSignInWay } from "@/lib/auth";
import type { FetchLike, SignedIn } from "@/lib/auth";
import { forgetDrafts } from "@/lib/dotfiles-forget";
import { createTurns } from "@/lib/turns";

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
 * first answer, so it is given up on early. Another account may sign in from another tab. The page
 * then waits as it did at first and loads again, since its memory holds what the one before typed.
 */
export const createMeStore = (
  request: FetchLike = fetch,
  {
    pollMs = POLL_MS,
    startOver = () => {
      window.location.reload();
    },
    timeoutMs = TIMEOUT_MS,
  } = {}
) => {
  const listeners = new Set<() => void>();
  const turns = createTurns();
  let state = ASKING;
  let account: string | null = null;
  let poll: ReturnType<typeof setInterval> | undefined;

  const show = (next: Me) => {
    state = next;

    for (const listener of listeners) {
      listener();
    }
  };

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

    if (user !== null && account !== null && user.id !== account) {
      show(ASKING);
      forgetDrafts(null);
      startOver();

      return;
    }

    account = user?.id ?? account;

    if (account !== null) {
      forgetDrafts(account);
    }

    if (!state.asked || !isSame(user, state.user)) {
      show({ asked: true, user });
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

export const meStore = createMeStore(askOnce);

export const getServerMe = () => ASKING;
