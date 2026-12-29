import { memo, useMemo } from "react";

import { SystemMark } from "@/components/brand";
import { DocsLink } from "@/components/docs-link";
import { FleetDomains } from "@/components/domains";
import { EmptyCard } from "@/components/frame";
import {
  AnswerRow,
  FlushHead,
  FlushTable,
  MenuCell,
  NoneShown,
  Retry,
  RowName,
  TabRow,
  TEXT_LINK,
  Toolbar,
  ToolSearch,
  ListRows,
  WidestRows,
} from "@/components/list";
import { PageLink } from "@/components/page-link";
import { Clipped } from "@/components/popover";
import { ProjectPage, Unlisted } from "@/components/project";
import {
  ProjectMenu,
  Refused,
  useProjectActs,
} from "@/components/project-acts";
import { ProjectForm } from "@/components/project-form";
import { ProjectHead } from "@/components/project-frame";
import { FleetReleases } from "@/components/releases";
import { RoleNote } from "@/components/role";
import {
  DomainsSkeleton,
  ProjectFormSkeleton,
  ProjectSkeleton,
  ProjectsSkeleton,
  ReleasesSkeleton,
} from "@/components/skeleton-projects";
import { StandingText } from "@/components/standing";
import { ProjectMark } from "@/components/subject-mark";
import { exactTime } from "@/lib/activity";
import type { DaemonHub } from "@/lib/commands";
import { useFilled } from "@/lib/filled";
import { allowedOps } from "@/lib/host";
import { useKeptWords } from "@/lib/kept";
import { ago } from "@/lib/machines";
import type { Machine, Snapshot } from "@/lib/machines";
import { useMay } from "@/lib/my-role";
import { actsOn } from "@/lib/project-acts";
import {
  PROJECT_LIST_TABS,
  projectCounts,
  projectsUnder,
} from "@/lib/project-table";
import {
  certificateText,
  isProject,
  openDomain,
  PROJECT_HEADS,
  projectRows,
  projectsFound,
  projectWords,
  releaseAges,
  releaseNamed,
  shortOf,
  sourceText,
} from "@/lib/projects";
import type { Project, ProjectRow } from "@/lib/projects";
import type { ProjectsState } from "@/lib/projects-store";
import { hrefOf } from "@/lib/route";
import type { ProjectFilter, Route } from "@/lib/route";
import { saysTheSame } from "@/lib/same";
import { standingText } from "@/lib/standing";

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

interface RowProps {
  now: number;
  row: ProjectRow;
}

const RowView = ({ now, row: { machine, project, standing } }: RowProps) => {
  const control = useProjectActs(project);

  return (
    <>
      <tr className="group hover:bg-fg/6 relative transition-[background-color] duration-(--speed-quick)">
        <td data-narrow="name">
          <RowName
            about={sourceText(project)}
            href={hrefOf({
              kind: "project",
              machine: project.machine,
              name: project.name,
              tab: "overview",
            })}
            mark={<ProjectMark project={project} />}
            name={project.name}
          />
        </td>
        <td data-narrow="state">
          <StandingText project={project} standing={standing} />
        </td>
        <td>
          <Live now={now} project={project} />
        </td>
        <td data-narrow="fact">
          <span className="flex items-center gap-2">
            {machine === null ? null : <SystemMark machine={machine} />}
            <Clipped className="max-w-[max(7rem,min(12rem,14cqw))]">
              {project.machine}
            </Clipped>
          </span>
        </td>
        <td className="w-full">
          <Domains domains={project.domains} />
        </td>
        <MenuCell>
          <ProjectMenu
            acts={actsOn(project, machine)}
            canChange={allowedOps(machine).has("project")}
            control={control}
            now={now}
            project={project}
          />
        </MenuCell>
      </tr>
      {control.refused === null ? null : (
        <AnswerRow columns={PROJECT_HEADS.length + 1}>
          <Refused control={control} />
        </AnswerRow>
      )}
    </>
  );
};

