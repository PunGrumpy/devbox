"use client";

import { useId } from "react";
import type { ReactNode } from "react";

import { SystemMark } from "@/components/brand";
import {
  DeployFoot,
  DeployPanel,
  useDeploy,
  useShownDeploy,
} from "@/components/deploy";
import { CopyDeployKey, DeployKeyPanel } from "@/components/deploy-key";
import { EmptyCard, Panel, PILL, UNDERLINED_LINK } from "@/components/frame";
import { OpsNote } from "@/components/host";
import { LinkOutIcon } from "@/components/icons";
import { KeptData } from "@/components/kept-data";
import { TEXT_LINK } from "@/components/list";
import { STATE_PILL } from "@/components/machine-view";
import { RunMark } from "@/components/mark";
import { NoSuch } from "@/components/no-such";
import { PageLink } from "@/components/page-link";
import {
  Failed,
  Going,
  PageTabs,
  PageTop,
  TabPanel,
  Waiting,
} from "@/components/page-tabs";
import { Clipped } from "@/components/popover";
import { ProjectBody, ProjectHead } from "@/components/project-frame";
import { ProjectLogs } from "@/components/project-logs";
import {
  AllReleases,
  Back,
  NewestReleases,
  Of,
  When,
} from "@/components/project-releases";
import { RemoveProject } from "@/components/remove-project";
import { Secrets } from "@/components/secrets";
import { SetUp } from "@/components/set-up";
import { StandingText } from "@/components/standing";
import { Notice } from "@/components/tab-parts";
import { ProjectUptime } from "@/components/watch";
import { allowedOps } from "@/lib/host";
import type { DaemonHub, RootOp } from "@/lib/host";
import { isStale } from "@/lib/look";
import type { Machine, Snapshot } from "@/lib/machines";
import { actsOn } from "@/lib/project-acts";
import {
  addressOf,
  certificateText,
  isProject,
  releaseNamed,
  sourceText,
  standingOf,
} from "@/lib/projects";
import type { Domain, Project, ProjectName } from "@/lib/projects";
import { hostAndPath, repoPage } from "@/lib/repo";
import { hrefOf, PROJECT_TAB_LABEL, PROJECT_TABS, router } from "@/lib/route";
import type { ProjectTab, Route } from "@/lib/route";
import { tabIdsOf } from "@/lib/tabs";

const OPEN_PORTS =
  "https://github.com/PunGrumpy/devbox/blob/main/docs/projects.md#open-the-ports-on-t3os";

const Fact = ({ children, label }: { children: ReactNode; label: string }) => (
  <div className="flex max-w-full min-w-0 items-start gap-2">
    <dt className="text-muted w-20 shrink-0 @lg:w-auto @4xl:w-20">{label}</dt>
    <dd className="flex min-w-0 items-center gap-2">{children}</dd>
  </div>
);

const Source = ({ project }: { project: Project }) => {
  const { image, url } = project.source;

  const text = (
    <Clipped>
      {image === undefined && url !== undefined
        ? hostAndPath(url)
        : sourceText(project)}
    </Clipped>
  );

  const page = url === undefined ? null : repoPage(url);

  return page === null ? (
    text
  ) : (
    <a
      className={`${UNDERLINED_LINK} flex min-w-0 items-center gap-1`}
      href={page}
      rel="noreferrer"
      target="_blank"
    >
      {text}
      <LinkOutIcon className="size-3.5 shrink-0" />
    </a>
  );
};

const RunsOn = ({
  machine,
  project,
}: {
  machine: Machine | null;
  project: Project;
}) =>
  machine === null ? (
    <>
      <Clipped>{project.machine}</Clipped>
      <span className="text-muted shrink-0">Not on this hub</span>
    </>
  ) : (
    <>
      <SystemMark machine={machine} />
      <PageLink
        className={`${UNDERLINED_LINK} min-w-0`}
        href={hrefOf({ kind: "machine", name: machine.name, tab: "overview" })}
      >
        <Clipped>{machine.name}</Clipped>
      </PageLink>
      {project.online ? null : (
        <span className="text-muted shrink-0">Offline</span>
      )}
    </>
  );

