import { askOnce } from "@/lib/ask-once";
import type { FetchLike } from "@/lib/auth";
import { requestConnections } from "@/lib/connections";
import type { Connections } from "@/lib/connections";
import { markSignedOut } from "@/lib/store";

/** What came of asking one machine: what it told last, and why the last ask brought nothing. */
export interface Answer {
  readonly told: Connections | null;
  readonly why: string | null;
}

/** By the name of a machine, once it was asked and an answer came. */
export type Answers = ReadonlyMap<string, Answer>;

const EVERY_MS = 60_000;
const LOOKS_PER_WAIT = 12;

const NONE: Answers = new Map();

type Page = EventTarget & Pick<Document, "hidden">;

interface Options {
  everyMs?: number;
  onSignedOut?: () => void;
}

/**
 * What machines say they talk to, as a store React can follow. `follow` asks each of some machines
 * at once and then again each minute while the page is seen, and one asked within the minute waits
 * for its turn. The addresses are other people's too, so they are kept in memory only. `forget` drops
 * them once nobody is signed in, and `keepFor` once somebody else is. Until it is known who reads,
 * what came stays, since only the person signed in could ask for it.
 */
export const createConnectionsStore = (
  request: FetchLike,
  { everyMs = EVERY_MS, onSignedOut = markSignedOut }: Options = {}
) => {
  const listeners = new Set<() => void>();
  const askedAt = new Map<string, number>();
  const asking = new Set<string>();
  const followers = new Set<() => void>();
  let answers = NONE;
  let generation = 0;
  let reader: string | null = null;

  const set = (next: Answers) => {
    answers = next;

    for (const listener of listeners) {
      listener();
    }
  };

  const forget = () => {
    generation += 1;
    reader = null;
    askedAt.clear();
    asking.clear();

    if (answers.size > 0) {
      set(NONE);
    }
  };

  const ask = async (name: string) => {
    const turn = generation;

    askedAt.set(name, performance.now());
    asking.add(name);

    const outcome = await requestConnections(name, request);

    if (turn !== generation) {
      return;
    }

    asking.delete(name);

    if (outcome.ok) {
      set(new Map([...answers, [name, { told: outcome.value, why: null }]]));
    } else if (outcome.signedOut) {
      forget();
      onSignedOut();
    } else {
      const told = answers.get(name)?.told ?? null;

      set(new Map([...answers, [name, { told, why: outcome.message }]]));
    }
  };

  const isDue = (name: string) => {
    const before = askedAt.get(name);

    return (
      !asking.has(name) &&
      (before === undefined || performance.now() - before >= everyMs)
    );
  };

  const follow = (names: readonly string[], page: Page = document) => {
    const askDue = () => {
      if (!page.hidden) {
        for (const name of names.filter(isDue)) {
          void ask(name);
        }
      }
    };

    askDue();
    followers.add(askDue);

    const timer = setInterval(askDue, everyMs / LOOKS_PER_WAIT);

    page.addEventListener("visibilitychange", askDue);

    return () => {
      followers.delete(askDue);
      clearInterval(timer);
      page.removeEventListener("visibilitychange", askDue);
    };
  };

  const subscribe = (listener: () => void) => {
    listeners.add(listener);

    return () => {
      listeners.delete(listener);
    };
  };

  const keepFor = (who: string) => {
    const before = reader;

    if (before !== null && before !== who) {
      forget();

      for (const askDue of followers) {
        askDue();
      }
    }

    reader = who;
  };

  return { follow, forget, keepFor, subscribe, getAnswers: () => answers };
};

export const connectionsStore = createConnectionsStore(askOnce);

export const getServerAnswers = () => NONE;
