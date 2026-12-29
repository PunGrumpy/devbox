import { Option, Redacted, Result, Schema, Struct } from "effect";

import type { Fields } from "./signed.ts";
import { Backup } from "./vitals.ts";

// WARNING: these patterns keep options, quotes and shell words out of the docker, git and Caddyfile devboxd writes as root; loosen none without a test in daemon-projects.test.ts.
const NAME = /^[a-z0-9](?:[a-z0-9-]{0,30}[a-z0-9])?$/u;

const DOMAIN =
  /^(?=.{3,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/u;

const REPO =
  /^https:\/\/[A-Za-z0-9.-]{1,253}(?::\d{1,5})?(?:\/[A-Za-z0-9_~][A-Za-z0-9._~-]{0,99}){1,8}$/u;

const SSH_REPO =
  /^git@[A-Za-z0-9][A-Za-z0-9.-]{0,252}:[A-Za-z0-9_~][A-Za-z0-9._~-]{0,99}(?:\/[A-Za-z0-9_~][A-Za-z0-9._~-]{0,99}){0,7}$/u;

const BRANCH =
  /^(?!@$|.*(?:\.\.|\/\/|\.lock$|[./]$))[A-Za-z0-9_#@+][A-Za-z0-9._/#@+-]{0,99}$/u;

const GIT_TAKES = /^(?!HEAD$|(?:.*\/)?\.|.*\.lock\/)/u;

const IMAGE = /^[a-z0-9][A-Za-z0-9._:/@-]{0,299}$/u;
const HEALTH = /^\/[A-Za-z0-9._~/-]{0,199}$/u;
const RELEASE = /^[1-9]\d{0,8}$/u;
const DATA = /^(?=.{2,100}$)(?:\/(?!\.{1,2}(?:\/|$))[A-Za-z0-9._-]+)+$/u;
const SECRET = /^[A-Za-z_][A-Za-z0-9_]{0,63}$/u;

// WARNING: these are the shortest value `seal` gives and how each begins, so the hub signs no value sent in the clear.
const SEALED = /^B[A-Za-z0-9_-]{123,3499}$/u;
const ASKED_BY = /^[A-Za-z0-9][A-Za-z0-9 ._-]{0,63}$/u;

const text = (pattern: RegExp, message: string) =>
  Schema.String.pipe(
    Schema.check(Schema.isPattern(pattern, { message, description: message }))
  );

/** The most domains one project answers on. */
export const MAX_DOMAINS = 5;

/** The most folders one project keeps. */
export const MAX_DATA = 5;

/** The most bytes a secret's value has, so the request that carries it sealed fits. */
export const MAX_SECRET_BYTES = 2500;

/** The most lines of a project's log one read asks for. */
export const MAX_PROJECT_LINES = 200;

/** The name of a `kind` of thing a machine runs, such as a project, which docker's names are made from. */
export const nameOfA = (kind: string) =>
  text(
    NAME,
    `a ${kind}'s name is 1 to 32 lowercase letters, digits and '-', with a letter or digit at each end`
  );

export const ProjectName = nameOfA("project");

/** Whether `url` names a repo by ssh, which a machine reads with the project's deploy key. */
export const isSshRepo = (url: string) => SSH_REPO.test(url);

/**
 * Where a project's releases come from: a public image from a registry, or a repo with a Dockerfile
 * at its root, which the machine builds. A public repo is named by https. A private one is named by
 * ssh, and read with a deploy key the machine makes for the project. With `follow`, the machine
 * deploys each new commit of the branch by itself.
 */
export const ProjectSource = Schema.Union([
  Schema.Struct({
    kind: Schema.Literal("image"),
    image: text(IMAGE, "expected an image such as ghcr.io/example/web:1.4"),
  }),
  Schema.Struct({
    kind: Schema.Literal("repo"),
    url: Schema.Union([
      text(
        REPO,
        "expected an https address with no login in it, such as https://github.com/example/web"
      ),
      text(
        SSH_REPO,
        "expected an ssh address such as git@github.com:example/web.git"
      ),
    ]),
    branch: text(BRANCH, "expected a branch such as main"),
    follow: Schema.Boolean,
  }),
]);

export type ProjectSource = typeof ProjectSource.Type;

/**
 * What a person says of a project: where its releases come from, the port its container listens on,
 * the path that answers once it is up, and the domains visitors reach it at. With `https`, the
 * machine gets and renews a certificate for each domain, so each must point at the machine. `data`
 * are the folders in the container that outlive a release, each a volume of the project's own.
 */
export const ProjectSpec = Schema.Struct({
  name: ProjectName,
  source: ProjectSource,
  port: Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 65_535 })),
  health: text(HEALTH, "expected a path such as /healthz"),
  domains: Schema.NonEmptyArray(
    text(DOMAIN, "expected a domain such as app.example.com")
  ).check(Schema.isMaxLength(MAX_DOMAINS), Schema.isUnique()),
  https: Schema.Boolean,
  data: Schema.Array(text(DATA, "expected a folder such as /app/data")).check(
    Schema.isMaxLength(MAX_DATA),
    Schema.isUnique()
  ),
});