const DomainLine = ({ domain }: { domain: Domain }) => (
  <li className="flex min-w-0 flex-col">
    <a
      className={`${UNDERLINED_LINK} flex max-w-full min-w-0 items-center gap-1 self-start`}
      href={addressOf(domain)}
      rel="noreferrer"
      target="_blank"
    >
      <Clipped>{domain.name}</Clipped>
      <LinkOutIcon className="size-3.5 shrink-0" />
    </a>
    <span className="text-muted flex min-w-0 items-center gap-2 text-xs">
      {domain.certificate === "waiting" ? <RunMark status="running" /> : null}
      <Clipped>{certificateText(domain)}</Clipped>
    </span>
  </li>
);

const keepsPortsShut = (machine: Machine | null, { domains }: Project) =>
  machine?.host?.os?.t3os !== undefined &&
  domains.some(({ certificate }) => certificate === "waiting") &&
  domains.every(({ certificate }) => certificate !== "valid");

const PortsShut = () => (
  <p className="text-muted text-xs">
    t3os keeps ports 80 and 443 shut until you{" "}
    <a
      className={UNDERLINED_LINK}
      href={OPEN_PORTS}
      rel="noreferrer"
      target="_blank"
    >
      open them
    </a>
    .
  </p>
);

interface FactsProps {
  locked: boolean;
  machine: Machine | null;
  project: Project;
}

const Facts = ({ locked, machine, project }: FactsProps) => (
  <dl className="flex min-w-0 flex-col gap-x-8 gap-y-3 text-sm @lg:flex-row @lg:flex-wrap @4xl:flex-col @4xl:flex-nowrap">
    <Fact label="Runs on">
      <RunsOn machine={machine} project={project} />
    </Fact>
    <Fact label={project.source.image === undefined ? "Repo" : "Image"}>
      <Source project={project} />
    </Fact>
    {project.source.branch === undefined ? null : (
      <Fact label="Branch">
        <Clipped>{project.source.branch}</Clipped>
      </Fact>
    )}
    <Fact label="Checked at">
      <Clipped className="font-mono text-xs leading-5">
        {`:${project.port}${project.health}`}
      </Clipped>
    </Fact>
    {project.deployKey === null || locked ? null : (
      <Fact label="Deploy key">
        <CopyDeployKey deployKey={project.deployKey} />
      </Fact>
    )}
    {project.domains.length === 0 ? null : (
      <Fact label="Domains">
        <div className="flex min-w-0 flex-col gap-2">
          <ul className="flex min-w-0 flex-col gap-2">
            {project.domains.map((domain) => (
              <DomainLine domain={domain} key={domain.name} />
            ))}
          </ul>
          {keepsPortsShut(machine, project) ? <PortsShut /> : null}
        </div>
      </Fact>
    )}
  </dl>
);

const Live = ({ now, project }: { now: number; project: Project }) => {
  const { live } = project.deployment;
  const release = releaseNamed(project, live);

  if (live === null) {
    return (
      <>
        <p className="text-lg">Nothing yet</p>
        <p className="text-muted mt-1 text-sm">No release is live.</p>
      </>
    );
  }

  return (
    <>
      <p className="flex flex-wrap items-baseline gap-x-3">
        <span className="text-lg tabular-nums">{`Release ${live}`}</span>
        {release === null ? null : (
          <>
            <Back release={release} />
            <Of release={release} />
          </>
        )}
      </p>
      {release === null ? null : (
        <p className="text-muted mt-1 text-sm wrap-anywhere">
          {`Asked for by ${release.askedBy}, `}
          <When at={release.askedAt} now={now} />
        </p>
      )}
      {standingOf(project).kind === "down" ? (
        <p className="mt-3 flex items-start gap-2 text-sm">
          <RunMark status="failed" />
          <span className="min-w-0">
            Its container is not running, so visitors get an error.
          </span>
        </p>
      ) : null}
      {standingOf(project).kind === "silent" ? (
        <p className="mt-3 flex items-start gap-2 text-sm">
          <RunMark status="failed" />
          <span className="min-w-0">
            It no longer answers its machine, so visitors may get an error.
          </span>
        </p>
      ) : null}
    </>
  );
};

const notKnown = ({ machine, name }: ProjectName) =>
  `The hub knows no project named ${name} on ${machine}.`;

/** What stands where the form would, when the hub lists no project by that name on that machine. */
export const Unlisted = ({ route }: { route: ProjectName }) => (
  <EmptyCard>
    <span className="wrap-anywhere">{notKnown(route)}</span>
    <PageLink className={TEXT_LINK} href={hrefOf({ kind: "projects" })}>
      See all projects
    </PageLink>
  </EmptyCard>
);