const Row = memo(
  RowView,
  saysTheSame(({ now, row: { project } }) => releaseAges(project, now))
);

const NEW_PROJECT = hrefOf({ kind: "project-form", of: null });

const widthWords = (row: ProjectRow) => {
  const { project, standing } = row;
  const live = releaseNamed(project, project.deployment.live);

  return [
    standingText(project, standing),
    live === null ? "" : (shortOf(live) ?? ""),
    ...projectWords(row),
  ];
};

interface ListProps {
  machines: readonly Machine[];
  now: number;
  projects: readonly Project[];
  state: ProjectFilter | null;
  troubles: Snapshot["projectTroubles"];
}

const ALL_PROJECTS = hrefOf({ kind: "projects" });

const FILTER_TITLE = {
  live: "Live projects",
  look: "Projects that need a look",
  offline: "Projects on an offline machine",
} satisfies Record<ProjectFilter, string>;

const NONE_IN = {
  live: "No project is live right now.",
  look: "No project needs a look right now.",
  offline: "No project is on an offline machine right now.",
} satisfies Record<ProjectFilter, string>;

const ProjectList = ({
  machines,
  now,
  projects,
  state,
  troubles,
}: ListProps) => {
  const [query, setQuery] = useKeptWords("search", "");
  const may = useMay();

  const rows = useMemo(
    () => projectRows(projects, machines),
    [machines, projects]
  );

  const counts = projectCounts(rows, troubles);
  const found = projectsFound(projectsUnder(rows, state, troubles), query);

  const fill = useFilled(found, {
    words: widthWords,
  });

  const draw = (row: ProjectRow) => (
    <Row
      key={hrefOf({
        kind: "project",
        machine: row.project.machine,
        name: row.project.name,
        tab: "overview",
      })}
      now={now}
      row={row}
    />
  );

  if (rows.length === 0) {
    return (
      <EmptyCard>
        No projects yet. A project is an image, or a repo with a Dockerfile,
        that runs on one of your machines.{" "}
        {may("project") ? (
          <PageLink className={TEXT_LINK} href={NEW_PROJECT}>
            Set one up
          </PageLink>
        ) : null}
      </EmptyCard>
    );
  }

  return (
    <>
      <TabRow
        current={state ?? "all"}
        label="State"
        tabs={PROJECT_LIST_TABS.map(({ key, label }) => ({
          count: counts[key],
          href:
            key === "all"
              ? ALL_PROJECTS
              : hrefOf({ kind: "projects", state: key }),
          key,
          label,
        }))}
      />
      <Toolbar>
        <ToolSearch label="Search projects" onChange={setQuery} value={query} />
      </Toolbar>
      {found.length === 0 ? (
        <NoneShown
          onClear={() => {
            setQuery("");
          }}
          query={query}
          searched="project’s name, source, machine or domain"
        >
          {state === null ? "No projects." : NONE_IN[state]}
          {state === null ? null : (
            <a className={TEXT_LINK} href={ALL_PROJECTS}>
              See all projects
            </a>
          )}
        </NoneShown>
      ) : (
        <FlushTable label={state === null ? "Projects" : FILTER_TITLE[state]}>
          <FlushHead heads={PROJECT_HEADS} menu />
          <ListRows fill={fill}>{draw}</ListRows>
          <WidestRows of={fill.widest}>{draw}</WidestRows>
        </FlushTable>
      )}
    </>
  );
};

const PROJECTS_PAGES = [
  "domains",
  "project",
  "project-form",
  "projects",
  "releases",
] as const satisfies readonly Route["kind"][];

export type ProjectsRoute = Extract<
  Route,
  { kind: (typeof PROJECTS_PAGES)[number] }
>;

type Asked = Omit<ProjectsProps, "onRetry" | "state"> & {
  projects: readonly Project[];
};

