import type { ReactNode } from "react";

import { AppLog } from "@/components/app-log";
import { SystemMark } from "@/components/brand";
import {
  DeployFoot,
  DeployPanel,
  useDeploy,
  useShownDeploy,
} from "@/components/deploy";
import { CopyDeployKey, DeployKeyPanel } from "@/components/deploy-key";
import {
  Badge,
  CARD,
  EmptyCard,
  Panel,
  PILL,
  Section,
  UNDERLINED_LINK,
} from "@/components/frame";
import { OpsNote } from "@/components/host";
import { LinkOutIcon } from "@/components/icons";
import { KeptData } from "@/components/kept-data";
import { TEXT_LINK } from "@/components/list";
import { STATE_PILL } from "@/components/machine-view";
import { RunMark } from "@/components/mark";
import { NoSuch } from "@/components/no-such";
import { PageLink } from "@/components/page-link";
import { Clipped } from "@/components/popover";
import { ProjectBody, ProjectHead } from "@/components/project-frame";
import { RemoveProject } from "@/components/remove-project";
import { Secrets } from "@/components/secrets";
import { StandingText } from "@/components/standing";
import { Notice } from "@/components/tab-parts";
import { ProjectUptime } from "@/components/watch";
import { exactTime } from "@/lib/activity";
import { allowedOps } from "@/lib/host";
import type { DaemonHub, RootOp } from "@/lib/host";
import { isStale } from "@/lib/look";
import { ago } from "@/lib/machines";
import type { Machine, Snapshot } from "@/lib/machines";
import {
  addressOf,
  certificateText,
  isProject,
  NEEDED_KEY,
  releaseNamed,
  roleOf,
  shortOf,
  sourceText,
  standingOf,
  whyText,
} from "@/lib/projects";
import type { Domain, Project, ProjectName, Release } from "@/lib/projects";
import { hostAndPath, repoPage } from "@/lib/repo";
import { hrefOf } from "@/lib/route";
import type { Route } from "@/lib/route";

const OPEN_PORTS =
  "https://github.com/PunGrumpy/devbox/blob/main/docs/projects.md#open-the-ports-on-t3os";

const When = ({ at, now }: { at: string; now: number }) => (
  <time className="tabular-nums" dateTime={at} title={exactTime(at)}>
    {ago(at, now)}
  </time>
);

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

const Of = ({ release }: { release: Release }) => {
  const short = shortOf(release);

  return short === null ? null : (
    <Clipped className="text-muted max-w-full font-mono text-xs">
      {short}
    </Clipped>
  );
};

const Back = ({ release: { back } }: { release: Release }) =>
  back === null ? null : (
    <span className="text-muted">{`Back to release ${back}`}</span>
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

const OUTCOME_MARK = new Map([
  ["deploying", "running"],
  ["failed", "failed"],
]);

const Role = ({ project, release }: { project: Project; release: Release }) => {
  const { deployment } = project;
  const role = roleOf(release, project);

  const mark =
    role === NEEDED_KEY ? undefined : OUTCOME_MARK.get(release.outcome);

  if (
    role === "Live" ||
    (mark === undefined && release.id === deployment.kept)
  ) {
    return <Badge>{role}</Badge>;
  }

  return (
    <span
      className={`flex items-center gap-2 ${mark === "failed" ? "text-fg" : "text-muted"}`}
    >
      {mark === undefined ? null : <RunMark status={mark} />}
      {role}
    </span>
  );
};

const Releases = ({ now, project }: { now: number; project: Project }) => (
  <Section count={project.releases.length} title="Releases">
    <ol className={`${CARD} divide-line flex flex-col divide-y`}>
      {project.releases.map((release) => (
        <li className="flex flex-col gap-1 px-4 py-3 text-sm" key={release.id}>
          <span className="flex flex-wrap items-center gap-x-4 gap-y-1">
            <span className="tabular-nums">{`Release ${release.id}`}</span>
            <Back release={release} />
            <Of release={release} />
            <Role project={project} release={release} />
            <span className="text-muted w-full wrap-anywhere @lg:ml-auto @lg:w-auto">
              {`${release.askedBy}, `}
              <When at={release.askedAt} now={now} />
            </span>
          </span>
          {release.why === null ||
          roleOf(release, project) === NEEDED_KEY ? null : (
            <span className="text-muted wrap-anywhere">
              {whyText(release.why)}
            </span>
          )}
        </li>
      ))}
    </ol>
  </Section>
);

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

const ASKED = [
  "project",
  "remove-project",
  "deploy",
  "project-log",
  "project-secret",
  "backup-project",
] as const satisfies readonly RootOp[];

const NOTHING_ALLOWED: ReadonlySet<RootOp> = new Set();

interface HeldProps {
  hub: DaemonHub | null;
  machine: Machine | null;
  ops: readonly RootOp[];
  project: Project;
}

const Withheld = ({ hub, machine, ops, project }: HeldProps) => {
  if (machine === null) {
    return (
      <Notice>
        <p className="text-sm">
          {`This hub does not list ${project.machine}, so it can ask it for nothing.`}
        </p>
      </Notice>
    );
  }

  return ops.length === 0 ? null : (
    <Notice>
      <OpsNote hub={hub} machine={machine} ops={ops} />
    </Notice>
  );
};

type KnownProps = Omit<ProjectPageProps, "project" | "route"> & {
  project: Project;
};

const Known = ({ hub, machine, now, project, troubles }: KnownProps) => {
  const allowed = machine === null ? NOTHING_ALLOWED : allowedOps(machine);
  const readable = allowed.has("project-log");
  const control = useDeploy(project);
  const shown = releaseNamed(project, useShownDeploy(project));
  const standing = standingOf(project);

  const locked =
    standing.kind === "locked" && project.deployKey !== null
      ? { deployKey: project.deployKey, release: standing.release }
      : null;

  const foot = allowed.has("deploy") ? (
    <DeployFoot control={control} now={now} project={project} />
  ) : undefined;

  return (
    <>
      <ProjectHead name={project.name}>
        <span className={`${STATE_PILL} bg-fg/4 px-3`}>
          <StandingText alone project={project} standing={standing} />
        </span>
      </ProjectHead>
      <ProjectBody
        facts={
          <Facts locked={locked !== null} machine={machine} project={project} />
        }
      >
        <Withheld
          hub={hub}
          machine={machine}
          ops={ASKED.filter((op) => !allowed.has(op))}
          project={project}
        />
        {locked === null ? null : (
          <DeployKeyPanel {...locked} foot={foot} now={now} project={project} />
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
        <Releases now={now} project={project} />
        <KeptData
          allowed={allowed.has("backup-project")}
          now={now}
          project={project}
          stale={isStale(project, troubles)}
        />
        <Secrets
          allowed={allowed.has("project-secret")}
          onDeploy={
            allowed.has("deploy") && project.deployment.next === null
              ? () => {
                  control.send(null);
                }
              : null
          }
          project={project}
        />
        {readable && project.deployment.live !== null ? (
          <AppLog project={project} />
        ) : null}
        {allowed.has("remove-project") ? (
          <RemoveProject project={project} />
        ) : null}
      </ProjectBody>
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
  /** The project the address names, for when the hub lists none by that name. */
  route: ProjectName;
  troubles: Snapshot["projectTroubles"];
}

/**
 * One project's own page: its name and how it stands, then what visitors get, the deploy on its way
 * or the one that failed, how it has answered, its releases, its data and secrets, and what its
 * machine lets this hub ask of it. Beside them, where the page is wide enough, stay the facts that
 * do not change by themselves: where it runs, what it is built from and its domains.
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
    <Known {...rest} project={project} />
  );
