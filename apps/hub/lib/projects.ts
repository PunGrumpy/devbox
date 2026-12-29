import { z } from "zod";

import { ago, backupSchema } from "@/lib/machines";
import type { Machine } from "@/lib/machines";
import { hostAndPath, isSshRepo } from "@/lib/repo";
import { readOnce, remember } from "@/lib/same";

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
  back: z.string().nullable(),
  endedAt: z.string().nullable(),
  id: z.string(),
  of: z.string().nullable(),
  outcome: z.string(),
  step: z.string().nullable(),
  why: z.string().nullable(),
});

/**
 * One version of a project, as `Release` in packages/machine/src/project.ts shapes it. A rollback is
 * one too, with the release it went `back` to.
 */
export type Release = z.infer<typeof releaseSchema>;

const sourceSchema = z.object({
  branch: z.string().optional(),
  follow: z.boolean().optional(),
  image: z.string().optional(),
  kind: z.string(),
  url: z.string().optional(),
});

const seenSpecSchema = z.object({
  data: z.array(z.string()),
  domains: z.array(z.string()),
  health: z.string(),
  https: z.boolean(),
  name: z.string(),
  port: z.number(),
  source: sourceSchema,
});

const watchSchema = z.object({
  days: z.array(
    z.object({ checks: z.number(), day: z.string(), failed: z.number() })
  ),
  since: z.string(),
  up: z.boolean(),
  why: z.string().nullable(),
});

/** Whether a project answers its machine, which asks about once a minute from beside the container. */
export type Watch = z.infer<typeof watchSchema>;

const unreadLinesSchema = z.object({
  first: z.array(z.object({ line: z.number(), why: z.string() })),
  more: z.number(),
});

/** The lines of a project's env file its machine cannot read, by number and what is wrong. */
export type UnreadLines = z.infer<typeof unreadLinesSchema>;

const projectSchema = z.object({
  backup: z.object({ last: backupSchema, running: z.boolean() }).nullable(),
  data: z.array(z.object({ path: z.string(), volume: z.string() })),
  deployKey: z.string().nullable(),
  deployment: z.object({
    kept: z.string().nullable(),
    live: z.string().nullable(),
    next: z.string().nullable(),
  }),
  domains: z.array(z.object({ certificate: z.string(), name: z.string() })),
  health: z.string(),
  machine: z.string(),
  name: z.string(),
  online: z.boolean(),
  port: z.number(),
  releases: z.array(releaseSchema),
  running: z.boolean(),
  sealTo: z.string(),
  secrets: z.array(z.string()).transform((names) => [...new Set(names)]),
  source: sourceSchema,
  spec: seenSpecSchema,
  unreadLines: unreadLinesSchema.optional(),
  watch: watchSchema.nullable(),
});

/**
 * A project as the hub lists it: what its machine reports, as `Project` in
 * packages/machine/src/project.ts shapes it, with the machine and whether it is online. `spec` is
 * what it was last asked to be, which a deploy takes and a change starts from. The rest is what
 * visitors get.
 */
export type Project = z.infer<typeof projectSchema>;

export type Domain = Project["domains"][number];

/** What `GET /api/projects` answers. */
export const fleetSchema = z.object({
  projects: z.array(readOnce(projectSchema)),
});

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

/** How long ago the releases a project's row speaks of were asked for: the live one and the one before. */
export const releaseAges = (project: Project, now: number) =>
  [project.deployment.live, project.deployment.kept].map((id) => {
    const release = releaseNamed(project, id);

    return release === null ? null : ago(release.askedAt, now);
  });

/** Whether a list of projects has the release `id` of the one `named`. */
export const hasRelease =
  (named: ProjectName, id: string) => (projects: readonly Project[]) =>
    projects.some(
      (project) =>
        isProject(project, named) && releaseNamed(project, id) !== null
    );

/** How a project stands: what is on its way, what is wrong, or what visitors get. */
export type Standing =
  | { readonly kind: "deploying"; readonly id: string }
  | { readonly kind: "down"; readonly id: string }
  | { readonly kind: "failed"; readonly release: Release }
  | { readonly kind: "live"; readonly id: string }
  | { readonly kind: "locked"; readonly release: Release }
  | { readonly kind: "none" }
  | { readonly kind: "silent"; readonly id: string };

type Deployed = Pick<
  Project,
  "deployKey" | "deployment" | "releases" | "running" | "spec" | "watch"
>;

// WARNING: a machine words this, as `WANTS_KEY` in packages/machine/src/project.ts; test/projects.test.ts reads it there.
const WANTS_KEY = /\bAdd the project's deploy key to the repo\b/u;

const isLocked = (
  { deployKey, spec }: Pick<Project, "deployKey" | "spec">,
  { outcome, step, why }: Release
) =>
  deployKey !== null &&
  isSshRepo(spec.source.url ?? "") &&
  WANTS_KEY.test(outcome === "failed" && step === "build" ? (why ?? "") : "");