const Answered = ({ hub, now, projects, route, snapshot }: Asked) => {
  const { machines, projectTroubles: troubles } = snapshot;
  const may = useMay();

  switch (route.kind) {
    case "domains": {
      return <FleetDomains projects={projects} snapshot={snapshot} />;
    }

    case "project": {
      return (
        <ProjectPage
          hub={hub}
          key={`${route.machine}/${route.name}`}
          machine={machines.find(({ name }) => name === route.machine) ?? null}
          now={now}
          project={projects.find((each) => isProject(each, route)) ?? null}
          route={route}
          troubles={troubles}
        />
      );
    }

    case "project-form": {
      if (!may("project")) {
        return <RoleNote ask="project" what="Setting up a project" />;
      }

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
          on={route.machine}
          project={project}
          projects={projects}
        />
      );
    }

    case "projects": {
      return (
        <ProjectList
          machines={machines}
          now={now}
          projects={projects}
          state={route.state ?? null}
          troubles={troubles}
        />
      );
    }

    case "releases": {
      return (
        <FleetReleases
          machines={machines}
          now={now}
          projects={projects}
          state={route.state ?? null}
        />
      );
    }

    default: {
      return route satisfies never;
    }
  }
};

type Fleet = Pick<Snapshot, "machines" | "projectTroubles"> &
  Parameters<typeof FleetDomains>[0]["snapshot"];

interface ProjectsProps {
  /** The hub as a command on a machine names it, or null where the page cannot write one. */
  hub: DaemonHub | null;
  now: number;
  onRetry: () => void;
  route: ProjectsRoute;
  snapshot: Fleet;
  state: ProjectsState;
}

const Waiting = ({ route }: Pick<ProjectsProps, "route">) => {
  switch (route.kind) {
    case "domains": {
      return (
        <div className="flex flex-col gap-4" inert>
          <DomainsSkeleton />
        </div>
      );
    }

    case "project": {
      return (
        <ProjectSkeleton
          head={
            <ProjectHead
              mark={<ProjectMark className="size-5" project={route} />}
              name={route.name}
            />
          }
          tab={route.tab}
        />
      );
    }

    case "project-form": {
      return (
        <div inert>
          <ProjectFormSkeleton isNew={route.of === null} />
        </div>
      );
    }

    case "projects": {
      return (
        <div className="flex flex-col gap-4" inert>
          <ProjectsSkeleton state={route.state} />
        </div>
      );
    }

    case "releases": {
      return (
        <div className="flex flex-col gap-4" inert>
          <ReleasesSkeleton state={route.state} />
        </div>
      );
    }

    default: {
      return route satisfies never;
    }
  }
};

const Loading = ({ route }: Pick<ProjectsProps, "route">) => (
  <div aria-busy="true" className="flex flex-col gap-4">
    <output className="sr-only">Asking the hub for its projects.</output>
    <Waiting route={route} />
  </div>
);

const Named = ({ route }: Pick<ProjectsProps, "route">) =>
  route.kind === "project" ? (
    <ProjectHead
      mark={<ProjectMark className="size-5" project={route} />}
      name={route.name}
    />
  ) : null;

/**
 * What the hub deploys: every project in one table flush to the page, the one the address names, or
 * the releases or the domains of them all. A hub that has no projects at all says so here and offers no way in elsewhere.
 */
export const Projects = ({
  hub,
  now,
  onRetry,
  route,
  snapshot,
  state: { phase, projects },
}: ProjectsProps) => {
  if (phase === "absent") {
    return (
      <>
        <Named route={route} />
        <EmptyCard>
          Only a hub on Cloudflare deploys projects, and this one runs on a
          machine.{" "}
          <DocsLink to="cloudflare.md#run-the-hub-on-cloudflare-workers">
            Run the hub on Cloudflare
          </DocsLink>
        </EmptyCard>
      </>
    );
  }

  if (projects === null) {
    return phase === "failed" ? (
      <>
        <Named route={route} />
        <Retry onRetry={onRetry}>The hub did not say what it deploys.</Retry>
      </>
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
        now={now}
        projects={projects}
        route={route}
        snapshot={snapshot}
      />
    </>
  );
};
