import { useState } from "react";
import type { PropsWithChildren } from "react";

import { SystemMark } from "@/components/brand";
import { EmptyCard, PILL } from "@/components/frame";
import {
  FlushHead,
  FlushTable,
  NoneShown,
  TEXT_LINK,
  Toolbar,
  ToolSearch,
} from "@/components/list";
import { RunMark, SeverityMark } from "@/components/mark";
import { PageLink } from "@/components/page-link";
import { Clipped } from "@/components/popover";
import { ProjectPage, Unlisted } from "@/components/project";
import { ProjectForm } from "@/components/project-form";
import {
  ProjectFormSkeleton,
  ProjectSkeleton,
  ProjectsSkeleton,
} from "@/components/skeleton-projects";
import { exactTime } from "@/lib/activity";
import type { DaemonHub } from "@/lib/host";
import { ago } from "@/lib/machines";
import type { Machine, Snapshot } from "@/lib/machines";
import {
  certificateText,
  isProject,
  openDomain,
  PROJECT_HEADS,
  projectRows,
  projectsFound,
  releaseNamed,
  shortOf,
  sourceText,
} from "@/lib/projects";
import type { Project, ProjectRow, Standing } from "@/lib/projects";
import type { ProjectsState } from "@/lib/projects-store";
import { hrefOf } from "@/lib/route";
import type { Route } from "@/lib/route";

const STANDING = {
  deploying: { mark: "running", text: "Deploying" },
  down: { mark: "failed", text: "Not running" },
  failed: { mark: "failed", text: "Deploy failed" },
  live: { mark: "ok", text: "Live" },
  locked: { mark: "look", text: "Needs its key" },
  none: { mark: "ok", text: "Not deployed" },
  silent: { mark: "failed", text: "Not answering" },
} satisfies Record<Standing["kind"], { mark: string; text: string }>;

const State = ({ project, standing }: Omit<ProjectRow, "machine">) => {
  const { mark, text } = STANDING[standing.kind];

  const step =
    standing.kind === "deploying"
      ? releaseNamed(project, standing.id)?.step
      : null;

  return (
    <span
      className={`flex items-center gap-2 ${mark === "failed" || mark === "look" ? "text-fg" : "text-muted"}`}
    >
      {mark === "look" ? (
        <SeverityMark severity="warning" />
      ) : (
        <RunMark status={mark} />
      )}
      {step === null || step === undefined ? text : `${text}, ${step}`}
    </span>
  );
};

const Domains = ({ domains }: Pick<Project, "domains">) => {
  const [first] = domains;
  const open = openDomain(domains);

  return first === undefined ? (
    <span className="text-muted">None</span>
  ) : (
    <span className="flex items-center gap-2">
      <Clipped className="max-w-[min(20rem,24cqw)] @max-3xl:max-w-48">
        {first.name}
      </Clipped>
      {domains.length === 1 ? null : (
        <span className="text-muted tabular-nums">
          {`+${domains.length - 1}`}
          <span className="sr-only"> more</span>
        </span>
      )}
      {open === null ? null : (
        <span className="text-muted text-xs">{certificateText(open)}</span>
      )}
    </span>
  );
};

const Live = ({ now, project }: { now: number; project: Project }) => {
  const { live } = project.deployment;
  const release = releaseNamed(project, live);

  if (live === null) {
    return <span className="text-muted">Nothing yet</span>;
  }

  return (
    <span className="flex flex-col">
      <span className="tabular-nums">{`Release ${live}`}</span>
      {release === null ? null : (
        <span className="text-muted flex gap-2 text-xs">
          <Clipped className="max-w-40 font-mono">
            {shortOf(release) ?? "Not read yet"}
          </Clipped>
          <time
            className="tabular-nums"
            dateTime={release.askedAt}
            title={exactTime(release.askedAt)}
          >
            {ago(release.askedAt, now)}
          </time>
        </span>
      )}
    </span>
  );
};

const Named = ({ project }: { project: Project }) => (
  <span className="flex min-w-0 flex-col">
    <PageLink
      className="text-fg outline-none after:absolute after:inset-y-0 after:left-0 after:w-[100cqw] focus-visible:after:outline-2 focus-visible:after:-outline-offset-2 focus-visible:after:outline-(--focus)"
      href={hrefOf({
        kind: "project",
        machine: project.machine,
        name: project.name,
      })}
    >
      <Clipped className="max-w-[max(9rem,min(20rem,24cqw))]" under="tr">
        {project.name}
      </Clipped>
    </PageLink>
    <Clipped
      className="text-muted max-w-[max(9rem,min(20rem,24cqw))] text-xs"
      under="tr"
    >
      {sourceText(project)}
    </Clipped>
  </span>
);

interface RowProps {
  now: number;
  row: ProjectRow;
}

const Row = ({ now, row: { machine, project, standing } }: RowProps) => (
  <tr className="hover:bg-fg/6 relative transition-[background-color] duration-(--speed-quick)">
    <td>
      <Named project={project} />
    </td>
    <td>
      <State project={project} standing={standing} />
    </td>
    <td>
      <Live now={now} project={project} />
    </td>
    <td>
      <span className="flex items-center gap-2">
        {machine === null ? null : <SystemMark machine={machine} />}
        <Clipped className="max-w-[max(7rem,min(12rem,14cqw))]">
          {project.machine}
        </Clipped>
        {project.online ? null : (
          <span className="text-muted text-xs">Offline</span>
        )}
      </span>
    </td>
    <td className="w-full">
      <Domains domains={project.domains} />
    </td>
  </tr>
);