/**
 * How `project` stands. One whose container stopped or no longer answers comes before one whose last
 * deploy failed. `locked` is a private repo its machine cannot read until a person adds its deploy
 * key there, which every new one goes through.
 */
export const standingOf = (project: Deployed) => {
  const { live, next } = project.deployment;

  if (next !== null) {
    return { id: next, kind: "deploying" } satisfies Standing;
  }

  if (live !== null && !project.running) {
    return { id: live, kind: "down" } satisfies Standing;
  }

  if (live !== null && project.watch?.up === false) {
    return { id: live, kind: "silent" } satisfies Standing;
  }

  const last = project.releases.at(0);

  if (last !== undefined && isLocked(project, last)) {
    return { kind: "locked", release: last } satisfies Standing;
  }

  if (last?.outcome === "failed") {
    return { kind: "failed", release: last } satisfies Standing;
  }

  return (
    live === null ? { kind: "none" } : { id: live, kind: "live" }
  ) satisfies Standing;
};

const isAwaitingKey = (project: Project) =>
  project.spec.source.follow === true && standingOf(project).kind === "locked";

/**
 * Whether `project` changes by itself soon: a deploy or a backup is on its way, or its machine tries
 * its repo again until it has the deploy key. One that is away reports none of it.
 */
export const isMoving = (project: Project) =>
  project.online &&
  (project.deployment.next !== null ||
    project.backup?.running === true ||
    isAwaitingKey(project));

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

    case "silent": {
      return `Visitors may get an error. Release ${standing.id} no longer answers its machine.`;
    }

    case "failed":
    case "locked": {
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

/** Why something failed, as its machine says it, as a sentence. devboxd keeps its small letter. */
export const whyText = (why: string) => {
  const first = why.startsWith("devboxd")
    ? why.charAt(0)
    : why.charAt(0).toUpperCase();

  const said = `${first}${why.slice(1).trimEnd()}`;

  return /[.!?]$/u.test(said) ? said : `${said}.`;
};

/** What {@link roleOf} calls a release that found its private repo without the deploy key. */
export const NEEDED_KEY = "Needed the deploy key";

/** What a release is to its project now, for the list of its releases. */
export const roleOf = (
  release: Release,
  project: Pick<Project, "deployKey" | "deployment" | "spec">
) => {
  const { id, outcome, step } = release;
  const { deployment } = project;

  if (id === deployment.next) {
    return "Deploying";
  }

  if (id === deployment.live) {
    return "Live";
  }

  if (isLocked(project, release)) {
    return NEEDED_KEY;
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

/** How a domain's certificate stands, in words. A state from a newer devboxd is unknown here, with its own word beside it. */
export const certificateText = ({ certificate }: Domain) =>
  CERTIFICATE.get(certificate) ?? `Unknown (${certificate})`;

/** Where a domain opens: over HTTPS, unless its project has it off. */
export const addressOf = ({ certificate, name }: Domain) =>
  `${certificate === "off" ? "http" : "https"}://${name}`;

/** Whether nothing about a domain's certificate wants a look. */
export const isSettled = ({ certificate }: Domain) =>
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

const projectRow = remember(
  (project: Project, machine: Machine | null) =>
    ({ machine, project, standing: standingOf(project) }) satisfies ProjectRow
);

/** Every project with how it stands and its machine, by name and then by machine. */
export const projectRows = (
  projects: readonly Project[],
  machines: readonly Machine[]
) => {
  const byName = new Map(machines.map((machine) => [machine.name, machine]));

  return projects
    .map((project) => projectRow(project, byName.get(project.machine) ?? null))
    .toSorted(
      (a, b) =>
        collator.compare(a.project.name, b.project.name) ||
        collator.compare(a.project.machine, b.project.machine)
    );
};

/** What a row of the list says of a project in words. */
export const projectWords = ({ project }: ProjectRow) => [
  project.name,
  project.machine,
  sourceText(project),
  ...project.domains.map(({ name }) => name),
];

/** The rows whose name, machine, source or a domain holds `query`. */
export const projectsFound = (rows: readonly ProjectRow[], query: string) => {
  const wanted = query.trim().toLowerCase();

  return rows.filter((row) =>
    projectWords(row).some((text) => text.toLowerCase().includes(wanted))
  );
};

/** The file on its machine that holds a project's secrets, one `NAME=value` to a line. */
export const secretsFile = ({ name }: Pick<Project, "name">) =>
  `/etc/devbox/projects/${name}.env`;

/**
 * The folders `project` keeps, each with the volume it is in and whether a deploy still uses it. One
 * the next release makes has no volume yet, and one a change took off keeps its volume.
 */
export const foldersOf = ({ data, spec }: Pick<Project, "data" | "spec">) => {
  const made = new Map(data.map(({ path, volume }) => [path, volume]));
  const wanted = new Set(spec.data);

  return [
    ...spec.data.map((path) => ({
      path,
      used: true,
      volume: made.get(path) ?? null,
    })),
    ...data.flatMap(({ path, volume }) =>
      wanted.has(path) ? [] : [{ path, volume, used: false }]
    ),
  ];
};
