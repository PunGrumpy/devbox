import { askOnce } from "@/lib/ask-once";
import { requestLogout } from "@/lib/auth";
import type { FetchLike } from "@/lib/auth";
import { isDatabaseMoving } from "@/lib/databases";
import { forgetDrafts } from "@/lib/dotfiles-forget";
import { joinSnapshot, machinesPath } from "@/lib/history";
import { snapshotSchema } from "@/lib/machines";
import type { Snapshot } from "@/lib/machines";
import { jsonSchema, keepSame } from "@/lib/same";
import type { Json } from "@/lib/same";

export type HubStatus =
  | "loading"
  | "not-answering"
  | "signed-in"
  | "signed-out";

interface HubState {
  readonly snapshot: Snapshot | null;
  readonly status: HubStatus;
}

const HTTP_UNAUTHORIZED = 401;
const POLL_MS = 15_000;
const MOVING_MS = 2000;
const AGAIN_MS = 2000;
const UNTIL_MS = 1000;
const UNTIL_TRIES = 10;
const TIMEOUT_MS = 10_000;

type FetchResult =
  | { readonly kind: "failed" }
  | { readonly kind: "ok"; readonly snapshot: Snapshot }
  | { readonly kind: "unauthorized" };

const createReader = (request: FetchLike) => {
  let answered: Json = null;

  const read = async (signal: AbortSignal, had: Snapshot | null) => {
    const response = await request(machinesPath(had?.history), {
      cache: "no-store",
      signal,
    });

    if (response.status === HTTP_UNAUTHORIZED) {
      return { kind: "unauthorized" } satisfies FetchResult;
    }

    if (!response.ok) {
      return { kind: "failed" } satisfies FetchResult;
    }

    answered = keepSame(answered, jsonSchema.parse(await response.json()));
    const parsed = snapshotSchema.safeParse(answered);

    if (!parsed.success) {
      return { kind: "failed" } satisfies FetchResult;
    }

    const snapshot = joinSnapshot(had, parsed.data);

    return snapshot === null
      ? ({ kind: "apart" } as const)
      : ({ kind: "ok", snapshot } satisfies FetchResult);
  };

  return async (signal: AbortSignal, had: Snapshot | null) => {
    const result = await read(signal, had);

    if (result.kind !== "apart") {
      return result;
    }

    const whole = await read(signal, null);

    return whole.kind === "apart"
      ? ({ kind: "failed" } satisfies FetchResult)
      : whole;
  };
};

const failedOnAbort = async (signal: AbortSignal) => {
  const { promise, resolve } = Promise.withResolvers<FetchResult>();

  signal.addEventListener(
    "abort",
    () => {
      resolve({ kind: "failed" });
    },
    { once: true }
  );

  return await promise;
};

interface Options {
  timeoutMs?: number;
  untilMs?: number;
}

/**
 * The hub's machines as a store React can follow. It asks every 15 seconds, and every 2 while a
 * database is on its way or backed up, which a machine reports as it goes. A hub that takes longer
 * than `timeoutMs` to answer counts as not answering, and is asked again after 2, 4 and 8 seconds
 * before it is left to the 15. After asking a machine for something, `until`
 * asks once a second, up to ten times, and says whether the machines came to show it.
 */
