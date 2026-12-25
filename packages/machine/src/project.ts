import { Option, Result, Schema } from "effect";

import type { Fields } from "./signed.ts";

// WARNING: these patterns keep options, quotes and shell words out of the docker, git and Caddyfile devboxd writes as root; loosen none without a test in daemon-projects.test.ts.
const NAME = /^[a-z0-9](?:[a-z0-9-]{0,30}[a-z0-9])?$/u;

const DOMAIN =
  /^(?=.{3,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/u;

const REPO =
  /^https:\/\/[A-Za-z0-9.-]{1,253}(?::\d{1,5})?(?:\/[A-Za-z0-9_~][A-Za-z0-9._~-]{0,99}){1,8}$/u;

const BRANCH =
  /^(?!.*(?:\.\.|\/\/|\.lock$|[./]$))[A-Za-z0-9_][A-Za-z0-9._/-]{0,99}$/u;

const IMAGE = /^[a-z0-9][A-Za-z0-9._:/@-]{0,299}$/u;
const HEALTH = /^\/[A-Za-z0-9._~/-]{0,199}$/u;
const RELEASE = /^[1-9]\d{0,8}$/u;
const ASKED_BY = /^[A-Za-z0-9][A-Za-z0-9 ._-]{0,63}$/u;

const text = (pattern: RegExp, message: string) =>
  Schema.String.pipe(
    Schema.check(Schema.isPattern(pattern, { message, description: message }))
  );

/** The most domains one project answers on. */
export const MAX_DOMAINS = 5;

/** The most lines of a project's log one read asks for. */
export const MAX_PROJECT_LINES = 200;

export const ProjectName = text(
  NAME,
  "a project's name is 1 to 32 lowercase letters, digits and '-', with a letter or digit at each end"
);

/**
 * Where a project's releases come from: an image from a registry, or a repo with a Dockerfile at its
 * root, which the machine builds. Each is public, since a project has no place for a login.
 */
export const ProjectSource = Schema.Union([
  Schema.Struct({
    kind: Schema.Literal("image"),
    image: text(IMAGE, "expected an image such as ghcr.io/example/web:1.4"),
  }),
  Schema.Struct({
    kind: Schema.Literal("repo"),
    url: text(
      REPO,
      "expected an https address with no login in it, such as https://github.com/example/web"
    ),
    branch: text(BRANCH, "expected a branch such as main"),
  }),
]);

export type ProjectSource = typeof ProjectSource.Type;

/**
 * What a person says of a project: where its releases come from, the port its container listens on,
 * the path that answers once it is up, and the domains visitors reach it at. With `https`, the
 * machine gets and renews a certificate for each domain, so each must point at the machine.
 */
export const ProjectSpec = Schema.Struct({
  name: ProjectName,
  source: ProjectSource,
  port: Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 65_535 })),
  health: text(HEALTH, "expected a path such as /healthz"),
  domains: Schema.NonEmptyArray(
    text(DOMAIN, "expected a domain such as app.example.com")
  ).check(Schema.isMaxLength(MAX_DOMAINS)),
  https: Schema.Boolean,
});

export type ProjectSpec = typeof ProjectSpec.Type;

/** A release's id: the first is 1, and each one after counts on from it. */
export const ReleaseId = text(RELEASE, "a release is a number, such as 3");

/** Who asked for a release: a GitHub login, or `AGENT`. */
export const AskedBy = text(ASKED_BY, "expected who asks");

/** Who asked, for a release a coding agent asked for over MCP. */
export const AGENT = "agent over MCP";

const SeenSource = Schema.Struct({
  kind: Schema.String,
  image: Schema.optionalKey(Schema.String),
  url: Schema.optionalKey(Schema.String),
  branch: Schema.optionalKey(Schema.String),
});