export type ProjectSpec = typeof ProjectSpec.Type;

const AskedSpec = ProjectSpec.check(
  Schema.makeFilter(
    ({ source }) =>
      source.kind !== "repo" ||
      GIT_TAKES.test(source.branch) ||
      "expected a branch git takes"
  )
);

/** A release's id: the first is 1, and each one after counts on from it. */
export const ReleaseId = text(RELEASE, "a release is a number, such as 3");

/** The name of a secret, which the project's container finds it in its environment by. */
export const SecretName = text(SECRET, "expected a name such as DATABASE_URL");

const Sealed = text(SEALED, "expected what `seal` gives");

/** Who asked for a release: a GitHub login, `agent` and the name of its token, or `PUSH`. */
export const AskedBy = text(ASKED_BY, "expected who asks");

/** Who asked, for a release the machine deployed by itself because its branch moved. */
export const PUSH = "a push";

const SeenSource = Schema.Struct({
  kind: Schema.String,
  image: Schema.optionalKey(Schema.String),
  url: Schema.optionalKey(Schema.String),
  branch: Schema.optionalKey(Schema.String),
  follow: Schema.optionalKey(Schema.Boolean),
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

/** What a release that failed says when its machine cannot read the project's private repo yet. */
export const WANTS_KEY = "Add the project's deploy key to the repo";

/** What a project was last set to, as a machine reports it. */
export const SeenSpec = Schema.Struct({
  name: Schema.String,
  source: SeenSource,
  port: Schema.Int,
  health: Schema.String,
  domains: Schema.Array(Schema.String),
  https: Schema.Boolean,
  data: Schema.Array(Schema.String),
});

/** How many days of its checks a machine keeps of a project. */
export const WATCHED_DAYS = 30;

/** How one day of a project's checks went. `day` is a UTC date such as 2026-12-25. */
export const WatchedDay = Schema.Struct({
  day: Schema.String,
  checks: Schema.Int,
  failed: Schema.Int,
});

export type WatchedDay = typeof WatchedDay.Type;

/**
 * Whether a project's live release answers its health path, which its machine asks about once a
 * minute from beside the container, so it says nothing of the domain or its certificate. `up` turns
 * false after two checks in a row failed, `since` is when it last turned, and `why` is what the last
 * failed check met, null while it is up. `days` are the oldest first, `WATCHED_DAYS` at most, and a
 * day with no check is left out.
 */
export const ProjectWatch = Schema.Struct({
  up: Schema.Boolean,
  since: Schema.String,
  why: Schema.NullOr(Schema.String),
  days: Schema.Array(WatchedDay),
});

export type ProjectWatch = typeof ProjectWatch.Type;

/** How the backups of a project's data stand, and whether one runs now. */
export const ProjectBackup = Schema.Struct({
  running: Schema.Boolean,
  last: Backup,
});

export type ProjectBackup = typeof ProjectBackup.Type;

/** A folder of a project's that outlives its releases, and the docker volume it is in. */
export const ProjectData = Schema.Struct({
  path: Schema.String,
  volume: Schema.String,
});

export type ProjectData = typeof ProjectData.Type;

/**
 * The lines of a project's env file its machine cannot read, which every deploy fails on until they
 * are right. `first` are the first few by number, each with what is wrong with it in words that
 * follow "line 3", and `more` is how many come after those. Neither says anything a line holds.
 */
export const UnreadLines = Schema.Struct({
  first: Schema.Array(Schema.Struct({ line: Schema.Int, why: Schema.String })),
  more: Schema.Int,
});

export type UnreadLines = typeof UnreadLines.Type;

/**
 * A project, as the machine it runs on reports it. Its source, port, health and domains are the live
 * release's, or the newest one's before the first is live. `spec` is the newest release's, live or
 * not, which is what the next deploy uses and what a change starts from. `deployment` names the release visitors
 * get, the one before it, which stays on the machine for a rollback, and the one on its way.
 * `running` is whether the live release's container runs. `secrets` are the names in the project's
 * env file on the machine, never a value, and `sealTo` is the key `seal` in seal.ts seals a new value
 * to. `unreadLines` is there only while that file has a line the machine cannot read, and `secrets`
 * may then leave names out. A daemon from before it sends no name and no word of it. `deployKey` is the public half of the ssh key the machine reads a private repo with, one line
 * for the git host, and null for a public one. `data` are the volumes the
 * machine holds of its folders, those no release uses any more among them. `watch` is null until the live release was first checked, and `backup`
 * while the machine has no backups set up. `releases` are the newest first. The source's `kind` is
 * any string on the wire, for the reason `Release` gives.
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
  unreadLines: Schema.optionalKey(UnreadLines),
  sealTo: Schema.String,
  deployKey: Schema.NullOr(Schema.String),
  data: Schema.Array(ProjectData),
  watch: Schema.NullOr(ProjectWatch),
  backup: Schema.NullOr(ProjectBackup),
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

/** What a machine answers once it wrote or removed a secret, which the next deploy uses. */
export const SecretWritten = Schema.Struct({
  project: Schema.String,
  name: Schema.String,
});

/** What a machine answers a backup it started with. */
export const BackingUp = Schema.Struct({ backingUp: Schema.String });

/**
 * How a project and its releases stand, which is all a log's answer has room for: a machine puts no
 * limit on how many secrets, folders and days of checks the rest of a `Project` names.
 */
export const ProjectStanding = Project.mapFields(
  Struct.pick(["name", "deployment", "running", "releases"])
);

export type ProjectStanding = typeof ProjectStanding.Type;

/**
 * The last lines of a project's log, with how the project stands now, so whoever follows a deploy
 * needs no other read. `cut` is whether any line was left out or shortened to fit.
 */
export const ProjectLog = Schema.Struct({
  project: ProjectStanding,
  release: Schema.String,
  log: Schema.String,
  lines: Schema.Array(Schema.String),
  cut: Schema.Boolean,
});

/** Why a project is refused, before anything is signed and again on the machine. */
export const PROJECT_REFUSED =
  "that is not a project: name, source, port, health, domains, https and data";

/** Why a request that names no project, or one no machine could hold, is refused. */
export const PROJECT_NAME_REFUSED =
  "a project's name is lowercase letters, digits and '-', 32 at most";

export const RELEASE_REFUSED = "a release is a number, such as 3";

export const PROJECT_LOG_REFUSED = `a project's log read asks for 1 to ${MAX_PROJECT_LINES} lines of "deploy" or "app"`;

export const SECRET_REFUSED =
  "a secret's name is letters, digits and '_', 64 at most, and its value comes sealed";

/** What devboxd answers, with 409, to a secret that was not sealed to its key, for that project and name. */
export const SECRET_UNOPENED =
  "devboxd could not open that secret, so it changed nothing";

/** What devboxd answers, with 400, to a value with nothing in it, which would wipe the one it holds. */
export const SECRET_EMPTY =
  "a secret's value is not empty, so devboxd changed nothing";

/** What devboxd answers, with 400, to a value an env file cannot hold on one line. */
export const SECRET_MANY_LINES =
  "a secret's value is one line, so devboxd changed nothing";

/** What devboxd answers, with 500, when it could not write a project's env file. */
export const SECRET_UNWRITTEN =
  "devboxd could not write that project's env file, so it changed nothing";

/** What devboxd answers, with 409, to a backup on a machine with none set up. */
export const NO_BACKUP = "no backups of projects are set up on this machine";

/** What devboxd answers, with 409, to a backup while another runs. */
export const BACKUP_RUNNING = "a backup of that project already runs";

/** What devboxd answers, with 409, to a backup of a project that keeps no folder. */
export const NO_DATA = "that project keeps no data to back up";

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

/** A secret of a project to write, or to remove where nothing is sealed. */
export interface SecretAsk {
  readonly project: string;
  readonly name: string;
  readonly sealed: Redacted.Redacted | null;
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

/** What a request's field holds by `schema`, or `why` where it holds anything else. */
export const read = <T>(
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

/**
 * What a request to set up or change a project asks for, or why it is refused. It takes no branch
 * that git refuses, such as `HEAD` or `a/.b`. `ProjectSpec` takes those two, since a machine may have
 * one written down from before and still has to read that project.
 */
export const projectAskOf = (fields: Fields) =>
  Result.all({
    spec: read(Schema.fromJsonString(AskedSpec), fields.spec, PROJECT_REFUSED),
    by: read(AskedBy, fields.by, PROJECT_REFUSED),
  }) satisfies Result.Result<ProjectAsk, string>;

/** The project a request names, or why it is refused. */
export const projectNamed = (fields: Fields) =>
  Result.map(
    read(ProjectName, fields.project, PROJECT_NAME_REFUSED),
    (project) => ({ project })
  );

const sealedIn = (sent: string | undefined) =>
  sent === undefined
    ? Result.succeed(null)
    : Result.map(read(Sealed, sent, SECRET_REFUSED), (sealed) =>
        Redacted.make(sealed)
      );

/** What a request to write or remove a secret asks for, or why it is refused. */
export const secretAskOf = (fields: Fields) =>
  Result.all({
    project: read(ProjectName, fields.project, PROJECT_NAME_REFUSED),
    name: read(SecretName, fields.name, SECRET_REFUSED),
    sealed: sealedIn(fields.sealed),
  }) satisfies Result.Result<SecretAsk, string>;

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
