import type { FetchLike } from "@/lib/auth";
import { fleetSchema, isProject } from "@/lib/projects";
import type { Project, ProjectName, Report } from "@/lib/projects";
import { markSignedOut } from "@/lib/store";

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
const DEPLOYING_MS = 5000;

const read = async (request: FetchLike, last: ProjectsState["projects"]) => {
  const failed: ProjectsState = { phase: "failed", projects: last };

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

    const answer = fleetSchema.safeParse(await response.json());

    return response.ok && answer.success
      ? ({
          phase: "ready",
          projects: answer.data.projects,
        } satisfies ProjectsState)
      : failed;
  } catch {
    return failed;
  }
};

interface Options {
  onSignedOut?: () => void;
  restMs?: number;
}

/**
 * The hub's projects as a store React can follow. It asks every 15 seconds, and every 5 while a
 * deploy is on its way. `heard` takes what a machine said of one project between two reads. A hub without projects is asked once and then only on `refresh`.
 */
export const createProjectsStore = (
  request: FetchLike = fetch,
  { onSignedOut = markSignedOut, restMs = REST_MS }: Options = {}
) => {
  const listeners = new Set<() => void>();
  let state = ASKING;
  let turn = 0;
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

    const deploying =
      state.projects?.some(({ deployment }) => deployment.next !== null) ===
      true;

    timer = setTimeout(
      () => {
        if (document.hidden) {
          plan(ask);
        } else {
          ask();
        }
      },
      deploying ? Math.min(DEPLOYING_MS, restMs) : restMs
    );
  };

  const refresh = async () => {
    turn += 1;
    const mine = turn;
    const next = await read(request, state.projects);

    if (mine !== turn) {
      return;
    }

    if (next === "signed-out") {
      state = ASKING;
      onSignedOut();

      return;
    }

    set(next);
    plan(() => {
      void refresh();
    });
  };

  const heard = (named: ProjectName, report: Report) => {
    if (state.projects !== null) {
      set({
        ...state,
        projects: state.projects.map((project) =>
          isProject(project, named) ? { ...project, ...report } : project
        ),
      });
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
        clearTimeout(timer);
        turn += 1;
        state = ASKING;
      }
    };
  };

  return { heard, refresh, subscribe, getState: () => state };
};

export const projectsStore = createProjectsStore();

export const getServerProjects = () => ASKING;