const OPS_ON = {
  data: ["backup-project"],
  logs: ["project-log"],
  overview: [
    "project",
    "remove-project",
    "deploy",
    "project-log",
    "project-secret",
    "backup-project",
  ],
  releases: ["deploy", "project-log"],
  settings: ["project", "remove-project", "project-secret"],
} as const satisfies Record<ProjectTab, readonly RootOp[]>;

const NOTHING_ALLOWED: ReadonlySet<RootOp> = new Set();

interface HeldProps {
  hub: DaemonHub | null;
  machine: Machine | null;
  project: Project;
  tab: ProjectTab;
}

const Withheld = ({ hub, machine, project, tab }: HeldProps) => {
  if (machine === null) {
    return (
      <Notice>
        <p className="text-sm">
          {`This hub does not list ${project.machine}, so it can ask it for nothing.`}
        </p>
      </Notice>
    );
  }

  const allowed = allowedOps(machine);
  const ops = OPS_ON[tab].filter((op) => !allowed.has(op));

  return ops.length === 0 ? null : (
    <Notice>
      <OpsNote hub={hub} machine={machine} ops={ops} />
    </Notice>
  );
};

const ReleasesMark = ({ project }: { project: Project }) => {
  if (project.deployment.next !== null) {
    return <Going said="a deploy is on its way" />;
  }

  return standingOf(project).kind !== "locked" &&
    project.releases.at(0)?.outcome === "failed" ? (
    <Failed said="the last deploy failed" />
  ) : null;
};

interface TabMarkProps {
  isStale: boolean;
  project: Project;
  shown: ProjectTab;
  tab: ProjectTab;
}

const TabMark = ({ isStale: stale, project, shown, tab }: TabMarkProps) => {
  if (!project.online) {
    return null;
  }

  if (tab === "data") {
    return stale || project.backup?.last.last === "failed" ? (
      <Waiting said="its backups need a look" />
    ) : null;
  }

  if (shown === "overview") {
    return null;
  }

  if (tab === "releases") {
    return <ReleasesMark project={project} />;
  }

  const { kind } = standingOf(project);

  return tab === "overview" && (kind === "down" || kind === "silent") ? (
    <Failed said="it does not answer" />
  ) : null;
};

type KnownProps = Omit<ProjectPageProps, "project"> & {
  project: Project;
};

const Known = ({
  hub,
  machine,
  now,
  project,
  route: { release, tab },
  troubles,
}: KnownProps) => {
  const base = useId();
  const allowed = machine === null ? NOTHING_ALLOWED : allowedOps(machine);
  const readable = allowed.has("project-log");
  const control = useDeploy(project);
  const shown = releaseNamed(project, useShownDeploy(project));
  const standing = standingOf(project);
  const stale = isStale(project, troubles);
  const held = { hub, machine, project };
  const { name } = project;

  const locked =
    standing.kind === "locked" && project.deployKey !== null
      ? { deployKey: project.deployKey, release: standing.release }
      : null;

  const foot = allowed.has("deploy") ? (
    <DeployFoot control={control} now={now} project={project} />
  ) : undefined;

  const routeOf = (to: ProjectTab) =>
    ({
      name,
      kind: "project",
      machine: project.machine,
      tab: to,
    }) satisfies Route;

  const showOverview = () => {
    router.navigate(routeOf("overview"));
    document
      .querySelector<HTMLElement>(
        `#${CSS.escape(tabIdsOf(base, "overview").tab)}`
      )
      ?.focus();
  };

  const deployFromSettings = () => {
    control.send(null);
    showOverview();
  };

  return (
    <>
      <PageTop
        base={base}
        current={tab}
        head={
          <div>
            <ProjectHead name={name}>
              <span className={`${STATE_PILL} bg-fg/4 px-3`}>
                <StandingText alone project={project} standing={standing} />
              </span>
            </ProjectHead>
            <p className="text-muted mt-2 flex text-sm leading-normal">
              <Clipped>
                {`On ${project.machine}, from ${sourceText(project)}`}
              </Clipped>
            </p>
          </div>
        }
        tabs={
          <PageTabs
            base={base}
            current={tab}
            label={name}
            tabs={PROJECT_TABS.map((key) => ({
              key,
              label: PROJECT_TAB_LABEL[key],
              mark: (
                <TabMark
                  isStale={stale}
                  project={project}
                  shown={tab}
                  tab={key}
                />
              ),
              to: routeOf(key),
            }))}
          />
        }
      />
      <TabPanel base={base} current={tab} tab="overview">
        <ProjectBody
          facts={
            <Facts
              locked={locked !== null}
              machine={machine}
              project={project}
            />
          }
        >
          <Withheld {...held} tab="overview" />
          {locked === null ? null : (
            <DeployKeyPanel
              {...locked}
              foot={foot}
              now={now}
              project={project}
            />
          )}
          <Panel
            foot={locked === null ? foot : undefined}
            title="What visitors get"
          >
            <Live now={now} project={project} />
          </Panel>
          {shown === null || shown.id === locked?.release.id ? null : (
            <DeployPanel
              now={now}
              project={project}
              readable={readable}
              release={shown}
            />
          )}
          {project.watch === null || project.deployment.live === null ? null : (
            <ProjectUptime now={now} project={project} watch={project.watch} />
          )}
          <NewestReleases now={now} project={project} readable={readable} />
        </ProjectBody>
      </TabPanel>
      <TabPanel base={base} current={tab} tab="releases">
        <Withheld {...held} tab="releases" />
        <AllReleases
          canRollBack={actsOn(project, machine).includes("roll-back")}
          now={now}
          onTaken={showOverview}
          project={project}
          readable={readable}
        />
      </TabPanel>
      <TabPanel base={base} current={tab} tab="logs">
        {readable ? (
          <ProjectLogs
            project={project}
            release={release}
            shown={tab === "logs"}
          />
        ) : (
          <Withheld {...held} tab="logs" />
        )}
      </TabPanel>
      <TabPanel base={base} current={tab} tab="data">
        <Withheld {...held} tab="data" />
        <KeptData
          allowed={allowed.has("backup-project")}
          canChange={allowed.has("project")}
          now={now}
          project={project}
          stale={stale}
        />
      </TabPanel>
      <TabPanel base={base} current={tab} tab="settings">
        <Withheld {...held} tab="settings" />
        <SetUp canChange={allowed.has("project")} project={project} />
        <Secrets
          allowed={allowed.has("project-secret")}
          onDeploy={
            allowed.has("deploy") && project.deployment.next === null
              ? deployFromSettings
              : null
          }
          project={project}
        />
        {allowed.has("remove-project") ? (
          <RemoveProject project={project} />
        ) : null}
      </TabPanel>
    </>
  );
};

