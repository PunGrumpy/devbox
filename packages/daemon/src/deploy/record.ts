import { AskedBy, ProjectSpec, ReleaseId } from "@devbox/machine/project.ts";
import type {
  Project,
  ProjectDomain,
  ProjectSpec as Spec,
  ProjectStanding,
  Release,
} from "@devbox/machine/project.ts";
import { Schema } from "effect";

import { askedFor, givenUp, settled } from "./steps.ts";
import type { Deploying } from "./steps.ts";

const STEPS = ["build", "start", "check", "switch", "settle"] as const;

const ReleaseRecord = Schema.Struct({
  id: ReleaseId,
  spec: ProjectSpec,
  of: Schema.NullOr(Schema.String),
  askedAt: Schema.String,
  askedBy: AskedBy,
  back: Schema.NullOr(ReleaseId),
  endedAt: Schema.NullOr(Schema.String),
  outcome: Schema.Literals(["deploying", "deployed", "failed"]),
  step: Schema.NullOr(Schema.Literals(STEPS)),
  why: Schema.NullOr(Schema.String),
});

export type ReleaseRecord = typeof ReleaseRecord.Type;

/**
 * What devboxd writes down of one project, in one file: its releases, newest first, each with the
 * spec it was asked for with, and which of them is live, kept and next. A release's spec never
 * changes, so going back to one brings back its port and domains too, in a release of its own whose
 * `back` names it. `leaving` is whether someone
 * asked to remove it, so a removal that was cut off goes on and never brings the project back.
 * `passed` is the commit of its branch that a rollback went back past, null until it is known, and
 * for a project whose newest release is no rollback.
 */
export const ProjectRecord = Schema.Struct({
  name: Schema.String,
  releases: Schema.NonEmptyArray(ReleaseRecord),
  deployment: Schema.Struct({
    live: Schema.NullOr(ReleaseId),
    kept: Schema.NullOr(ReleaseId),
    next: Schema.NullOr(ReleaseId),
  }),
  leaving: Schema.Boolean,
  passed: Schema.NullOr(Schema.String),
});

export type ProjectRecord = typeof ProjectRecord.Type;

/** `ProjectRecord` as its file holds it. */
export const ProjectRecordJson = Schema.fromJsonString(ProjectRecord);

/** How many releases a project remembers, besides those that are live, kept or next. */
export const KEPT_RELEASES = 20;

/** How many releases a report carries. */
export const SHOWN_RELEASES = 10;

/** Who asks, and when, as an ISO time. */
export interface Asked {
  readonly by: string;
  readonly at: string;
}

type From = Pick<ReleaseRecord, "back" | "of" | "spec">;

const newOne = (id: string, from: From, { at, by }: Asked) =>
  ({
    ...from,
    id,
    askedAt: at,
    askedBy: by,
    endedAt: null,
    outcome: "deploying",
    step: null,
    why: null,
  }) satisfies ReleaseRecord;

/**
 * A project's first release, on its way. `held` are the releases of that name the machine still has
 * an image or a container of, as when a record is lost, and the first one is numbered past them, so
 * an image of theirs is never taken for its own.
 */
export const firstOf = (spec: Spec, held: readonly string[], asked: Asked) => {
  const id = String(Math.max(0, ...held.map(Number)) + 1);

  return {
    name: spec.name,
    releases: [newOne(id, { spec, back: null, of: null }, asked)],
    deployment: { live: null, kept: null, next: id },
    leaving: false,
    passed: null,
  } satisfies ProjectRecord;
};

/** The release `id` of `record`, or undefined when it holds none. */
export const releaseOf = ({ releases }: ProjectRecord, id: string | null) =>
  releases.find((release) => release.id === id);

const changing = (
  record: ProjectRecord,
  id: string,
  change: Partial<ReleaseRecord>
) => {
  const [first, ...rest] = record.releases;

  const changed = (release: ReleaseRecord) =>
    release.id === id ? { ...release, ...change } : release;

  return {
    ...record,
    releases: [changed(first), ...rest.map(changed)],
  } satisfies ProjectRecord;
};

const trimmed = (record: ProjectRecord) => {
  const [first, ...rest] = record.releases;
  const { kept, live, next } = record.deployment;

  return {
    ...record,
    releases: [
      first,
      ...rest.filter(
        ({ id }, i) => i < KEPT_RELEASES - 1 || [live, kept, next].includes(id)
      ),
    ],
  } satisfies ProjectRecord;
};

const askFrom = (record: ProjectRecord, from: From, asked: Asked) => {
  const id = String(Number(record.releases[0].id) + 1);
  const deployment = askedFor(record.deployment, id);

  return deployment === null
    ? null
    : trimmed({
        ...record,
        deployment,
        passed: null,
        releases: [newOne(id, from, asked), ...record.releases],
      });
};

/**
 * `record` with a new release of `spec` on its way, or null while another is. Without a `spec` it
 * takes the newest release's, which is what the project was last set to, live or not.
 */
export const askNew = (
  record: ProjectRecord,
  spec: Spec | null,
  asked: Asked
) =>
  askFrom(
    record,
    { back: null, of: null, spec: spec ?? record.releases[0].spec },
    asked
  );

type Repo = Extract<Spec["source"], { readonly kind: "repo" }>;

