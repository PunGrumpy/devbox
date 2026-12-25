import type { FetchLike } from "@/lib/auth";
import { fleetSchema, isProject, lastAsked } from "@/lib/projects";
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

const HEARD_MS = 90_000;

interface Heard {
  readonly at: number;
  readonly named: ProjectName;
  readonly report: Report | null;
}

const askedLast = (report: Pick<Report, "releases">) =>
  Date.parse(lastAsked(report)?.askedAt ?? "") || 0;

const asHeard = (project: Project, said: Heard | undefined) => {
  if (said === undefined) {
    return [project];
  }

  if (said.report === null) {
    return [];
  }

  return askedLast(project) > askedLast(said.report)
    ? [project]
    : [{ ...project, ...said.report }];
};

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
 * deploy is on its way. A machine tells the hub of its projects once a minute, so `heard` takes what
 * it said of one itself, or null once that one is gone, and that holds until the list has caught up.
 * A hub without projects is asked once and then only on `refresh`.
 */
export const createProjectsStore = (
  request: FetchLike,
  { onSignedOut = markSignedOut, restMs = REST_MS }: Options = {}
) => {
  const listeners = new Set<() => void>();
  let state = ASKING;
  let turn = 0;
  let said: readonly Heard[] = [];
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

  const withHeard = ({ phase, projects }: ProjectsState) => {
    if (projects === null) {
      return { phase, projects } satisfies ProjectsState;
    }

    const unlisted = said.flatMap(({ named, report }) =>
      report === null || projects.some((project) => isProject(project, named))
        ? []
        : [{ ...report, machine: named.machine, online: true }]
    );

    return {
      phase,
      projects: [
        ...projects.flatMap((project) =>
          asHeard(
            project,
            said.find(({ named }) => isProject(project, named))
          )
        ),
        ...unlisted,
      ],
    } satisfies ProjectsState;
  };

  const refresh = async () => {
    turn += 1;
    const mine = turn;
    const next = await read(request, state.projects);

    said = said.filter(({ at }) => Date.now() - at < HEARD_MS);

    if (mine !== turn) {
      return;
    }

    if (next === "signed-out") {
      state = ASKING;
      said = [];
      onSignedOut();

      return;
    }

    set(withHeard(next));
    plan(() => {
      void refresh();
    });
  };

  const heard = (named: ProjectName, report: Report | null) => {
    said = [
      { at: Date.now(), named, report },
      ...said.filter((each) => !isProject(each.named, named)),
    ];

    if (state.projects !== null) {
      set(withHeard(state));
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
        said = [];
      }
    };
  };

  return { heard, refresh, subscribe, getState: () => state };
};

const ask: FetchLike = async (url, init) => await fetch(url, init);

export const projectsStore = createProjectsStore(ask);

export const getServerProjects = () => ASKING;
