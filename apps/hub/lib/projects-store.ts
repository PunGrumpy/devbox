import { helpPart } from "@/components/help-part";
import { askOnce } from "@/lib/ask-once";
import type { FetchLike } from "@/lib/auth";
import { fleetSchema, isMoving } from "@/lib/projects";
import type { Project } from "@/lib/projects";
import { jsonSchema, keepSame } from "@/lib/same";
import type { Json } from "@/lib/same";
import { markSignedOut } from "@/lib/store";
import { createTurns } from "@/lib/turns";
import { unwrittenStore } from "@/lib/unwritten";

type Phase = "absent" | "asking" | "failed" | "ready";

/**
 * What the page knows of the hub's projects. A hub that has none of this answers no such address
 * (`absent`), and the page then shows nothing of projects. `failed` keeps what was read last.
 */
export interface ProjectsState {
  readonly phase: Phase;
  readonly projects: readonly Project[] | null;
}

const ASKING: ProjectsState = { phase: "asking", projects: null };

/** The state of a hub without projects. */
export const NO_PROJECTS: ProjectsState = { phase: "absent", projects: null };

const HTTP_UNAUTHORIZED = 401;
const HTTP_NOT_FOUND = 404;
const TIMEOUT_MS = 10_000;
const REST_MS = 15_000;
const MOVING_MS = 2000;
const UNTIL_MS = 1000;
const UNTIL_TRIES = 10;

const createReader = (request: FetchLike) => {
  let answered: Json = null;

  return async () => {
    try {
      const response = await request("/api/projects", {
        cache: "no-store",
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });

      if (response.status === HTTP_UNAUTHORIZED) {
        return "signed-out" as const;
      }

      if (response.status === HTTP_NOT_FOUND) {
        return NO_PROJECTS;
      }

      answered = keepSame(answered, jsonSchema.parse(await response.json()));
      const answer = fleetSchema.safeParse(answered);

      if (!response.ok || !answer.success) {
        return "failed" as const;
      }

      const { projects } = answer.data;

      if (projects.some(({ unreadLines }) => unreadLines !== undefined)) {
        await helpPart.ask();
      }

      return { phase: "ready", projects } satisfies ProjectsState;
    } catch {
      return "failed" as const;
    }
  };
};

interface Options {
  onListed?: (projects: readonly Project[]) => void;
  onSignedOut?: () => void;
  restMs?: number;
  untilMs?: number;
}

/**
 * The hub's projects as a store React can follow. It asks every 15 seconds, and every 2 while a
 * deploy or a backup is on its way, or one starts by itself once a repo has its key. A machine
 * reports a change within about a second of it, so after asking one for something, `until` asks once
 * a second, up to ten times, and says whether the list came to show it. What `mark` gives says later
 * whether the list was read since. A hub without projects is asked once and then only on `refresh`.
 * A list with a file its machine cannot read waits for the words about it, so nothing on the page
 * moves for them.
 */
export const createProjectsStore = (
  request: FetchLike,
  {
    onListed,
    onSignedOut = markSignedOut,
    restMs = REST_MS,
    untilMs = UNTIL_MS,
  }: Options = {}
) => {
  const listeners = new Set<() => void>();
  const turns = createTurns();
  const read = createReader(request);
  let state = ASKING;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const set = (next: ProjectsState) => {
    state = next;

    for (const listener of listeners) {
      listener();
    }
  };

  const plan = (ask: () => void) => {
    clearTimeout(timer);

    if (listeners.size === 0 || state.phase === "absent") {
      return;
    }

    const moving = state.projects?.some(isMoving) === true;

    timer = setTimeout(
      () => {
        if (document.hidden) {
          plan(ask);
        } else {
          ask();
        }
      },
      moving ? Math.min(MOVING_MS, restMs) : restMs
    );
  };

  const refresh = async () => {
    const turn = turns.ask();
    const next = await read();

    if (!turns.lands(turn, next !== "failed")) {
      return;
    }

    if (next === "signed-out") {
      clearTimeout(timer);
      state = ASKING;
      onSignedOut();

      return;
    }

    set(
      next === "failed" ? { phase: "failed", projects: state.projects } : next
    );

    if (next !== "failed" && next.projects !== null) {
      onListed?.(next.projects);
    }

    plan(() => {
      void refresh();
    });
  };

  const until = async (
    shows: (projects: readonly Project[]) => boolean,
    tries = UNTIL_TRIES
  ) => {
    await refresh();

    if (state.projects !== null && shows(state.projects)) {
      return true;
    }

    if (tries === 1 || state.phase === "absent" || state === ASKING) {
      return false;
    }

    const { promise, resolve } = Promise.withResolvers<null>();
    const watched = listeners.size > 0;

    setTimeout(resolve, untilMs, null);
    await promise;

    if (watched && listeners.size === 0) {
      return false;
    }

    return await until(shows, tries - 1);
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
        state = ASKING;
      }
    };
  };

  return {
    refresh,
    subscribe,
    until,
    getState: () => state,
    mark: turns.mark,
  };
};

export const projectsStore = createProjectsStore(askOnce, {
  onListed: unwrittenStore.see,
});

export const getServerProjects = () => ASKING;
