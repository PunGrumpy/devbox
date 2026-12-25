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
  CardFoot,
  EmptyCard,
  Panel,
  QUIET_LINK,
  Section,
  UNDERLINED_LINK,
} from "@/components/frame";
import { OpsNote } from "@/components/host";
import { LinkOutIcon } from "@/components/icons";
import { TEXT_LINK } from "@/components/list";
import { RunMark } from "@/components/mark";
import { PageLink } from "@/components/page-link";
import { Clipped } from "@/components/popover";
import { RemoveProject } from "@/components/remove-project";
import { Notice } from "@/components/tab-parts";
import { ProjectUptime } from "@/components/watch";
import { exactTime } from "@/lib/activity";
import { allowedOps } from "@/lib/host";
import type { DaemonHub, RootOp } from "@/lib/host";
import { ago } from "@/lib/machines";
import type { Machine } from "@/lib/machines";
import {
  addressOf,
  certificateText,
  NEEDED_KEY,
  releaseNamed,
  roleOf,
  secretsFile,
  shortOf,
  sourceText,
  standingOf,
  whyText,
} from "@/lib/projects";
import type { Domain, Project, ProjectName, Release } from "@/lib/projects";
import { repoPage } from "@/lib/repo";
import { hrefOf } from "@/lib/route";

const When = ({ at, now }: { at: string; now: number }) => (
  <time className="tabular-nums" dateTime={at} title={exactTime(at)}>
    {ago(at, now)}
  </time>
);

const Fact = ({ children, label }: { children: ReactNode; label: string }) => (
  <div className="flex max-w-full min-w-0 items-center gap-2">
    <dt className="text-muted shrink-0">{label}</dt>
    <dd className="flex min-w-0 items-center gap-2">{children}</dd>
  </div>
);

const Source = ({ project }: { project: Project }) => {
  const text = <Clipped>{sourceText(project)}</Clipped>;
  const { url } = project.source;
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

interface FactsProps {
  changeable: boolean;
  locked: boolean;
  machine: Machine | null;
  project: Project;
}

const Facts = ({ changeable, locked, machine, project }: FactsProps) => (
  <div className="flex items-start justify-between gap-4">
    <dl className="flex min-w-0 flex-wrap gap-x-8 gap-y-2 text-sm">
      <Fact label="Runs on">
        <RunsOn machine={machine} project={project} />
      </Fact>
      <Fact label={project.source.image === undefined ? "Repo" : "Image"}>
        <Source project={project} />
      </Fact>
      <Fact label="Checked at">
        <Clipped className="font-mono text-xs">
          {`:${project.port}${project.health}`}
        </Clipped>
      </Fact>
      {project.deployKey === null || locked ? null : (
        <Fact label="Deploy key">
          <CopyDeployKey deployKey={project.deployKey} />
        </Fact>
      )}
    </dl>
    {changeable ? (
      <PageLink
        className={QUIET_LINK}
        href={hrefOf({
          kind: "project-form",
          of: { machine: project.machine, name: project.name },
        })}
      >
        Change
      </PageLink>
    ) : null}
  </div>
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

const Domains = ({ domains }: Pick<Project, "domains">) => (
  <Panel flush meta={String(domains.length)} title="Domains">
    <ul className="divide-line flex flex-col divide-y">
      {domains.map((domain: Domain) => (
        <li
          className="flex flex-wrap items-center gap-x-4 gap-y-1 px-4 py-3 text-sm"
          key={domain.name}
        >
          <a
            className="hover:text-muted flex max-w-full min-w-0 flex-1 basis-40 items-center gap-1 transition-[color] duration-(--speed-quick)"
            href={addressOf(domain)}
            rel="noreferrer"
            target="_blank"
          >
            <Clipped>{domain.name}</Clipped>
            <LinkOutIcon className="text-muted size-3.5 shrink-0" />
          </a>
          <span className="text-muted flex max-w-full min-w-0 items-center gap-2">
            {domain.certificate === "waiting" ? (
              <RunMark status="running" />
            ) : null}
            <Clipped>{certificateText(domain)}</Clipped>
          </span>
        </li>
      ))}
    </ul>
  </Panel>
);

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

const Secrets = ({ project }: { project: Project }) => (
  <Panel
    foot={
      <CardFoot
        note={
          <span className="wrap-anywhere">
            {`A person on ${project.machine} writes them in `}
            <code className="text-fg font-mono text-xs">
              {secretsFile(project)}
            </code>
            . The hub knows their names, never a value.
          </span>
        }
      />
    }
    meta={String(project.secrets.length)}
    title="Secrets"
  >
    {project.secrets.length === 0 ? (
      <p className="text-muted text-sm">None set.</p>
    ) : (
      <ul className="flex flex-wrap gap-2">
        {project.secrets.map((name) => (
          <li
            className="bg-fg/4 text-fg flex max-w-full min-w-0 rounded-full px-2 font-mono text-xs"
            key={name}
          >
            <Clipped>{name}</Clipped>
          </li>
        ))}
      </ul>
    )}
  </Panel>
);

/** What stands where a project would, when the hub lists none by that name on that machine. */
export const Unlisted = ({ route }: { route: ProjectName }) => (
  <EmptyCard>
    <span className="wrap-anywhere">
      {`The hub knows no project named ${route.name} on ${route.machine}.`}
    </span>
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

const Known = ({ hub, machine, now, project }: KnownProps) => {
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
    <div className="@container flex flex-col gap-6">
      <Facts
        changeable={allowed.has("project")}
        locked={locked !== null}
        machine={machine}
        project={project}
      />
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
      <Domains domains={project.domains} />
      <Releases now={now} project={project} />
      <Secrets project={project} />
      {readable && project.deployment.live !== null ? (
        <AppLog project={project} />
      ) : null}
      {allowed.has("remove-project") ? (
        <RemoveProject project={project} />
      ) : null}
    </div>
  );
};

interface ProjectPageProps {
  hub: DaemonHub | null;
  machine: Machine | null;
  now: number;
  project: Project | null;
  /** The project the address names, for when the hub lists none by that name. */
  route: ProjectName;
}

/**
 * One project's own page: where it runs, what visitors get, the deploy on its way or the one that
 * failed, how it has answered, its domains, its releases, its data and secrets, and what its machine lets this hub ask of it.
 */
export const ProjectPage = ({ project, route, ...rest }: ProjectPageProps) =>
  project === null ? (
    <Unlisted route={route} />
  ) : (
    <Known {...rest} project={project} />
  );