/** The repo whose branch a project follows, or null for one that follows none or is leaving. */
export const followedOf = ({ leaving, releases }: ProjectRecord) => {
  const { source } = releases[0].spec;

  return !leaving && source.kind === "repo" && source.follow ? source : null;
};

const isSameBranch = (one: Spec["source"], other: Spec["source"]) =>
  one.kind === "repo" &&
  other.kind === "repo" &&
  one.url === other.url &&
  one.branch === other.branch;

/**
 * `record` once the branch of `source` was read to be at `head`: with a new release of it on its
 * way where the branch moved, or null where there is nothing to do. A commit that failed is not
 * tried again. After a rollback the commit it went back past is not either, and where no release
 * says which that is, the one read first is noted as such.
 */
export const askPushed = (
  record: ProjectRecord,
  { head, source }: { readonly head: string; readonly source: Repo },
  asked: Asked
) => {
  const [{ back, of, spec }] = record.releases;
  const now = followedOf(record);

  if (now === null || !isSameBranch(now, source)) {
    return null;
  }

  const seen = back === null ? of : record.passed;

  if (back !== null && seen === null) {
    return { ...record, passed: head } satisfies ProjectRecord;
  }

  return seen === head
    ? null
    : askFrom(record, { spec, back: null, of: head }, asked);
};

const goingBack = (kept: Spec, newest: Spec) =>
  kept.source.kind === "repo"
    ? {
        ...kept,
        source: {
          ...kept.source,
          follow: newest.source.kind === "repo" && newest.source.follow,
        },
      }
    : kept;

/**
 * `record` on its way back to the release it kept, as a new release made from the same, or null when
 * it kept none or another is on its way. Whether the project follows its branch stays as a person
 * last set it.
 */
export const askKept = (record: ProjectRecord, asked: Asked) => {
  const kept = releaseOf(record, record.deployment.kept);

  if (kept === undefined) {
    return null;
  }

  const [{ spec: newest }] = record.releases;
  const spec = goingBack(kept.spec, newest);
  const last = record.releases.find(({ back }) => back === null);

  const passed =
    last !== undefined && isSameBranch(last.spec.source, spec.source)
      ? last.of
      : null;

  const back = askFrom(record, { spec, back: kept.id, of: kept.of }, asked);

  return back === null ? null : ({ ...back, passed } satisfies ProjectRecord);
};

/** `record` with its next release at `step`. */
export const atStep = (record: ProjectRecord, step: Deploying) =>
  record.deployment.next === null
    ? record
    : changing(record, record.deployment.next, { step: step.do });

/** `record` with what the release `id` is built from: an image's digest, or a commit. */
export const builtFrom = (record: ProjectRecord, id: string, of: string) =>
  changing(record, id, { of });

/** `record` once visitors reach its next release and it still passes. */
export const nowLive = (record: ProjectRecord, at: string) => {
  const { next } = record.deployment;

  return next === null
    ? record
    : changing({ ...record, deployment: settled(record.deployment) }, next, {
        endedAt: at,
        outcome: "deployed",
        step: null,
      });
};

/** `record` once its next release failed at the step it was at, and why. */
export const nowFailed = (record: ProjectRecord, at: string, why: string) => {
  const { next } = record.deployment;

  return next === null
    ? record
    : changing({ ...record, deployment: givenUp(record.deployment) }, next, {
        endedAt: at,
        outcome: "failed",
        why,
      });
};

/** The spec visitors see, or the newest one before the first release is live. */
export const specShown = (record: ProjectRecord) =>
  (releaseOf(record, record.deployment.live) ?? record.releases[0]).spec;

/** Every domain a project has now, or is about to have. */
export const domainsHeld = (record: ProjectRecord) => {
  const { live, next } = record.deployment;

  return [live, next].flatMap(
    (id) => releaseOf(record, id)?.spec.domains ?? []
  );
};

/** What the machine shows of a project, beside what its record holds. */
export interface Shown {
  readonly backup: Project["backup"];
  readonly data: Project["data"];
  readonly deployKey: Project["deployKey"];
  readonly running: Project["running"];
  readonly sealTo: Project["sealTo"];
  readonly secrets: Project["secrets"];
  readonly unreadLines?: Project["unreadLines"];
  readonly watch: Project["watch"];
  readonly certificates: ReadonlySet<string>;
}

const certificateOf = (https: boolean, held: boolean) => {
  if (!https) {
    return "off";
  }

  return held ? "valid" : "waiting";
};

const shownRelease = ({ spec: _spec, ...release }: ReleaseRecord) =>
  release satisfies Release;

/** How `record` stands, as a log's answer carries it. */
export const standing = (
  { deployment, name, releases }: ProjectRecord,
  running: boolean
) =>
  ({
    name,
    deployment,
    running,
    releases: releases.slice(0, SHOWN_RELEASES).map(shownRelease),
  }) satisfies ProjectStanding;

/** `record` as a report carries it. */
export const reported = (
  record: ProjectRecord,
  { certificates, running, ...shown }: Shown
) => {
  const { domains, health, https, port, source } = specShown(record);

  return {
    health,
    port,
    source,
    ...shown,
    ...standing(record, running),
    spec: record.releases[0].spec,
    domains: domains.map(
      (name) =>
        ({
          name,
          certificate: certificateOf(https, certificates.has(name)),
        }) satisfies ProjectDomain
    ),
  } satisfies Project;
};
