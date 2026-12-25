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

/** The last release of a project to end, which failed, and the one visitors stay on, null where none is live. */
export interface FailedRelease {
  readonly release: string;
  readonly live: string | null;
}

/** The last backup of a project's folders, which failed: when, and when the last that worked was, null for never. */
export interface FailedBackup {
  readonly at: string;
  readonly workedAt: string | null;
}

/** What the hub keeps about one project between samples: what it last said, or took note of. */
export interface KeptProject {
  readonly backup: FailedBackup | null;
  readonly down: DownProject | null;
  readonly failed: FailedRelease | null;
}

export interface KeptProjects {
  readonly [machine: string]: Readonly<Record<string, KeptProject>>;
}

/** One thing wrong with a project, as the page reads it. */
export type ProjectTrouble =
  | ({ readonly project: string; readonly trouble: "down" } & DownProject)
  | ({ readonly project: string; readonly trouble: "failed" } & FailedRelease)
  | ({ readonly project: string; readonly trouble: "backup" } & FailedBackup);

export type ProjectNotice = {
  readonly kind: "project";
  readonly machine: string;
  readonly project: string;
  readonly at: string;
} & (
  | { readonly to: "down"; readonly why: string | null }
  | { readonly to: "up" | "unsaved" | "saved" }
  | ({ readonly to: "failed" } & FailedRelease)
);

/** A machine runs a few dozen projects at most. An inventory that names more is read this far. */
export const PROJECTS_READ = 100;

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

const downOf = (
  { port, watch }: Project,
  before: KeptProject | undefined,
  at: string
) => {
  if (watch === null) {
    return before?.down ?? null;
  }

  return watch.up
    ? null
    : ({
        since: Number.isNaN(Date.parse(watch.since)) ? at : watch.since,
        why: wordsFor(watch.why, port),
      } satisfies DownProject);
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

const unsavedOf = ({ backup }: Project) =>
  backup?.last.last === "failed"
    ? ({
        at: backup.last.at,
        workedAt: backup.last.workedAt,
      } satisfies FailedBackup)
    : null;

const newsOf = (
  before: KeptProject | undefined,
  { backup, down, failed }: KeptProject,
  isSaved: boolean
) => {
  const wasDown = before !== undefined && before.down !== null;
  const wasUnsaved = before !== undefined && before.backup !== null;

  return [
    ...(down !== null && !wasDown
      ? [{ to: "down", why: down.why } as const]
      : []),
    ...(down === null && wasDown ? [{ to: "up" } as const] : []),
    ...(before !== undefined &&
    failed !== null &&
    failed.release !== before.failed?.release
      ? [{ to: "failed", ...failed } as const]
      : []),
    ...(backup !== null && !wasUnsaved ? [{ to: "unsaved" } as const] : []),
    ...(isSaved && wasUnsaved ? [{ to: "saved" } as const] : []),
  ];
};

/**
 * A project that its machine says is down is said once, the first time the hub hears of it too, and
 * once when it answers again. A release that fails is said once, when it is the last one to end, but
 * the first time the hub sees a project it only takes note of one that failed before. A backup that
 * fails is said once, however many nights it lasts, and once when one works again. A machine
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
        backup: unsavedOf(project),
      };

      const isSaved = project.backup?.last.last === "ok";

      now.set(name, kept);
      notices.push(
        ...newsOf(had, kept, isSaved).map(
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
        ([project, { backup, down, failed }]) => {
          const wrong: ProjectTrouble[] = [
            ...(down === null
              ? []
              : [{ project, trouble: "down", ...down } as const]),
            ...(failed === null
              ? []
              : [{ project, trouble: "failed", ...failed } as const]),
            ...(backup === null
              ? []
              : [{ project, trouble: "backup", ...backup } as const]),
          ];

          return wrong;
        }
      );

      return troubles.length === 0 ? [] : [[machine, troubles] as const];
    })
  );

const SENTENCES = {
  up: (of) => `${of} answers again`,
  unsaved: (of) => `The last backup of ${of} failed`,
  saved: (of) => `Backups of ${of} work again`,
} satisfies Record<string, (of: string) => string>;

export const projectSentence = (notice: ProjectNotice) => {
  const of = `${notice.project} on ${notice.machine}`;

  if ("release" in notice) {
    return notice.live === null
      ? `Release ${notice.release} of ${of} failed, and no release is live`
      : `Release ${notice.release} of ${of} failed, and visitors stay on release ${notice.live}`;
  }

  if ("why" in notice) {
    return notice.why === null
      ? `${of} stopped answering`
      : `${of} stopped answering: ${notice.why}`;
  }

  return SENTENCES[notice.to](of);
};
