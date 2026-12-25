import { z } from "zod";

import type { Machine } from "@/lib/machines";

/** The steps of a deploy, in the order devboxd takes them. */
export const DEPLOY_STEPS = [
  "build",
  "start",
  "check",
  "switch",
  "settle",
] as const;

export type DeployStep = (typeof DEPLOY_STEPS)[number];

/** Whether the page knows `step`. A machine may be newer than the page, so it may name another. */
export const isDeployStep = (step: string | null): step is DeployStep =>
  DEPLOY_STEPS.some((known) => known === step);

const releaseSchema = z.object({
  askedAt: z.string(),
  askedBy: z.string(),
  endedAt: z.string().nullable(),
  id: z.string(),
  of: z.string().nullable(),
  outcome: z.string(),
  step: z.string().nullable(),
  why: z.string().nullable(),
});

/** One version of a project, as `Release` in packages/machine/src/project.ts shapes it. */
export type Release = z.infer<typeof releaseSchema>;

/** A project as its machine reports it, as `Project` in packages/machine/src/project.ts shapes it. */
export const reportSchema = z.object({
  deployment: z.object({
    kept: z.string().nullable(),
    live: z.string().nullable(),
    next: z.string().nullable(),
  }),
  domains: z.array(z.object({ certificate: z.string(), name: z.string() })),
  health: z.string(),
  name: z.string(),
  port: z.number(),
  releases: z.array(releaseSchema),
  running: z.boolean(),
  secrets: z.array(z.string()),
  source: z.object({
    branch: z.string().optional(),
    image: z.string().optional(),
    kind: z.string(),
    url: z.string().optional(),
  }),
});

export type Report = z.infer<typeof reportSchema>;

const projectSchema = reportSchema.extend({
  machine: z.string(),
  online: z.boolean(),
});

/** A project as the hub lists it: what its machine reports, with the machine and whether it is online. */
export type Project = z.infer<typeof projectSchema>;

export type Domain = Project["domains"][number];

/** What `GET /api/projects` answers. */
export const fleetSchema = z.object({ projects: z.array(projectSchema) });

/** What names one project: its name is its own only on its machine. */
export type ProjectName = Pick<Project, "machine" | "name">;

export const isProject = (one: ProjectName, other: ProjectName) =>
  one.machine === other.machine && one.name === other.name;

const COMMIT = /^[0-9a-f]{40}$/u;
const DIGEST = /sha256:[0-9a-f]{64}$/u;
const COMMIT_SHOWN = 7;
const DIGEST_SHOWN = 19;

/**
 * What a release was built from, as short as git and docker write it, or null until its machine
 * has read it.
 */
export const shortOf = ({ of }: Pick<Release, "of">) => {
  if (of === null) {
    return null;
  }

  if (COMMIT.test(of)) {
    return of.slice(0, COMMIT_SHOWN);
  }

  const digest = DIGEST.exec(of);

  return digest === null ? of : digest[0].slice(0, DIGEST_SHOWN);
};

