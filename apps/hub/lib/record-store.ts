import type { FetchLike } from "@/lib/auth";
import { jsonIn, settle } from "@/lib/ops";
import { recordSchema } from "@/lib/record";
import type { Change } from "@/lib/record";
import { markSignedOut } from "@/lib/store";

/** How the last ask for older rows stands. */
export type Older =
  | { readonly kind: "asking" | "idle" }
  | { readonly kind: "failed"; readonly why: string };

/** What the page has of the hub's record. */
export interface RecordState {
  /** The row to ask for the ones before, or null when the hub has none before these. */
  readonly next: number | null;
  readonly older: Older;
  /** Newest first, with none left out between them, or null before the first answer. */
  readonly rows: readonly Change[] | null;
  /** Why the newest rows could not be read, or null. */
  readonly why: string | null;
}

type Page = Pick<RecordState, "next"> & { readonly rows: readonly Change[] };

const IDLE: Older = { kind: "idle" };

const ASKING: RecordState = { next: null, older: IDLE, rows: null, why: null };

const HTTP_OK = 200;
const TIMEOUT_MS = 10_000;
const REST_MS = 15_000;

const NOT_SAID = "The hub did not say who asked for what.";

const read = async (request: FetchLike, before: number | null) =>
  await settle(
    request(before === null ? "/api/record" : `/api/record?before=${before}`, {
      cache: "no-store",
      signal: AbortSignal.timeout(TIMEOUT_MS),
    }),
    (status, _, body) => {
      const page = recordSchema.safeParse(jsonIn(body));

      return status === HTTP_OK && page.success ? page.data : null;
    },
    NOT_SAID
  );

const joined = (held: RecordState, page: Page) => {
  const rows = held.rows ?? [];
  const last = page.rows.at(-1)?.id;
  const [first] = rows;

  if (last === undefined || page.next === null || first === undefined) {
    return page;
  }

  const before = first.id < last ? [] : rows.filter(({ id }) => id < last);

  return before.length === 0
    ? page
    : ({ next: held.next, rows: [...page.rows, ...before] } satisfies Page);
};

/**
 * The hub's record as a store React can follow. While someone looks at it, it asks for the newest
 * rows every 15 seconds and puts them over the older ones that `more` read. Where more came in
 * between than one page holds, the two do not meet, and it starts over from the newest.
 */
export const createRecordStore = (
  request: FetchLike,
  { onSignedOut = markSignedOut, restMs = REST_MS } = {}
) => {
  const listeners = new Set<() => void>();
  let state = ASKING;
  let turn = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const set = (next: RecordState) => {
    state = next;

    for (const listener of listeners) {
      listener();
    }
  };

  const stop = () => {
    clearTimeout(timer);
    turn += 1;
    state = ASKING;
  };

  const plan = (ask: () => void) => {
    clearTimeout(timer);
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

    turn += 1;
    const mine = turn;
    const answer = await read(request, null);

    if (mine !== turn) {
      return;
    }

    if (!answer.ok && answer.signedOut) {
      stop();
      onSignedOut();

      return;
    }

    set(
      answer.ok
        ? { ...state, ...joined(state, answer.value), why: null }
        : { ...state, why: answer.message }
    );
    plan(() => {
      void refresh();
    });
  };

  const more = async () => {
    const { next, older, rows } = state;

    if (next === null || rows === null || older.kind === "asking") {
      return;
    }

    const asking: Older = { kind: "asking" };
    set({ ...state, older: asking });
    const answer = await read(request, next);

    if (state.older !== asking) {
      return;
    }

    if (!answer.ok && answer.signedOut) {
      stop();
      onSignedOut();

      return;
    }

    if (!answer.ok) {
      set({ ...state, older: { kind: "failed", why: answer.message } });

      return;
    }

    set(
      state.next === next
        ? {
            ...state,
            next: answer.value.next,
            older: IDLE,
            rows: [...(state.rows ?? []), ...answer.value.rows],
          }
        : { ...state, older: IDLE }
    );
  };

  const subscribe = (listener: () => void) => {
    listeners.add(listener);

    if (listeners.size === 1) {
      void refresh();
    }

    return () => {
      listeners.delete(listener);

      if (listeners.size === 0) {
        stop();
      }
    };
  };

  return { more, refresh, subscribe, getState: () => state };
};

const ask: FetchLike = async (url, init) => await fetch(url, init);

export const recordStore = createRecordStore(ask);

export const getServerRecord = () => ASKING;
