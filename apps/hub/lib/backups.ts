import { databasesIn, databaseWorkedAt, engineText } from "@/lib/databases";
import type { FleetDatabase } from "@/lib/databases";
import { isStale } from "@/lib/look";
import { isTailscaleOnly, workedAt } from "@/lib/machines";
import type { Backup, Machine, Snapshot } from "@/lib/machines";
import { foldersOf } from "@/lib/projects";
import type { Project } from "@/lib/projects";
import type { Route } from "@/lib/route";
import { remember } from "@/lib/same";
import type { Subject } from "@/lib/subject";

/** The columns of the list of backups. */
export const BACKUP_HEADS = ["Name", "State", "Last one that worked"] as const;

const STATES = [
  "failed",
  "never",
  "none",
  "offline",
  "ok",
  "old",
  "running",
  "stale",
] as const;

/** How the backups of one thing stand, by the last run that ended. */
export type BackupState = (typeof STATES)[number];

/** What each state is called. */
export const BACKUP_TEXT = {
  failed: "The last one failed",
  never: "None yet",
  none: "Not set up",
  offline: "Offline",
  ok: "Backed up",
  old: "devboxd is too old",
  running: "Backing up now",
  stale: "None for too long",
} satisfies Record<BackupState, string>;

/** Something a machine keeps, and how its backups stand. */
export interface BackupRow {
  /** What of it is backed up. */
  readonly about: string;
  /** The database whose dumps these are, or null for anything else. */
  readonly database: FleetDatabase | null;
  readonly machine: Machine | null;
  readonly name: string;
  /** The project whose folders these are, or null for anything else. */
  readonly project: Project | null;
  readonly state: BackupState;
  /** What the row is about, for its mark. */
  readonly subject: Subject;
  readonly to: Route;
  /** When the last backup that worked ended, or null when none has. */
  readonly worked: string | null;
}

const RANK = {
  failed: 0,
  never: 2,
  none: 3,
  offline: 3,
  ok: 3,
  old: 3,
  running: 1,
  stale: 0,
} satisfies Record<BackupState, number>;

const stateOf = (last: Backup | null | undefined, stale: boolean) => {
  if (last === null || last === undefined) {
    return "none" as const;
  }

  return stale && last.last !== "failed" ? ("stale" as const) : last.last;
};

const foldersText = (project: Project) => {
  const count = foldersOf(project).length;

  return `${count} ${count === 1 ? "folder" : "folders"}, on ${project.machine}`;
};

const projectRow = remember(
  (project: Project, machine: Machine | null, stale: boolean) => {
    const { backup, name, online } = project;

    const state = () => {
      if (!online) {
        return "offline" as const;
      }

      return backup?.running === true
        ? ("running" as const)
        : stateOf(backup?.last, stale);
    };

    return {
      machine,
      name,
      project,
      about: foldersText(project),
      database: null,
      state: state(),
      subject: { project, kind: "project" },
      to: { name, kind: "project", machine: project.machine, tab: "data" },
      worked: backup === null ? null : workedAt(backup.last),
    } satisfies BackupRow;
  }
);

const machineRow = remember(
  (machine: Machine, trouble: "failed" | "stale" | undefined) =>
    ({
      machine,
      about: "Agent memory",
      database: null,
      name: machine.name,
      project: null,
      state:
        machine.state === "offline"
          ? "offline"
          : stateOf(machine.backup, trouble === "stale"),
      subject: { machine, kind: "machine" },
      to: { kind: "machine", name: machine.name, tab: "overview" },
      worked:
        machine.backup === null || machine.backup === undefined
          ? null
          : workedAt(machine.backup),
    }) satisfies BackupRow
);

const databaseRow = remember(
  (database: FleetDatabase, machine: Machine | null) => {
    const { backup, machine: on, name, online } = database;

    const state = () => {
      if (!online) {
        return "offline" as const;
      }

      if (backup === undefined) {
        return "old" as const;
      }

      return backup?.running === true
        ? ("running" as const)
        : stateOf(backup?.last, false);
    };

    return {
      database,
      machine,
      name,
      about: `${engineText(database)}, on ${on}`,
      project: null,
      state: state(),
      subject: { database, kind: "database" },
      to: { name, kind: "database", machine: on, tab: "backups" },
      worked: databaseWorkedAt(database),
    } satisfies BackupRow;
  }
);

const collator = new Intl.Collator("en", { numeric: true });

/**
 * What every machine keeps and how its backups stand: the folders of each project that keeps any,
 * each database, and what a machine's agents remember. What failed or stopped comes first, then by
 * name. A device that is only on the tailnet keeps nothing the hub knows of.
 */
export const backupRows = (
  projects: readonly Project[],
  {
    backupTroubles,
    machines,
    projectTroubles,
  }: Pick<Snapshot, "backupTroubles" | "machines" | "projectTroubles">
) => {
  const byName = new Map(machines.map((machine) => [machine.name, machine]));

  return [
    ...projects.flatMap<BackupRow>((project) =>
      project.data.length > 0 || project.spec.data.length > 0
        ? [
            projectRow(
              project,
              byName.get(project.machine) ?? null,
              isStale(project, projectTroubles)
            ),
          ]
        : []
    ),
    ...databasesIn(machines).map((database) =>
      databaseRow(database, byName.get(database.machine) ?? null)
    ),
    ...machines.flatMap<BackupRow>((machine) =>
      isTailscaleOnly(machine)
        ? []
        : [machineRow(machine, backupTroubles?.[machine.name])]
    ),
  ].toSorted(
    (a, b) => RANK[a.state] - RANK[b.state] || collator.compare(a.name, b.name)
  );
};

/** What is wrong with a project's backups, as the acts that mend it name it, or null when nothing is. */
export const troubleIn = ({ project, state }: BackupRow) => {
  if (project === null) {
    return null;
  }

  if (state === "failed") {
    return "backup" as const;
  }

  return state === "stale" || state === "never" ? ("stale" as const) : null;
};

/** What a row of the list says of a backup in words. */
export const backupWords = ({ about, name, state }: BackupRow) => [
  name,
  about,
  BACKUP_TEXT[state],
];

/** The rows whose name, machine or state holds `query`. */
export const backupsFound = (rows: readonly BackupRow[], query: string) => {
  const wanted = query.trim().toLowerCase();

  return rows.filter((row) =>
    backupWords(row).some((text) => text.toLowerCase().includes(wanted))
  );
};