const NEW_PROJECT = hrefOf({ kind: "project-form", of: null });

interface ListProps {
  machines: readonly Machine[];
  now: number;
  projects: readonly Project[];
}

const ProjectList = ({ machines, now, projects }: ListProps) => {
  const [query, setQuery] = useState("");
  const rows = projectRows(projects, machines);
  const shown = projectsFound(rows, query);

  if (rows.length === 0) {
    return (
      <EmptyCard>
        No projects yet. A project is an image, or a repo with a Dockerfile,
        that runs on one of your machines.{" "}
        <PageLink className={TEXT_LINK} href={NEW_PROJECT}>
          Set one up
        </PageLink>
      </EmptyCard>
    );
  }

  return (
    <>
      <Toolbar
        end={
          <PageLink className={PILL} href={NEW_PROJECT}>
            New project
          </PageLink>
        }
      >
        <ToolSearch label="Search projects" onChange={setQuery} value={query} />
      </Toolbar>
      {shown.length === 0 ? (
        <NoneShown
          onClear={() => {
            setQuery("");
          }}
          query={query}
          searched="project’s name, source, machine or domain"
        >
          No projects.
        </NoneShown>
      ) : (
        <FlushTable label="Projects">
          <FlushHead heads={PROJECT_HEADS} />
          <tbody>
            {shown.map((row) => (
              <Row
                key={hrefOf({
                  kind: "project",
                  machine: row.project.machine,
                  name: row.project.name,
                })}
                now={now}
                row={row}
              />
            ))}
          </tbody>
        </FlushTable>
      )}
    </>
  );
};

const Retry = ({
  children,
  onRetry,
}: PropsWithChildren<{ onRetry: () => void }>) => (
  <EmptyCard>
    {children}
    <button className={TEXT_LINK} onClick={onRetry} type="button">
      Try again
    </button>
  </EmptyCard>
);

export type ProjectsRoute = Extract<
  Route,
  { kind: "project" | "project-form" | "projects" }
>;

type Asked = Omit<ProjectsProps, "onRetry" | "state"> & {
  projects: readonly Project[];
};

const Answered = ({ hub, machines, now, projects, route, troubles }: Asked) => {
  switch (route.kind) {
    case "project": {
      return (
        <ProjectPage
          hub={hub}
          key={hrefOf(route)}
          machine={machines.find(({ name }) => name === route.machine) ?? null}
          now={now}
          project={projects.find((each) => isProject(each, route)) ?? null}
          route={route}
          troubles={troubles}
        />
      );
    }

    case "project-form": {
      const { of } = route;

      const project =
        of === null
          ? null
          : (projects.find((each) => isProject(each, of)) ?? null);

      return of !== null && project === null ? (
        <Unlisted route={of} />
      ) : (
        <ProjectForm
          hub={hub}
          key={hrefOf(route)}
          machines={machines}
          project={project}
          projects={projects}
        />
      );
    }

    case "projects": {
      return <ProjectList machines={machines} now={now} projects={projects} />;
    }

    default: {
      return route satisfies never;
    }
  }
};

interface ProjectsProps {
  /** The hub as a command on a machine names it, or null where the page cannot write one. */
  hub: DaemonHub | null;
  machines: readonly Machine[];
  now: number;
  onRetry: () => void;
  route: ProjectsRoute;
  state: ProjectsState;
  /** What the hub finds wrong with each machine's projects. */
  troubles?: Snapshot["projectTroubles"];
}

const Waiting = ({ kind }: Pick<ProjectsRoute, "kind">) => {
  switch (kind) {
    case "project": {
      return <ProjectSkeleton />;
    }

    case "project-form": {
      return <ProjectFormSkeleton />;
    }

    case "projects": {
      return <ProjectsSkeleton />;
    }

    default: {
      return kind satisfies never;
    }
  }
};

const Loading = ({ route }: Pick<ProjectsProps, "route">) => (
  <div aria-busy="true" className="flex flex-col gap-4">
    <output className="sr-only">Asking the hub for its projects.</output>
    <div className="flex flex-col gap-4" inert>
      <Waiting kind={route.kind} />
    </div>
  </div>
);

/**
 * What the hub deploys: every project in one table flush to the page, or the one the address
 * names. A hub that has no projects at all says so here and offers no way in elsewhere.
 */
export const Projects = ({
  hub,
  machines,
  now,
  onRetry,
  route,
  state: { phase, projects },
  troubles,
}: ProjectsProps) => {
  if (phase === "absent") {
    return <EmptyCard>This hub does not deploy projects.</EmptyCard>;
  }

  if (projects === null) {
    return phase === "failed" ? (
      <Retry onRetry={onRetry}>The hub did not say what it deploys.</Retry>
    ) : (
      <Loading route={route} />
    );
  }

  return (
    <>
      {phase === "failed" ? (
        <Retry onRetry={onRetry}>
          The hub stopped saying what it deploys. This is what it last said.
        </Retry>
      ) : null}
      <Answered
        hub={hub}
        machines={machines}
        now={now}
        projects={projects}
        route={route}
        troubles={troubles}
      />
    </>
  );
};