/**
 * One release, as a machine reports it. `of` is the image's digest or the commit it was built from,
 * null until the machine has read it. `back` is the release a rollback went back to, and null for any
 * other. Once a release has ended, nothing about it changes. `outcome` is `deploying`, `deployed` or `failed`. `step` is
 * the one it is at or failed at, `build`, `start`, `check`, `switch` or `settle`, null once deployed,
 * and `why` says why it failed. Each is any string on the wire, so a hub older than a step still
 * keeps the rest of the report.
 */
export const Release = Schema.Struct({
  id: Schema.String,
  of: Schema.NullOr(Schema.String),
  askedAt: Schema.String,
  askedBy: Schema.String,
  back: Schema.NullOr(Schema.String),
  endedAt: Schema.NullOr(Schema.String),
  outcome: Schema.String,
  step: Schema.NullOr(Schema.String),
  why: Schema.NullOr(Schema.String),
});

export type Release = typeof Release.Type;

/**
 * A domain and its certificate: `valid` once the machine holds one, `waiting` until then, and `off`
 * for a project without https.
 */
export const ProjectDomain = Schema.Struct({
  name: Schema.String,
  certificate: Schema.String,
});

export type ProjectDomain = typeof ProjectDomain.Type;

/** What a project was last set to, as a machine reports it. */
export const SeenSpec = Schema.Struct({
  name: Schema.String,
  source: SeenSource,
  port: Schema.Int,
  health: Schema.String,
  domains: Schema.Array(Schema.String),
  https: Schema.Boolean,
});

/**
 * A project, as the machine it runs on reports it. Its source, port, health and domains are the live
 * release's, or the newest one's before the first is live. `spec` is the newest release's, live or
 * not, which is what the next deploy uses and what a change starts from. `deployment` names the release visitors
 * get, the one before it, which stays on the machine for a rollback, and the one on its way.
 * `running` is whether the live release's container runs. `secrets` are the names in the project's
 * env file on the machine, never a value. `releases` are the newest first. The source's `kind` is any
 * string on the wire, for the reason `Release` gives.
 */
export const Project = Schema.Struct({
  name: Schema.String,
  source: SeenSource,
  port: Schema.Int,
  health: Schema.String,
  domains: Schema.Array(ProjectDomain),
  spec: SeenSpec,
  deployment: Schema.Struct({
    live: Schema.NullOr(Schema.String),
    kept: Schema.NullOr(Schema.String),
    next: Schema.NullOr(Schema.String),
  }),
  running: Schema.Boolean,
  secrets: Schema.Array(Schema.String),
  releases: Schema.Array(Release),
});

export type Project = typeof Project.Type;

/** What a machine answers a deploy it took with. */
export const Deploying = Schema.Struct({
  project: Schema.String,
  release: Schema.String,
});

/** What a machine answers once a project is gone from it. */
export const RemovedProject = Schema.Struct({ removed: Schema.String });

/**
 * The last lines of a project's log, with the project as it stands now, so a page that follows a
 * deploy needs no other read. `cut` is whether any line was left out or shortened to fit.
 */
export const ProjectLog = Schema.Struct({
  project: Project,
  release: Schema.String,
  log: Schema.String,
  lines: Schema.Array(Schema.String),
  cut: Schema.Boolean,
});

/** Why a project is refused, before anything is signed and again on the machine. */
export const PROJECT_REFUSED =
  "that is not a project: name, source, port, health, domains and https";

/** Why a request that names no project, or one no machine could hold, is refused. */
export const PROJECT_NAME_REFUSED =
  "a project's name is lowercase letters, digits and '-', 32 at most";

export const RELEASE_REFUSED = "a release is a number, such as 3";

export const PROJECT_LOG_REFUSED = `a project's log read asks for 1 to ${MAX_PROJECT_LINES} lines of "deploy" or "app"`;

/** What devboxd answers, with 409, to a project where docker does not answer. */
export const NO_DOCKER =
  "docker does not answer on this machine, so devboxd runs no projects here";

/** What devboxd answers, with 404, to a request for a project it does not hold. */
export const NO_PROJECT = "this machine has no project of that name";

