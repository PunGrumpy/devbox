import type { Inventory } from "@devbox/machine/inventory.ts";
import { ProjectName, ReleaseId, WANTS_KEY } from "@devbox/machine/project.ts";
import type { Project, Release } from "@devbox/machine/project.ts";
import type { Machine, Snapshot } from "@devbox/machine/snapshot.ts";
import { workedAt } from "@devbox/machine/vitals.ts";
import { Schema } from "effect";

import { daysBetween, nextKeptBackups } from "./backups.ts";
import type { Kept as KeptStanding } from "./backups.ts";
import { own } from "./own.ts";

/** A machine with the disks and the projects its latest inventory holds, where the hub was sent one. */
export type HoldingMachine = Machine & {
  readonly host?: Pick<Inventory, "disks" | "projects">;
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

/**
 * A project that answers again, but not yet for `STEADY_MS`: when the hub first heard it, by the
 * hub's own clock, and since when it does by its machine's, which may be hours apart.
 */
interface Back {
  readonly heardAt: string;
  readonly since: string;
}

/** What was said of a project that went down, and that it answers again, null while it does not. */
export interface KeptDown extends DownProject {
  readonly back: Back | null;
}

/** The last release of a project to end, which failed, and the one visitors stay on, null where none is live. */
export interface FailedRelease {
  readonly release: string;
  readonly live: string | null;
}

/** What was last said of the backups of a project's folders, and when the last one ended and the last that worked, null for never. */
export interface KeptBackup extends KeptStanding {
  readonly at: string | null;
  readonly workedAt: string | null;
}

/** What the hub keeps about one project between samples: what it last said, or took note of. */
export interface KeptProject {
  readonly backup: KeptBackup | null;
  readonly down: KeptDown | null;
  readonly failed: FailedRelease | null;
}

export interface KeptProjects {
  readonly [machine: string]: Readonly<Record<string, KeptProject>>;
}

/** One thing wrong with a project, as the page reads it. */
export type ProjectTrouble =
  | ({ readonly project: string; readonly trouble: "down" } & DownProject)
  | ({ readonly project: string; readonly trouble: "failed" } & FailedRelease)
  | {
      readonly project: string;
      /** The last backup of its folders failed. */
      readonly trouble: "backup";
      readonly at: string | null;
      readonly workedAt: string | null;
    }
  | {
      readonly project: string;
      /** No backup of its folders has worked for too long. */
      readonly trouble: "stale";
      readonly workedAt: string | null;
    };

/** What there is to say of a project. */
export type ProjectNews =
  | { readonly to: "down"; readonly why: string | null }
  | { readonly to: "up" | "unsaved" | "saved" }
  | { readonly to: "stale"; readonly workedAt: string | null }
  | ({ readonly to: "failed" } & FailedRelease);

export type ProjectNotice = ProjectNews & {
  readonly kind: "project";
  readonly machine: string;
  readonly project: string;
  readonly at: string;
};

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
      back: null,
    } satisfies KeptDown;
  }

  const down = before?.down ?? null;

  if (down === null) {
    return null;
  }

  const back = down.back?.since === since ? down.back : { since, heardAt: at };

  return Date.parse(at) - Date.parse(back.heardAt) >= STEADY_MS
    ? null
    : ({ ...down, back } satisfies KeptDown);
};

const isLocked = (
  { deployKey }: Pick<Project, "deployKey">,
  { step, why }: Release
) =>
  deployKey !== null && step === "build" && why?.includes(WANTS_KEY) === true;

const failedOf = (project: Project) => {
  const { deployment, releases } = project;
  const ended = releases.find(({ endedAt }) => endedAt !== null);

  if (ended?.outcome !== "failed" || isLocked(project, ended)) {
    return null;
  }

  return isRelease(ended.id)
    ? ({
        release: ended.id,
        live: isRelease(deployment.live) ? deployment.live : null,
      } satisfies FailedRelease)
    : null;
};

const backupOf = (
  { backup, data }: Project,
  before: KeptProject | undefined,
  at: string
) => {
  if (backup === null || data.length === 0) {
    return null;
  }

  const { last } = backup;

  return {
    ...nextKeptBackups(before?.backup ?? { said: "ok", since: at }, last, at),
    at: last.last === "never" ? null : last.at,
    workedAt: workedAt(last),
  } satisfies KeptBackup;
};

const backupNews = (before: KeptBackup | null, now: KeptBackup | null) => {
  const was = before?.said ?? "ok";

  if (now === null || (was === "ok") === (now.said === "ok")) {
    return [];
  }

  if (now.said === "ok") {
    return [{ to: "saved" } as const];
  }

  return now.said === "failed"
    ? [{ to: "unsaved" } as const]
    : [{ to: "stale", workedAt: now.workedAt } as const];
};

const newsOf = (
  before: KeptProject | undefined,
  { backup, down, failed }: KeptProject
) => {
  const wasDown = before !== undefined && before.down !== null;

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
    ...backupNews(before?.backup ?? null, backup),
  ];
};

/**
 * A project that its machine says is down is said once, the first time the hub hears of it too, and
 * once when it has answered again for `STEADY_MS`. A release that fails is said once, when it is the
 * last one to end, but the first time the hub sees a project it only takes note of one that failed
 * before. A private repo that waits for its deploy key has not failed: every new one does. Its backups are in trouble when a machine's are, which is said once, and once when one
 * works again. A machine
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
        backup: backupOf(project, had, at),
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

const backupTroubles = (project: string, backup: KeptBackup | null) => {
  if (backup === null || backup.said === "ok") {
    return [];
  }

  const { at, said, workedAt: worked } = backup;

  return said === "failed"
    ? [{ at, project, trouble: "backup", workedAt: worked } as const]
    : [{ project, trouble: "stale", workedAt: worked } as const];
};

/** What is wrong with each machine's projects, for the machines where something is. */
export const projectTroublesOf = (projects: KeptProjects | undefined) =>
  Object.fromEntries(
    Object.entries(projects ?? {}).flatMap(([machine, each]) => {
      const troubles = Object.entries(each).flatMap(
        ([project, { backup, down, failed }]) => {
          const wrong: ProjectTrouble[] = [
            ...(down === null || down.back !== null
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
            ...backupTroubles(project, backup),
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

  if (notice.to === "stale") {
    return notice.workedAt === null
      ? `No backup of ${of} has worked yet`
      : `No backup of ${of} has worked for ${daysBetween(notice.workedAt, notice.at)} days`;
  }

  return SENTENCES[notice.to](of);
};
