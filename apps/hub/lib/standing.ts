import {
  backupKind,
  databaseStanding,
  databaseWorkedAt,
  isBackupFailed,
} from "@/lib/databases";
import type { DatabaseStanding, FleetDatabase } from "@/lib/databases";
import { ago } from "@/lib/machines";
import { releaseNamed } from "@/lib/projects";
import type { Project, Standing } from "@/lib/projects";

/** The mark and the words of each way a project stands. */
export const PROJECT_STANDING = {
  deploying: { mark: "running", text: "Deploying" },
  down: { mark: "failed", text: "Not running" },
  failed: { mark: "failed", text: "Deploy failed" },
  live: { mark: "ok", text: "Live" },
  locked: { mark: "look", text: "Needs its key" },
  none: { mark: "ok", text: "Not deployed" },
  silent: { mark: "failed", text: "Not answering" },
} satisfies Record<Standing["kind"], { mark: string; text: string }>;

/** How a project stands, in words alone. */
export const standingText = (project: Project, standing: Standing) => {
  if (!project.online) {
    return "Offline";
  }

  const { text } = PROJECT_STANDING[standing.kind];

  const step =
    standing.kind === "deploying"
      ? (releaseNamed(project, standing.id)?.step ?? null)
      : null;

  return step === null ? text : `${text}, ${step}`;
};

/** The mark and the words of each way a database stands. */
export const DATABASE_STANDING = {
  down: { mark: "failed", text: "Not running" },
  failed: { mark: "failed", text: "Never worked" },
  held: { mark: "failed", text: "Update failed" },
  settling: { mark: "running", text: "On its way" },
  up: { mark: "ok", text: "Running" },
} satisfies Record<DatabaseStanding, { mark: string; text: string }>;

/** How a database stands, in words alone. */
export const databaseStandingText = (database: FleetDatabase) =>
  database.online
    ? DATABASE_STANDING[databaseStanding(database)].text
    : "Offline";

/** What a row says of a database's last backup, in words alone. */
export const lastBackupText = (database: FleetDatabase, now: number) => {
  if (backupKind(database) !== "ready") {
    return "Not set up";
  }

  if (database.backup?.running === true && database.online) {
    return "Backing up now";
  }

  const at = databaseWorkedAt(database);
  const worked = at === null ? null : ago(at, now);

  if (isBackupFailed(database)) {
    return worked === null
      ? "The last one failed"
      : `The last one failed, one worked ${worked}`;
  }

  return worked ?? "None yet";
};