interface ProjectActionsProps {
  machines: readonly Machine[];
  /** What the hub deploys, or null while it has not said. */
  projects: readonly Project[] | null;
  route: Route;
}

/** What the top bar offers on a project's page: the site itself, and the form that changes it. */
export const ProjectActions = ({
  machines,
  projects,
  route,
}: ProjectActionsProps) => {
  const project =
    route.kind === "project"
      ? projects?.find((each) => isProject(each, route))
      : undefined;

  if (project === undefined) {
    return null;
  }

  const [domain] = project.domains;
  const machine = machines.find(({ name }) => name === project.machine);

  return (
    <>
      {domain === undefined || project.deployment.live === null ? null : (
        <a
          className={`${PILL} max-side:hidden`}
          href={addressOf(domain)}
          rel="noreferrer"
          target="_blank"
        >
          Visit
          <LinkOutIcon />
        </a>
      )}
      {machine !== undefined && allowedOps(machine).has("project") ? (
        <PageLink
          className={PILL}
          href={hrefOf({
            kind: "project-form",
            of: { machine: project.machine, name: project.name },
          })}
        >
          Change
        </PageLink>
      ) : null}
    </>
  );
};

interface ProjectPageProps {
  hub: DaemonHub | null;
  machine: Machine | null;
  now: number;
  project: Project | null;
  /** The project the address names, which the hub may not list, and the tab it opens. */
  route: Extract<Route, { kind: "project" }>;
  troubles: Snapshot["projectTroubles"];
}

/**
 * One project's own page: its name and how it stands, and five tabs under it. Overview says what
 * visitors get, the deploy on its way or the one that failed, how it has answered and its newest
 * releases, beside the facts that do not change by themselves. Releases, Logs and Data each hold
 * all there is of one thing, and Settings what it is set to, its secrets and the way to remove it.
 * Each says what its machine does not let this hub ask.
 */
export const ProjectPage = ({ project, route, ...rest }: ProjectPageProps) =>
  project === null ? (
    <NoSuch
      list={{ href: hrefOf({ kind: "projects" }), label: "See all projects" }}
      title="No such project"
    >
      {notKnown(route)}
    </NoSuch>
  ) : (
    <Known {...rest} project={project} route={route} />
  );