/** What devboxd answers, with 409, to a deploy while another of the same project is on its way. */
export const DEPLOY_RUNNING = "a deploy of that project is already on its way";

/** What devboxd answers, with 409, to a rollback to any release but the one it kept. */
export const NOT_KEPT =
  "that release is not on this machine any more, and only the one before the live one is kept";

/** What devboxd answers, with 409, to a deploy that names the release visitors already get. */
export const ALREADY_LIVE = "that release is already live";

/** What devboxd answers, with 409, to a project or a rollback on a domain another project there has. */
export const DOMAIN_TAKEN =
  "another project on this machine already answers on one of those domains";

/** What devboxd answers, with 502, when it could not take a project off the machine whole. */
export const REMOVE_UNFINISHED =
  "devboxd could not remove all of that project, so ask again";

/** What devboxd answers, with 500, when it could not write the project down, so it changed nothing. */
export const PROJECT_UNWRITTEN =
  "devboxd could not write that project down, so it changed nothing";

/** A project to set up or change, and who asks. */
export interface ProjectAsk {
  readonly spec: ProjectSpec;
  readonly by: string;
}

/** A deploy of a project the machine holds: its newest version, or back to `release`. */
export interface DeployAsk {
  readonly project: string;
  readonly release: string | null;
  readonly by: string;
}

/** The two logs a project has: what its deploy said, and what its container says. */
export const PROJECT_LOGS = ["deploy", "app"] as const;

/** A read of the last `lines` lines of one of a project's logs, for `release` or its newest one. */
export interface ProjectLogRead {
  readonly project: string;
  readonly release: string | null;
  readonly log: (typeof PROJECT_LOGS)[number];
  readonly lines: number;
}

const read = <T>(
  schema: Schema.Codec<T, string | number>,
  sent: string | number | undefined,
  why: string
) =>
  Option.match(
    Schema.decodeUnknownOption(schema)(sent, { onExcessProperty: "error" }),
    {
      onNone: () => Result.fail(why),
      onSome: (value) => Result.succeed(value),
    }
  );

const releaseIn = (sent: string | undefined) =>
  sent === undefined
    ? Result.succeed<string | null>(null)
    : read(ReleaseId, sent, RELEASE_REFUSED);

/** What a request to set up or change a project asks for, or why it is refused. */
export const projectAskOf = (fields: Fields) =>
  Result.all({
    spec: read(
      Schema.fromJsonString(ProjectSpec),
      fields.spec,
      PROJECT_REFUSED
    ),
    by: read(AskedBy, fields.by, PROJECT_REFUSED),
  }) satisfies Result.Result<ProjectAsk, string>;

/** The project a request names, or why it is refused. */
export const projectNamed = (fields: Fields) =>
  Result.map(
    read(ProjectName, fields.project, PROJECT_NAME_REFUSED),
    (project) => ({ project })
  );

/** What a deploy or a rollback asks for, or why it is refused. */
export const deployAskOf = (fields: Fields) =>
  Result.all({
    project: read(ProjectName, fields.project, PROJECT_NAME_REFUSED),
    release: releaseIn(fields.release),
    by: read(AskedBy, fields.by, PROJECT_REFUSED),
  }) satisfies Result.Result<DeployAsk, string>;

const Lines = Schema.Int.check(
  Schema.isBetween({ minimum: 1, maximum: MAX_PROJECT_LINES })
);

/** What a read of a project's log asks for, or why it is refused. */
export const projectLogReadOf = (fields: Fields) =>
  Result.all({
    project: read(ProjectName, fields.project, PROJECT_NAME_REFUSED),
    release: releaseIn(fields.release),
    log: read(Schema.Literals(PROJECT_LOGS), fields.log, PROJECT_LOG_REFUSED),
    lines: read(Lines, Number(fields.lines), PROJECT_LOG_REFUSED),
  }) satisfies Result.Result<ProjectLogRead, string>;