export const createHubStore = (
  request: FetchLike = fetch,
  { timeoutMs = TIMEOUT_MS, untilMs = UNTIL_MS }: Options = {}
) => {
  const listeners = new Set<() => void>();
  const read = createReader(request);
  let state: HubState = { snapshot: null, status: "loading" };
  let now = 0;
  let generation = 0;
  let inFlight: Promise<HubState> | null = null;
  let leaving: Promise<boolean> | null = null;
  let poll: ReturnType<typeof setInterval> | undefined;
  let soon: ReturnType<typeof setTimeout> | undefined;
  let missed = 0;

  const emit = () => {
    for (const listener of listeners) {
      listener();
    }
  };

  const markSignedOut = () => {
    generation += 1;
    inFlight = null;
    state = { snapshot: null, status: "signed-out" };
    now = Date.now();
    emit();
  };

  const waitMs = () => {
    if (missed > 0) {
      return Math.min(AGAIN_MS * 2 ** (missed - 1), POLL_MS);
    }

    return state.snapshot !== null && isDatabaseMoving(state.snapshot)
      ? MOVING_MS
      : null;
  };

  const follow = () => {
    clearTimeout(soon);
    const wait = waitMs();

    if (listeners.size > 0 && wait !== null && wait < POLL_MS) {
      soon = setTimeout(refreshWhenVisible, wait);
    }
  };

  const ask: () => Promise<HubState> = async () => {
    const turn = generation;

    const signal = AbortSignal.timeout(timeoutMs);

    const result = await Promise.race([
      read(signal, state.snapshot).catch(
        () => ({ kind: "failed" }) satisfies FetchResult
      ),
      failedOnAbort(signal),
    ]);

    if (turn !== generation) {
      return await (inFlight ?? state);
    }

    inFlight = null;

    if (result.kind === "unauthorized") {
      state = { snapshot: null, status: "signed-out" };
    } else if (result.kind === "ok") {
      state = { snapshot: result.snapshot, status: "signed-in" };
    } else if (state.status !== "signed-out") {
      state = { snapshot: state.snapshot, status: "not-answering" };
    }

    missed = state.status === "not-answering" ? missed + 1 : 0;
    now = Date.now();
    emit();
    follow();

    return state;
  };

  const refresh = async () => {
    inFlight ??= ask();

    return await inFlight;
  };

  const refreshAfterChange = async () => {
    generation += 1;
    inFlight = null;

    return await refresh();
  };

  const until = async (
    shows: (snapshot: Snapshot) => boolean,
    tries = UNTIL_TRIES
  ) => {
    const { snapshot, status } = await refreshAfterChange();

    if (snapshot !== null && shows(snapshot)) {
      return true;
    }

    if (tries === 1 || status === "signed-out") {
      return false;
    }

    const { promise, resolve } = Promise.withResolvers<null>();

    setTimeout(resolve, untilMs, null);
    await promise;

    return await until(shows, tries - 1);
  };

  const leave = async () => {
    if (await requestLogout(request)) {
      markSignedOut();

      return true;
    }

    const { status } = await refreshAfterChange();

    return status === "signed-out";
  };

  const signOut = async () => {
    leaving ??= leave().finally(() => {
      leaving = null;
    });

    return await leaving;
  };

  const refreshWhenVisible = () => {
    if (!document.hidden && state.status !== "signed-out") {
      void refresh();
    }
  };

  const catchUp = () => {
    if (!document.hidden && Date.now() - now > POLL_MS) {
      now = Date.now();
      emit();
    }

    refreshWhenVisible();
  };

  const start = () => {
    now = Date.now();
    void refresh();
    poll = setInterval(refreshWhenVisible, POLL_MS);
    document.addEventListener("visibilitychange", catchUp);
  };

  const stop = () => {
    clearInterval(poll);
    clearTimeout(soon);
    document.removeEventListener("visibilitychange", catchUp);
  };

  const subscribe = (listener: () => void) => {
    listeners.add(listener);

    if (listeners.size === 1) {
      start();
    }

    return () => {
      listeners.delete(listener);

      if (listeners.size === 0) {
        stop();
      }
    };
  };

  const getHubState = () => state;
  const getNow = () => now;

  return {
    getHubState,
    getNow,
    markSignedOut,
    refresh,
    refreshAfterChange,
    signOut,
    subscribe,
    until,
  };
};

const defaultStore = createHubStore(askOnce);

export const { refresh } = defaultStore;

/** Asks the hub anew once something changed, and drops an answer still on its way from before. */
export const { refreshAfterChange } = defaultStore;

/** Asks the hub again until its machines show something, or for about ten seconds. */
export const { until } = defaultStore;

export const { markSignedOut } = defaultStore;

/** Signs this browser out and forgets what the person did not save, and says whether it did. */
export const signOut = async () => {
  const left = await defaultStore.signOut();

  if (left) {
    forgetDrafts(null);
  }

  return left;
};

export const { subscribe } = defaultStore;

export const { getHubState } = defaultStore;

/**
 * The time the page counts its ages from, such as `4m ago`. It moves with each answer and when the
 * person comes back to the page, and not by the second, since all of the page renders for it.
 */
export const { getNow } = defaultStore;

const SERVER_STATE: HubState = { snapshot: null, status: "loading" };

export const getServerHubState = () => SERVER_STATE;

export const getServerNow = () => 0;
