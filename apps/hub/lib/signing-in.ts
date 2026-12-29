import { z } from "zod";

import { setAlarm } from "@/lib/alarm";
import { ACCOUNT_DRIVERS } from "@/lib/copy-ask";
import type { AccountDriver } from "@/lib/copy-ask";
import type { Machine } from "@/lib/machines";
import type { SignInFailure } from "@/lib/sign-in-ask";
import { requestSignIn } from "@/lib/sign-in-request";
import type {
  SignInAnswer,
  SignInAsk,
  SignInState,
} from "@/lib/sign-in-request";
import { markSignedOut } from "@/lib/store";

const KEY = "devbox-signing-in";
const SOON_MS = 400;
const CODEX_MS = 10_000;
const MISSED_MS = 4000;
const MOST_MISSED = 5;

const whoSchema = z.object({
  account: z.string(),
  driver: z.enum(ACCOUNT_DRIVERS),
  machine: z.string(),
});

/** One agent account of one machine. */
export interface Who {
  readonly account: string;
  readonly driver: AccountDriver;
  readonly machine: string;
}

/** What a person needs to go on, and until when it works. */
export type Offer =
  | {
      readonly driver: "claudeAgent";
      readonly endsAt: number;
      readonly link: string;
    }
  | {
      readonly code: string;
      readonly driver: "codex";
      readonly endsAt: number;
      readonly link: string;
    };

/**
 * How far the open sign-in is. `trouble` says why the page could not hear from the machine just now,
 * though the sign-in may still wait there. `same` is signed in, as whom the account with that id is
 * too. `refused` never started, or was lost sight of, so a page loaded again asks about it once more.
 */
export type Turn =
  | { readonly phase: "asking" }
  | {
      readonly offer: Offer;
      readonly phase: "waiting";
      readonly trouble: string | null;
    }
  | {
      /** What the person had, or null after a reload. */
      readonly offer: Offer | null;
      readonly phase: "checking";
      readonly trouble: string | null;
    }
  | { readonly phase: "same"; readonly same: string }
  | { readonly phase: "failed"; readonly why: SignInFailure | "gone" }
  | { readonly message: string; readonly phase: "refused" };

/**
 * The sign-in this page has open, one at most, and the accounts it saw signed in whose machine has
 * not reported so yet.
 */
export interface SigningIns {
  readonly done: ReadonlySet<string>;
  readonly open: { readonly turn: Turn; readonly who: Who } | null;
}

interface Hub {
  readonly ask: typeof requestSignIn;
  readonly onSignedOut: () => void;
  /** Where the tab keeps which sign-in it has open, so that a reload goes on with it. */
  readonly storage: () => Pick<Storage, "getItem" | "removeItem" | "setItem">;
}

const NONE: SigningIns = { done: new Set(), open: null };

const ASKING: Turn = { phase: "asking" };

const keyOf = (machine: string, account: string) =>
  [machine, account.toLowerCase()].join("\n");

type AccountOn = Pick<Who, "account" | "machine">;

const isSameAccount = (one: AccountOn, other: AccountOn) =>
  keyOf(one.machine, one.account) === keyOf(other.machine, other.account);

const isHidden = () => globalThis.document?.hidden ?? false;

/** Whether the machine may still hold the sign-in open, so that taking it back has something to end. */
export const isGoing = ({ phase }: Turn) =>
  phase === "asking" || phase === "waiting" || phase === "checking";

const offerOf = (state: Extract<SignInState, { at: "waiting" }>) => {
  const { secondsLeft, ...given } = state;
  const endsAt = Date.now() + secondsLeft * 1000;

  return given.driver === "codex"
    ? ({
        code: given.code,
        driver: given.driver,
        link: given.link,
        endsAt,
      } satisfies Offer)
    : ({
        driver: given.driver,
        link: given.link,
        endsAt,
      } satisfies Offer);
};

const troubled = (turn: Turn, act: SignInAsk["act"], message: string) => {
  if (turn.phase === "checking" && act === "code" && turn.offer !== null) {
    return {
      offer: turn.offer,
      phase: "waiting",
      trouble: message,
    } satisfies Turn;
  }

  return turn.phase === "waiting" || turn.phase === "checking"
    ? ({ ...turn, trouble: message } satisfies Turn)
    : turn;
};

