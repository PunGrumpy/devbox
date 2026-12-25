import { AskedBy, ProjectSpec, ReleaseId } from "@devbox/machine/project.ts";
import type {
  Project,
  ProjectDomain,
  ProjectSpec as Spec,
  Release,
} from "@devbox/machine/project.ts";
import { Schema } from "effect";

import { askedFor, givenUp, settled } from "./steps.ts";
import type { Step } from "./steps.ts";

const STEPS = ["build", "start", "check", "switch", "settle"] as const;

const ReleaseRecord = Schema.Struct({
  id: ReleaseId,
  spec: ProjectSpec,
  of: Schema.NullOr(Schema.String),
  askedAt: Schema.String,
  askedBy: AskedBy,
  endedAt: Schema.NullOr(Schema.String),
  outcome: Schema.Literals(["deploying", "deployed", "failed"]),
  step: Schema.NullOr(Schema.Literals(STEPS)),
  why: Schema.NullOr(Schema.String),
});

export type ReleaseRecord = typeof ReleaseRecord.Type;

/**
 * What devboxd writes down of one project, in one file: its releases, newest first, each with the
 * spec it was asked for with, and which of them is live, kept and next. A release's spec never
 * changes, so going back to one brings back its port and domains too. `leaving` is whether someone
 * asked to remove it, so a removal that was cut off goes on and never brings the project back.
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

const newOne = (id: string, spec: Spec, { at, by }: Asked) =>
  ({
    id,
    spec,
    of: null,
    askedAt: at,
    askedBy: by,
    endedAt: null,
    outcome: "deploying",
    step: null,
    why: null,
  }) satisfies ReleaseRecord;

/** A project's first release, on its way. */
export const firstOf = (spec: Spec, asked: Asked) =>
  ({
    name: spec.name,
    releases: [newOne("1", spec, asked)],
    deployment: { live: null, kept: null, next: "1" },
    leaving: false,
  }) satisfies ProjectRecord;

/** The release `id` of `record`, or undefined when it holds none. */
export const releaseOf = ({ releases }: ProjectRecord, id: string | null) =>
  releases.find((release) => release.id === id);

/** The release someone asked for last, which after a rollback is not the newest. */
export const lastAsked = ({ releases }: ProjectRecord) => {
  let [last] = releases;

  for (const release of releases) {
    last = release.askedAt > last.askedAt ? release : last;
  }

  return last;
};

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

/**
 * `record` with a new release of `spec` on its way, or null while another is. Without a `spec` it
 * takes the newest release's, which is what the project was last set to, live or not.
 */
export const askNew = (
  record: ProjectRecord,
  spec: Spec | null,
  asked: Asked
) => {
  const [newest] = record.releases;
  const id = String(Number(newest.id) + 1);
  const deployment = askedFor(record.deployment, id);

  return deployment === null
    ? null
    : trimmed({
        ...record,
        deployment,
        releases: [newOne(id, spec ?? newest.spec, asked), ...record.releases],
      });
};

/** `record` on its way back to the release it kept, or null while another is on its way. */
export const askKept = (record: ProjectRecord, asked: Asked) => {
  const { kept } = record.deployment;

  const deployment = kept === null ? null : askedFor(record.deployment, kept);

  return deployment === null || kept === null
    ? null
    : changing({ ...record, deployment }, kept, {
        askedAt: asked.at,
        askedBy: asked.by,
        endedAt: null,
        outcome: "deploying",
        step: null,
        why: null,
      });
};

/** `record` with its next release at `step`. */
export const atStep = (record: ProjectRecord, step: Step) =>
  step.do === "stop" || step.release === null
    ? record
    : changing(record, step.release, { step: step.do });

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
  readonly running: boolean;
  readonly secrets: readonly string[];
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

/** `record` as a report carries it. */
export const reported = (
  record: ProjectRecord,
  { certificates, running, secrets }: Shown
) => {
  const { domains, health, https, port, source } = specShown(record);
    spec: record.releases[0].spec,

  return {
    health,
    port,
    running,
    secrets,
    source,
    name: record.name,
    domains: domains.map(
      (name) =>
        ({
          name,
          certificate: certificateOf(https, certificates.has(name)),
        }) satisfies ProjectDomain
    ),
    deployment: record.deployment,
    releases: record.releases.slice(0, SHOWN_RELEASES).map(shownRelease),
  } satisfies Project;
};
