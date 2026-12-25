import type { Inventory } from "@devbox/machine/inventory.ts";
import { ProjectName, ReleaseId } from "@devbox/machine/project.ts";
import type { Project } from "@devbox/machine/project.ts";
import type { Machine, Snapshot } from "@devbox/machine/snapshot.ts";
import { Schema } from "effect";

import { own } from "./own.ts";

/** A machine with the projects its latest inventory holds, where the hub was sent one. */
export type HoldingMachine = Machine & {
  readonly host?: Pick<Inventory, "projects">;
};

/** A snapshot whose machines come with their projects. */
export type HoldingSnapshot = Omit<Snapshot, "machines"> & {
  readonly machines: readonly HoldingMachine[];
};

/** A project that stopped answering: since when, and why in the hub's words, null for a reason it does not know. */
export interface DownProject {
  readonly since: string;
  readonly why: string | null;
}

/** What was said of a project that went down, and whether it answers again but not yet for `STEADY_MS`. */
export interface KeptDown extends DownProject {
  readonly isBack: boolean;
}

/** The last release of a project to end, which failed, and the one visitors stay on, null where none is live. */
export interface FailedRelease {
  readonly release: string;
  readonly live: string | null;
}

/** What the hub keeps about one project between samples: what it last said, or took note of. */
export interface KeptProject {
  readonly down: KeptDown | null;
  readonly failed: FailedRelease | null;
}

export interface KeptProjects {
  readonly [machine: string]: Readonly<Record<string, KeptProject>>;
}

/** One thing wrong with a project, as the page reads it. */
export type ProjectTrouble =
  | ({ readonly project: string; readonly trouble: "down" } & DownProject)
  | ({ readonly project: string; readonly trouble: "failed" } & FailedRelease);

export type ProjectNotice = {
  readonly kind: "project";
  readonly machine: string;
  readonly project: string;
  readonly at: string;
} & (
  | { readonly to: "down"; readonly why: string | null }
  | { readonly to: "up" }
  | ({ readonly to: "failed" } & FailedRelease)
);

/** A machine runs a few dozen projects at most. An inventory that names more is read this far. */
export const PROJECTS_READ = 100;

/** How long a project that was down has answered before that is said, so one that comes and goes is said once. */
export const STEADY_MS = 5 * 60_000;

const isName = Schema.is(ProjectName);

const isRelease = Schema.is(ReleaseId);

const SILENT = /^nothing answered on port \d{1,5}$/u;
const ANSWERED = /^\/\S* answered (?<status>\d{3})$/u;
const EXITED = /^the container exited with code (?<code>-?\d{1,10})$/u;

const REASONS: ReadonlyMap<string, string> = new Map([
  ["the container went away", "its container is gone"],
  ["docker does not answer", "Docker does not answer there"],
]);

const wordsFor = (why: string | null, port: number) => {
  if (why === null) {
    return null;
  }

  if (SILENT.test(why)) {
    return `nothing answers on port ${port}`;
  }

  const status = ANSWERED.exec(why)?.groups?.status;

  if (status !== undefined) {
    return `its health path answers ${status}`;
  }

  const code = EXITED.exec(why)?.groups?.code;

  return code === undefined
    ? (REASONS.get(why) ?? null)
    : `its container exited with code ${code}`;
};

const timeOf = (text: string) => {
  const ms = Date.parse(text);

  return Number.isNaN(ms) ? null : new Date(ms).toISOString();
};

const downOf = (
  { port, watch }: Project,
  before: KeptProject | undefined,
  at: string
) => {
  if (watch === null) {
    return before?.down ?? null;
  }

  const since = timeOf(watch.since) ?? at;

  if (!watch.up) {
    return {
      since,
      why: wordsFor(watch.why, port),
      isBack: false,
    } satisfies KeptDown;
  }

  const down = before?.down ?? null;

  return down === null || Date.parse(at) - Date.parse(since) >= STEADY_MS
    ? null
    : ({ ...down, isBack: true } satisfies KeptDown);
};

