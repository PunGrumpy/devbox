import { databasesIn, databaseWorkedAt, engineText } from "@/lib/databases";
import type { FleetDatabase } from "@/lib/databases";
import { isStale } from "@/lib/look";
import { isTailscaleOnly, workedAt } from "@/lib/machines";
import type { Backup, Machine, Snapshot } from "@/lib/machines";
import {
  isNoneSetUp,
  memoryAbout,
  memoryActsOn,
  newestSize,
} from "@/lib/memory-backups";
import { foldersOf } from "@/lib/projects";
import type { Project } from "@/lib/projects";
import type { Route } from "@/lib/route";
import { remember } from "@/lib/same";
import type { Subject } from "@/lib/subject";

const STATES = [
  "failed",
  "never",
  "none",
  "off",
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
  off: "Turned off",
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
  /** How big the newest backup of a machine's agent memory is, where the machine says it. */
  readonly size?: string | null;
  readonly state: BackupState;
  /** What the row is about, for its mark. */
  readonly subject: Subject;
  readonly to: Route;
  /** When the last backup that worked ended, or null when none has. */
  readonly worked: string | null;
}

/** The groups of the list of backups, in order. */
export const BACKUP_GROUPS = [
  { holds: ["failed", "stale"], title: "Needs a look" },
  { holds: ["running"], title: "Backing up now" },
  { holds: ["never", "none", "off", "old"], title: "Not backed up" },
  { holds: ["ok"], title: "Backed up" },
  { holds: ["offline"], title: "Offline" },
] as const satisfies readonly {
  holds: readonly BackupState[];
  title: string;
}[];

const rankOf = (state: BackupState) =>
  BACKUP_GROUPS.findIndex(({ holds }) => holds.some((held) => held === state));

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

const memoryState = (
  { backup, backupSetup, state }: Machine,
  stale: boolean
) => {
  if (state === "offline") {
    return "offline" as const;
  }

  if (backupSetup?.running === true) {
    return "running" as const;
  }

  return backupSetup?.off === true ? ("off" as const) : stateOf(backup, stale);
};

const memoryWorkedAt = ({ backup, backupSetup }: Machine) => {
  const [newest = null] = backupSetup?.snapshots ?? [];
  const worked = backup ? workedAt(backup) : null;

  return worked ?? newest?.at ?? null;
};

const machineRow = remember(
  (machine: Machine, trouble: "failed" | "stale" | undefined) =>
    ({
      machine,
      about: memoryAbout(machine),
      database: null,
      name: machine.name,
      project: null,
      size: newestSize(machine),
      state: memoryState(machine, trouble === "stale"),
      subject: { machine, kind: "machine" },
      to: { kind: "machine", name: machine.name, tab: "overview" },
      worked: memoryWorkedAt(machine),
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
 * each database, and what a machine's agents remember, which is left out while no machine backs that
 * up. What failed or stopped comes first, then by name. A device that is only on the tailnet keeps
 * nothing the hub knows of.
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
  const remembering = isNoneSetUp(machines) ? [] : machines;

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
    ...remembering.flatMap<BackupRow>((machine) =>
      isTailscaleOnly(machine)
        ? []
        : [machineRow(machine, backupTroubles?.[machine.name])]
    ),
  ].toSorted(
    (a, b) =>
      rankOf(a.state) - rankOf(b.state) || collator.compare(a.name, b.name)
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

/** What mends the backups of what a machine's agents remember, by how its row stands, or null. */
export const memoryMendOf = (state: BackupState, machine: Machine) => {
  const acts = memoryActsOn(machine);

  if (state === "failed" || state === "stale" || state === "never") {
    return acts.find((act) => act === "back-up") ?? null;
  }

  return acts.find((act) => act === "set-up" || act === "turn-on") ?? null;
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