const unsentIn = (turn: Turn) =>
  turn.phase === "waiting" && turn.offer.driver === "claudeAgent"
    ? turn.trouble
    : null;

const offered = (turn: Turn) =>
  turn.phase === "waiting" || turn.phase === "checking" ? turn.offer : null;

const restOf = (turn: Turn, misses: number) => {
  if (!isGoing(turn)) {
    return null;
  }

  if (misses > 0) {
    return MISSED_MS;
  }

  if (turn.phase !== "waiting") {
    return SOON_MS;
  }

  return turn.offer.driver === "codex" ? CODEX_MS : null;
};

// WARNING: the store never holds the code a person pasted. It passes from the field to one request.
/**
 * The sign-in this page has open, as a store React can follow. It goes on wherever in the hub the
 * person goes meanwhile, and after a reload. What is asked about one account goes one after the other,
 * so a sign-in never starts before the one ahead of it was taken back. A page nobody looks at asks for
 * nothing, and asks at once when the person is back. `settle` forgets what the page saw by itself of
 * the accounts a machine reports as signed in by now.
 */
export const createSigningIn = (hub: Hub) => {
  const listeners = new Set<() => void>();
  const lines = new Map<string, Promise<unknown>>();
  let state = NONE;
  let looking: Who | null = null;
  let sending: Who | null = null;
  let misses = 0;
  let next: ReturnType<typeof setTimeout> | undefined;
  let end: ReturnType<typeof setAlarm> | undefined;

  const set = (over: Partial<SigningIns>) => {
    state = { ...state, ...over };

    for (const listener of listeners) {
      listener();
    }
  };

  const keep = (who: Who | null) => {
    try {
      if (who === null) {
        hub.storage().removeItem(KEY);
      } else {
        hub.storage().setItem(KEY, JSON.stringify(who));
      }
    } catch {
      return false;
    }

    return true;
  };

  const kept = () => {
    try {
      return (
        whoSchema.safeParse(JSON.parse(hub.storage().getItem(KEY) ?? "null"))
          .data ?? null
      );
    } catch {
      return null;
    }
  };

  const rest = () => {
    clearTimeout(next);
    clearInterval(end);
  };

  const close = () => {
    rest();
    keep(null);
    set({ open: null });
  };

  const inLine = async (who: Who, ask: SignInAsk) => {
    const key = keyOf(who.machine, who.account);
    const before = lines.get(key);

    const turn = async () => {
      await before;

      return await hub.ask(who.machine, ask);
    };

    const answer = turn();

    lines.set(key, answer);

    return await answer;
  };

  const stop = (who: Who) => {
    void inLine(who, { account: who.account, act: "stop" });
  };

  const tell = async (who: Who, ask: SignInAsk) => {
    const answer = await inLine(who, ask);

    if (ask.act === "code") {
      sending = null;
    }

    if (state.open?.who === who && sending !== who) {
      take(who, ask.act, answer);
    }
  };

  const look = async (who: Who) => {
    if (looking === who) {
      return;
    }

    looking = who;
    await tell(who, { account: who.account, act: "look" });

    if (looking === who) {
      looking = null;
    }
  };

  const put = (who: Who, turn: Turn) => {
    rest();

    if (!isGoing(turn)) {
      misses = 0;
    }

    if (turn.phase === "failed") {
      keep(null);
    }

    set({ open: { turn, who } });

    const offer = offered(turn);
    const ms = restOf(turn, misses);

    if (offer !== null) {
      end = setAlarm(offer.endsAt, () => {
        put(who, { phase: "failed", why: "late" });
      });
    }

    if (ms !== null) {
      next = setTimeout(() => {
        if (!isHidden()) {
          void look(who);
        }
      }, ms);
    }
  };

  const heard = (who: Who, said: SignInState, turn: Turn) => {
    misses = 0;

    switch (said.at) {
      case "asking": {
        put(who, ASKING);
        break;
      }

      case "checking": {
        put(who, { offer: offered(turn), phase: "checking", trouble: null });
        break;
      }

      case "failed": {
        put(who, { phase: "failed", why: said.why });
        break;
      }

      case "signed-in": {
        set({
          done: new Set([...state.done, keyOf(who.machine, who.account)]),
        });

        if (said.same === undefined) {
          close();
        } else {
          put(who, { phase: "same", same: said.same });
        }

        break;
      }

      case "waiting": {
        if (said.driver === who.driver) {
          put(who, {
            offer: offerOf(said),
            phase: "waiting",
            trouble: unsentIn(turn),
          });
        } else {
          stop(who);
          put(who, { phase: "failed", why: "wrong-link" });
        }

        break;
      }

      default: {
        said satisfies never;
      }
    }
  };

  const missed = (who: Who, act: SignInAsk["act"], message: string) => {
    const turn = state.open?.turn ?? ASKING;

    misses += 1;

    if (act === "start" || (turn.phase !== "waiting" && misses > MOST_MISSED)) {
      put(who, { message, phase: "refused" });
    } else {
      put(who, troubled(turn, act, message));
    }
  };

  const take = (who: Who, act: SignInAsk["act"], answer: SignInAnswer) => {
    switch (answer.kind) {
      case "elsewhere": {
        stop(who);
        put(who, { phase: "failed", why: "wrong-link" });
        break;
      }

      case "gone": {
        put(
          who,
          act === "start"
            ? { message: answer.message, phase: "refused" }
            : { phase: "failed", why: "gone" }
        );
        break;
      }

      case "signed-out": {
        close();
        set(NONE);
        hub.onSignedOut();
        break;
      }

      case "state": {
        heard(who, answer.state, state.open?.turn ?? ASKING);
        break;
      }

      case "unsure": {
        missed(who, act, answer.message);
        break;
      }

      default: {
        answer satisfies never;
      }
    }
  };

  const goOn = async (who: Who) => {
    set({ open: { turn: ASKING, who } });

    const answer = await inLine(who, { account: who.account, act: "look" });

    if (state.open?.who !== who) {
      return;
    }

    if (answer.kind === "state") {
      take(who, "look", answer);
    } else {
      close();
    }
  };

  const onSeen = () => {
    const { open } = state;

    if (!isHidden() && open !== null && restOf(open.turn, misses) !== null) {
      void look(open.who);
    }
  };

  const takeBack = () => {
    const { open } = state;

    if (open === null) {
      return;
    }

    if (isGoing(open.turn)) {
      stop(open.who);
    }

    close();
  };

  return {
    getState: () => state,
    send: (code: string) => {
      const { open } = state;

      if (open?.turn.phase === "waiting") {
        const { turn, who } = open;

        rest();
        misses = 0;
        sending = who;
        set({
          open: {
            turn: { offer: turn.offer, phase: "checking", trouble: null },
            who,
          },
        });
        void tell(who, { account: who.account, act: "code", code });
      }
    },
    settle: ({ accounts = [], name }: Machine) => {
      const told = new Set(
        accounts.flatMap(({ id, signedIn }) =>
          signedIn === true ? [keyOf(name, id)] : []
        )
      );

      const done = [...state.done].filter((key) => !told.has(key));

      if (done.length < state.done.size) {
        set({ done: new Set(done) });
      }
    },
    start: (asked: Who) => {
      const { open } = state;
      const who: Who = { ...asked };

      if (open?.turn.phase === "checking") {
        return;
      }

      if (open !== null && !isSameAccount(open.who, who)) {
        takeBack();
      }

      misses = 0;
      keep(who);
      set({ open: { turn: ASKING, who } });
      void tell(who, { account: who.account, act: "start" });
    },
    subscribe: (listener: () => void) => {
      listeners.add(listener);

      if (listeners.size === 1) {
        globalThis.document?.addEventListener("visibilitychange", onSeen);

        const who = state.open === null ? kept() : null;

        if (who === null) {
          onSeen();
        } else {
          void goOn(who);
        }
      }

      return () => {
        listeners.delete(listener);

        if (listeners.size === 0) {
          globalThis.document?.removeEventListener("visibilitychange", onSeen);
        }
      };
    },
    takeBack,
  };
};

/** Whether this page saw the account signed in, and its machine has yet to report it. */
export const isDoneHere = (
  { done }: SigningIns,
  machine: string,
  account: string
) => done.has(keyOf(machine, account));

/** How far the sign-in of the account is, or null for one this page has not open. */
export const turnOf = (
  { open }: SigningIns,
  machine: string,
  account: string
) =>
  open !== null && isSameAccount(open.who, { account, machine })
    ? open.turn
    : null;

export const signingInStore = createSigningIn({
  ask: requestSignIn,
  onSignedOut: markSignedOut,
  storage: () => sessionStorage,
});

export const getServerSigningIns = () => NONE;