const failedOf = ({ deployment: { live }, releases }: Project) => {
  const ended = releases.find(({ endedAt }) => endedAt !== null);

  return ended?.outcome === "failed" && isRelease(ended.id)
    ? ({
        release: ended.id,
        live: isRelease(live) ? live : null,
      } satisfies FailedRelease)
    : null;
};

const newsOf = (
  before: KeptProject | undefined,
  { down, failed }: KeptProject
) => [
  ...(down !== null && (before?.down ?? null) === null
    ? [{ to: "down", why: down.why } as const]
    : []),
  ...(down === null && (before?.down ?? null) !== null
    ? [{ to: "up" } as const]
    : []),
  ...(before !== undefined &&
  failed !== null &&
  failed.release !== before.failed?.release
    ? [{ to: "failed", ...failed } as const]
    : []),
];

/**
 * A project that its machine says is down is said once, the first time the hub hears of it too, and
 * once when it has answered again for `STEADY_MS`. A release that fails is said once, when it is the last one to end, but
 * the first time the hub sees a project it only takes note of one that failed before. A machine
 * that is offline keeps what was said of its projects. One that is online forgets each project it
 * no longer names, and so does one that sends no inventory. A project whose name is not one a
 * machine could hold is not read.
 */
export const nextProjects = (
  previous: KeptProjects | undefined,
  snapshot: HoldingSnapshot
) => {
  const at = snapshot.generatedAt;
  const projects = new Map(Object.entries(previous ?? {}));
  const notices: ProjectNotice[] = [];

  for (const { host, name: machine, state } of snapshot.machines) {
    if (state === "offline") {
      continue;
    }

    const before = own(previous, machine);
    const now = new Map<string, KeptProject>();

    for (const project of (host?.projects ?? []).slice(0, PROJECTS_READ)) {
      const { name } = project;

      if (!isName(name) || now.has(name)) {
        continue;
      }

      const had = own(before, name);

      const kept: KeptProject = {
        down: downOf(project, had, at),
        failed: failedOf(project),
      };

      now.set(name, kept);
      notices.push(
        ...newsOf(had, kept).map(
          (news) =>
            ({ kind: "project", machine, project: name, at, ...news }) as const
        )
      );
    }

    if (now.size === 0) {
      projects.delete(machine);
    } else {
      projects.set(machine, Object.fromEntries(now));
    }
  }

  return {
    projects: Object.fromEntries(projects) satisfies KeptProjects,
    notices,
  };
};

/** What is wrong with each machine's projects, for the machines where something is. */
export const projectTroublesOf = (projects: KeptProjects | undefined) =>
  Object.fromEntries(
    Object.entries(projects ?? {}).flatMap(([machine, each]) => {
      const troubles = Object.entries(each).flatMap(
        ([project, { down, failed }]) => {
          const wrong: ProjectTrouble[] = [
            ...(down === null || down.isBack
              ? []
              : [
                  {
                    project,
                    trouble: "down",
                    since: down.since,
                    why: down.why,
                  } as const,
                ]),
            ...(failed === null
              ? []
              : [{ project, trouble: "failed", ...failed } as const]),
          ];

          return wrong;
        }
      );

      return troubles.length === 0 ? [] : [[machine, troubles] as const];
    })
  );

export const projectSentence = (notice: ProjectNotice) => {
  const { machine, project } = notice;

  if (notice.to === "up") {
    return `${project} on ${machine} answers again`;
  }

  if (notice.to === "down") {
    return notice.why === null
      ? `${project} on ${machine} stopped answering`
      : `${project} on ${machine} stopped answering: ${notice.why}`;
  }

  return notice.live === null
    ? `Release ${notice.release} of ${project} on ${machine} failed, and no release is live`
    : `Release ${notice.release} of ${project} on ${machine} failed, and visitors stay on release ${notice.live}`;
};