const hostAndPath = (url: string) =>
  url.replace(/^https?:\/\//u, "").replace(/\.git$/u, "");

/** Where a project comes from, in the few words a row has room for. */
export const sourceText = ({
  source: { branch, image, kind, url },
}: Pick<Project, "source">) => {
  if (image !== undefined) {
    return image;
  }

  if (url === undefined) {
    return kind;
  }

  return branch === undefined
    ? hostAndPath(url)
    : `${hostAndPath(url)}, ${branch}`;
};

/** The release of `project` by its id, or null when there is none or the hub no longer lists it. */
export const releaseNamed = (
  { releases }: Pick<Project, "releases">,
  id: string | null
) => releases.find((release) => release.id === id) ?? null;

/** The release someone asked for last: a new one, or one that was kept and is wanted back. */
export const lastAsked = ({ releases }: Pick<Project, "releases">) => {
  let last: Release | null = null;

  for (const release of releases) {
    if (
      last === null ||
      Date.parse(release.askedAt) > Date.parse(last.askedAt)
    ) {
      last = release;
    }
  }

  return last;
};

/** Whether `id` goes back to a release that came before the newest one. */
export const isRollback = (
  { releases }: Pick<Project, "releases">,
  id: string
) => releases.length > 0 && releases[0]?.id !== id;

/** How a project stands: what is on its way, what is wrong, or what visitors get. */
export type Standing =
  | { readonly kind: "deploying"; readonly id: string }
  | { readonly kind: "down"; readonly id: string }
  | { readonly kind: "failed"; readonly release: Release }
  | { readonly kind: "live"; readonly id: string }
  | { readonly kind: "none" };

type Deployed = Pick<Project, "deployment" | "releases" | "running">;

/** How `project` stands. One whose container stopped comes before one whose last deploy failed. */
export const standingOf = (project: Deployed) => {
  const { live, next } = project.deployment;

  if (next !== null) {
    return { id: next, kind: "deploying" } satisfies Standing;
  }

  if (live !== null && !project.running) {
    return { id: live, kind: "down" } satisfies Standing;
  }

  const last = lastAsked(project);

  if (last?.outcome === "failed") {
    return { kind: "failed", release: last } satisfies Standing;
  }

  return (
    live === null ? { kind: "none" } : { id: live, kind: "live" }
  ) satisfies Standing;
};

const whileDeploying = (
  step: string | null,
  id: string,
  live: string | null
) => {
  if (step === "switch") {
    return `Visitors are moving to release ${id} now.`;
  }

  if (step === "settle") {
    return `Visitors get release ${id} now. It is still being checked.`;
  }

  if (step !== null && !isDeployStep(step)) {
    return `The deploy is at ${step}, a step this page does not know.`;
  }

  return live === null
    ? "Visitors get nothing yet. This is the first release."
    : `Visitors still get release ${live}, until the switch.`;
};

/**
 * What visitors get, in a sentence. Until the switch it is what they had before, and a deploy
 * that fails leaves them with it.
 */
export const visitorsGet = (project: Deployed) => {
  const standing = standingOf(project);
  const { live } = project.deployment;

  switch (standing.kind) {
    case "deploying": {
      return whileDeploying(
        releaseNamed(project, standing.id)?.step ?? null,
        standing.id,
        live
      );
    }

    case "down": {
      return `Visitors get an error. The container of release ${standing.id} is not running.`;
    }

    case "failed": {
      return live === null
        ? "Visitors get nothing, as before. No release is live yet."
        : `Visitors still get release ${live}, as before.`;
    }

    case "live": {
      return `Visitors get release ${standing.id}.`;
    }

    case "none": {
      return "Visitors get nothing yet. No release is live.";
    }

    default: {
      return standing satisfies never;
    }
  }
};

/** Why a release failed, as its machine says it, as a sentence. */
export const whyText = (why: string) => {
  const said = `${why.charAt(0).toUpperCase()}${why.slice(1).trimEnd()}`;

  return /[.!?]$/u.test(said) ? said : `${said}.`;
};

/** What a release is to its project now, for the list of its releases. */
export const roleOf = (
  { id, outcome, step }: Release,
  { deployment }: Pick<Project, "deployment">
) => {
  if (id === deployment.next) {
    return "On its way";
  }

  if (id === deployment.live) {
    return "Live";
  }

  if (outcome === "failed") {
    return step === null ? "Failed" : `Failed at ${step}`;
  }

  return id === deployment.kept ? "Kept for a rollback" : "Replaced";
};

const CERTIFICATE = new Map([
  ["off", "No HTTPS"],
  ["valid", "Certificate valid"],
  ["waiting", "Waiting for a certificate"],
]);

/** How a domain's certificate stands, in words, or as its machine says it. */
export const certificateText = ({ certificate }: Domain) =>
  CERTIFICATE.get(certificate) ?? certificate;

/** Where a domain opens: over HTTPS, unless its project has it off. */
export const addressOf = ({ certificate, name }: Domain) =>
  `${certificate === "off" ? "http" : "https"}://${name}`;

const isSettled = ({ certificate }: Domain) =>
  certificate === "valid" || certificate === "off";

/** The first of `domains` whose certificate needs a look, or null when none does. */
export const openDomain = (domains: readonly Domain[]) =>
  domains.find((domain) => !isSettled(domain)) ?? null;

/** The columns of the list of projects. */
export const PROJECT_HEADS = [
  "Project",
  "State",
  "Visitors get",
  "Machine",
  "Domains",
] as const;

/** One project as the list shows it. */
export interface ProjectRow {
  readonly machine: Machine | null;
  readonly project: Project;
  readonly standing: Standing;
}

const collator = new Intl.Collator("en", { numeric: true });

/** Every project with how it stands and its machine, by name and then by machine. */
export const projectRows = (
  projects: readonly Project[],
  machines: readonly Machine[]
) => {
  const byName = new Map(machines.map((machine) => [machine.name, machine]));

  return projects
    .map(
      (project) =>
        ({
          project,
          machine: byName.get(project.machine) ?? null,
          standing: standingOf(project),
        }) satisfies ProjectRow
    )
    .toSorted(
      (a, b) =>
        collator.compare(a.project.name, b.project.name) ||
        collator.compare(a.project.machine, b.project.machine)
    );
};

/** The rows whose name, machine, source or a domain holds `query`. */
export const projectsFound = (rows: readonly ProjectRow[], query: string) => {
  const wanted = query.trim().toLowerCase();

  return rows.filter(({ project }) =>
    [
      project.name,
      project.machine,
      sourceText(project),
      ...project.domains.map(({ name }) => name),
    ].some((text) => text.toLowerCase().includes(wanted))
  );
};

/** The file on its machine that holds a project's secrets, which only a person there writes. */
export const secretsFile = ({ name }: Pick<Project, "name">) =>
  `/etc/devbox/projects/${name}.env`;
