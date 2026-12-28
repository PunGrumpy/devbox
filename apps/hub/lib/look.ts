import { waitingName } from "@/lib/access";
import type { Waiting } from "@/lib/access";
import { keyOf, staleText } from "@/lib/attention";
import type { Item, Severity } from "@/lib/attention";
import {
  databaseFailure,
  databasesIn,
  databaseStanding,
  databaseWorkedAt,
  isBackupFailed,
  isDumpMissing,
  isFree,
  unreadIn,
} from "@/lib/databases";
import type { FleetDatabase } from "@/lib/databases";
import { allowedOps, withheldOf } from "@/lib/host";
import type { RootOp } from "@/lib/host";
import {
  ago,
  isTailscaleOnly,
  span,
  workedAt as workedAtOf,
} from "@/lib/machines";
import type { Machine, Snapshot } from "@/lib/machines";
import { troubleOf } from "@/lib/notice-places";
import type { NoticePlace } from "@/lib/notice-places";
import { actsOn, mendOf } from "@/lib/project-acts";
import type { Mend, ProjectAct, Trouble } from "@/lib/project-acts";
import { isProject, standingOf, visitorsGet, whyText } from "@/lib/projects";
import type { Project, ProjectName, Release } from "@/lib/projects";
import { hrefOf } from "@/lib/route";
import type { DatabaseTab, ProjectTab } from "@/lib/route";
import { remember } from "@/lib/same";

type Troubles = NonNullable<Snapshot["projectTroubles"]>;

interface ProjectLook {
  readonly at: string | null;
  readonly detail: string;
  readonly kind: "project";
  readonly project: ProjectName;
  readonly sentence: string;
  readonly severity: Severity;
  readonly trouble: Trouble;
}

/** What can be done about a project from the row that says what is wrong with it. */
interface Mending {
  readonly acts: readonly ProjectAct[];
  /** Whether its machine lets this hub change it. */
  readonly canChange: boolean;
  /** The project itself, or null where the page has not read it. */
  readonly known: Project | null;
  /** What mends this trouble best, or null when nothing does now. */
  readonly mend: Mend | null;
}

/** What can be wrong with a database: `held` still runs what it ran before an update that failed. */
export type DatabaseTrouble = "backup" | "down" | "failed" | "held";

/**
 * What mends a database from its row: an act, or its page, which says how to let the hub act, or
 * restores again without the projects whose dumps could not be read, or under the right name.
 */
export type DatabaseMend =
  | "allow"
  | "back-up"
  | "leave-out"
  | "rename"
  | "start"
  | "try-again";

interface DatabaseLook {
  readonly at: string | null;
  readonly database: FleetDatabase;
  readonly detail: string | null;
  readonly kind: "database";
  /** What mends this trouble, or null when nothing does now. */
  readonly mend: DatabaseMend | null;
  readonly sentence: string;
  readonly severity: Severity;
  readonly trouble: DatabaseTrouble;
}

interface NoticeLook {
  readonly at: string | null;
  readonly detail: string;
  readonly kind: "notice-place";
  readonly place: NoticePlace;
  readonly sentence: string;
  readonly severity: Severity;
}

interface RequestsLook {
  readonly at: string | null;
  readonly detail: string;
  readonly kind: "requests";
  readonly sentence: string;
  readonly severity: Severity;
}

/**
 * Something that needs a look: an item a machine raises, a project or a database that stands badly,
 * a place the hub's notices do not reach, or people who asked to join. All who asked are one, so
 * strangers cannot fill the page.
 */
export type Look =
  | DatabaseLook
  | NoticeLook
  | RequestsLook
  | {
      readonly at: string | null;
      readonly item: Item;
      readonly kind: "machine";
      readonly machine: Machine;
      readonly severity: Severity;
    }
  | (Mending & ProjectLook);

const sentences = (...said: readonly (string | null)[]) =>
  said.flatMap((each) => (each === null ? [] : [whyText(each)])).join(" ");

const downLook = (project: Project, isRunning: boolean) => {
  const since = project.watch?.up === false ? project.watch.since : null;

  return {
    project,
    at: since,
    detail: sentences(
      isRunning ? (project.watch?.why ?? null) : null,
      visitorsGet(project)
    ),
    kind: "project",
    sentence: isRunning ? "Not answering." : "Not running.",
    severity: "urgent",
    trouble: "down",
  } satisfies ProjectLook;
};

const failedLook = (
  project: Project,
  { askedAt, endedAt, id, step, why }: Release,
  gets: string | null
) =>
  ({
    project,
    at: endedAt ?? askedAt,
    detail: sentences(why, gets),
    kind: "project",
    sentence:
      step === null
        ? `Release ${id} failed.`
        : `Release ${id} failed at ${step}.`,
    severity: "urgent",
    trouble: "failed",
  }) satisfies ProjectLook;

const lockedLook = (project: Project, { askedAt, endedAt }: Release) =>
  ({
    project,
    at: endedAt ?? askedAt,
    detail: "Add its deploy key to the repo, read only.",
    kind: "project",
    sentence: `${project.machine} cannot read its repo yet.`,
    severity: "warning",
    trouble: "locked",
  }) satisfies ProjectLook;

const journalHint = (machine: string) =>
  `Run sudo journalctl -u devboxd on ${machine} to see why.`;

interface FailedBackup {
  readonly at: string | null;
  readonly workedAt: string | null;
}

const backupLook = (
  { machine, name }: ProjectName,
  { at, workedAt }: FailedBackup,
  now: number
) =>
  ({
    at,
    project: { machine, name },
    detail: `${
      workedAt === null
        ? "None has worked yet."
        : `The last one that worked was ${ago(workedAt, now)}.`
    } ${journalHint(machine)}`,
    kind: "project",
    sentence: "Its last backup failed.",
    severity: "warning",
    trouble: "backup",
  }) satisfies ProjectLook;

const staleLook = (
  { machine, name }: ProjectName,
  workedAt: string | null,
  now: number
) =>
  ({
    at: null,
    detail: journalHint(machine),
    kind: "project",
    project: { machine, name },
    sentence: staleText(
      workedAt === null ? null : span(now - Date.parse(workedAt))
    ),
    severity: "warning",
    trouble: "stale",
  }) satisfies ProjectLook;

const outlives = (worked: string | null, workedAt: string | null) =>
  worked === null ||
  (workedAt !== null && Date.parse(worked) <= Date.parse(workedAt));

/**
 * Whether the hub says that no backup of `project` has worked for too long, which only it can tell,
 * and none has worked since it said so.
 */
export const isStale = (
  project: Project,
  troubles: Snapshot["projectTroubles"]
) => {
  const last = project.backup?.last;

  return (
    last !== undefined &&
    last.last !== "failed" &&
    project.data.length > 0 &&
    (troubles?.[project.machine] ?? []).some(
      (each) =>
        each.trouble === "stale" &&
        each.project === project.name &&
        outlives(workedAtOf(last), each.workedAt)
    )
  );
};

const backupLooks = (
  project: Project,
  troubles: Snapshot["projectTroubles"],
  now: number
) => {
  const last = project.backup?.last;

  if (last?.last === "failed" && project.data.length > 0) {
    return [backupLook(project, last, now)];
  }

  return last !== undefined && isStale(project, troubles)
    ? [staleLook(project, workedAtOf(last), now)]
    : [];
};

const standingLooks = (project: Project) => {
  const standing = standingOf(project);

  switch (standing.kind) {
    case "down":
    case "silent": {
      const last = project.releases.at(0);

      return [
        downLook(project, standing.kind === "silent"),
        ...(last?.outcome === "failed"
          ? [failedLook(project, last, null)]
          : []),
      ];
    }

    case "failed": {
      return [failedLook(project, standing.release, visitorsGet(project))];
    }

    case "locked": {
      return [lockedLook(project, standing.release)];
    }

    case "deploying":
    case "live":
    case "none": {
      return [];
    }

    default: {
      return standing satisfies never;
    }
  }
};

const projectLooks = (
  project: Project,
  troubles: Snapshot["projectTroubles"],
  now: number
) =>
  project.online
    ? [...standingLooks(project), ...backupLooks(project, troubles, now)]
    : [];

/** Whether Needs a look lists anything about `project`. */
export const needsALook = remember(
  (project: Project, troubles: Snapshot["projectTroubles"]) =>
    projectLooks(project, troubles, 0).length > 0
);

interface Heard {
  /** Whether `projects` is all the hub has now, so that one it leaves out has gone. */
  readonly isWhole?: boolean;
  readonly items: readonly Item[];
  readonly machines: readonly Machine[];
  readonly now: number;
  /** Where the hub sends its notices, or nothing while it has not said. */
  readonly places?: readonly NoticePlace[];
  readonly projects: readonly Project[];
  /** Who asked to join, or nothing while the hub has not said, or for somebody who may not answer. */
  readonly requests?: readonly Waiting[];
  readonly troubles?: Snapshot["projectTroubles"];
}

const troubleLook = (
  machine: string,
  trouble: Troubles[string][number],
  now: number
) => {
  const project = { machine, name: trouble.project };

  switch (trouble.trouble) {
    case "backup": {
      return backupLook(project, trouble, now);
    }

    case "down": {
      return {
        project,
        at: trouble.since,
        detail: sentences(trouble.why, "Visitors may get an error"),
        kind: "project",
        sentence: "Not answering.",
        severity: "urgent",
        trouble: "down",
      } satisfies ProjectLook;
    }

    case "failed": {
      return {
        project,
        at: null,
        detail:
          trouble.live === null
            ? "Visitors get nothing. No release is live."
            : `Visitors still get release ${trouble.live}, as before.`,
        kind: "project",
        sentence: `Release ${trouble.release} failed.`,
        severity: "urgent",
        trouble: "failed",
      } satisfies ProjectLook;
    }

    case "stale": {
      return staleLook(project, trouble.workedAt, now);
    }

    default: {
      return trouble satisfies never;
    }
  }
};

const unreadLooks = (
  { now, projects, troubles }: Pick<Heard, "now" | "projects" | "troubles">,
  reporting: ReadonlyMap<string, Machine>
) =>
  Object.entries(troubles ?? {}).flatMap(([machine, each]) =>
    (reporting.get(machine)?.state ?? "offline") === "offline"
      ? []
      : each.flatMap((trouble) =>
          projects.some((project) =>
            isProject(project, { machine, name: trouble.project })
          )
            ? []
            : [troubleLook(machine, trouble, now)]
        )
  );

const UNREAD = {
  acts: [],
  canChange: false,
  known: null,
  mend: null,
} satisfies Mending;

const mended = (
  project: Project,
  machine: Machine | null,
  looks: readonly ProjectLook[]
) => {
  const acts = actsOn(project, machine);
  const isDown = looks.some(({ trouble }) => trouble === "down");

  return looks.map((look) => ({
    ...look,
    acts,
    canChange: allowedOps(machine).has("project"),
    known: project,
    mend:
      isDown && look.trouble === "failed"
        ? null
        : mendOf(look.trouble, acts, machine),
  }));
};

type DatabaseFinding = Omit<DatabaseLook, "database" | "kind" | "mend">;

const standingLook = (database: FleetDatabase) => {
  const { last } = database;
  const standing = databaseStanding(database);

  if (standing === "settling" || standing === "up") {
    return [];
  }

  const hasFailed = last.outcome === "failed";
  const { detail, sentence } = databaseFailure(last);
  const at = hasFailed ? (last.endedAt ?? last.askedAt) : null;

  const says = {
    down: {
      detail: hasFailed
        ? sentences("Its last update failed", sentence, detail)
        : "Its projects have no database until it runs.",
      sentence: "Not running.",
    },
    failed: { detail, sentence },
    held: {
      detail: sentences(sentence, detail, "It still runs as before"),
      sentence: "Its last update failed.",
    },
  };

  return [
    {
      at,
      severity: "urgent",
      trouble: standing,
      ...says[standing],
    },
  ] satisfies DatabaseFinding[];
};

const dumpLook = (database: FleetDatabase, now: number) => {
  const last = database.backup?.last;

  if (!isBackupFailed(database) || last?.last !== "failed") {
    return [];
  }

  const { at, detail, sentence, severity } = backupLook(
    database,
    { at: last.at, workedAt: databaseWorkedAt(database) },
    now
  );

  return [
    { at, detail, sentence, severity, trouble: "backup" },
  ] satisfies DatabaseFinding[];
};

const DATABASE_MENDS = {
  backup: { mend: "back-up", op: "backup-database" },
  down: { mend: "start", op: "database" },
  failed: { mend: "try-again", op: "database" },
  held: { mend: "try-again", op: "database" },
} as const satisfies Record<
  DatabaseTrouble,
  { mend: DatabaseMend; op: RootOp }
>;

/**
 * What mends `trouble` with `database` on `machine`, or null when nothing can now: a backup waits
 * until the database runs with nothing on its way, and an update until its backup ends. The same
 * restore again would fail the same way, so that one leads to where a project can be left out, or
 * the name corrected.
 */
export const databaseMendOf = (
  trouble: DatabaseTrouble,
  database: FleetDatabase,
  machine: Machine | null
) => {
  if (machine === null || !database.online) {
    return null;
  }

  const { mend, op } = DATABASE_MENDS[trouble];

  const withheld = withheldOf(machine, [op], { act: "dump" });

  if (withheld !== null) {
    return withheld.why === "role" ? null : ("allow" as const);
  }

  if (trouble === "failed" && unreadIn(database.last).length > 0) {
    return "leave-out" as const;
  }

  if (trouble === "failed" && isDumpMissing(database.last)) {
    return "rename" as const;
  }

  const isReady =
    trouble === "backup" ? isFree(database) : database.backup?.running !== true;

  return isReady ? mend : null;
};

const databaseLooks = remember(
  (database: FleetDatabase, machine: Machine, now: number) =>
    database.online
      ? [...standingLook(database), ...dumpLook(database, now)].map(
          (look) =>
            ({
              ...look,
              database,
              kind: "database",
              mend: databaseMendOf(look.trouble, database, machine),
            }) satisfies DatabaseLook
        )
      : []
);

const placeLooks = (place: NoticePlace) => {
  const trouble = troubleOf(place);

  return trouble === null
    ? []
    : [
        {
          place,
          at: place.last?.at ?? null,
          detail: trouble,
          kind: "notice-place",
          sentence: "The hub’s notices do not arrive here.",
          severity: "warning",
        } satisfies NoticeLook,
      ];
};

const requestLooks = (requests: readonly Waiting[]) => {
  const [first] = requests;

  return first === undefined
    ? []
    : [
        {
          at: first.askedAt,
          detail: "Let them in with a role, or say no.",
          kind: "requests",
          sentence:
            requests.length === 1
              ? `${waitingName(first)} asks to join.`
              : `${requests.length} people ask to join.`,
          severity: "warning",
        } satisfies RequestsLook,
      ];
};

const timeOf = ({ at }: Look) => (at === null ? 0 : Date.parse(at));

const looksOfProject = remember(
  (
    project: Project,
    machine: Machine | null,
    troubles: Snapshot["projectTroubles"],
    now: number
  ) => mended(project, machine, projectLooks(project, troubles, now))
);

const lookOfItem = remember(
  (item: Item, machine: Machine) =>
    ({
      at: item.at,
      kind: "machine",
      severity: item.severity,
      item,
      machine,
    }) satisfies Look
);

/**
 * Everything that needs a look, newest first: what each machine raises, every place the last notice
 * did not reach, who asked to join, and every project that is down, waits for its deploy key, or whose last deploy or
 * backup failed. The hub finds project `troubles` itself, and those stand for each project the page
 * has not read, or could not, and for none once it has read them all. Backups that stopped working are always its word. It sends none for databases, so those are read from what
 * their machine reports: one that failed, does not run, or whose last backup failed. A device that is
 * only on the tailnet raises nothing here, as on Home, and what an offline machine runs is left to
 * that machine, since what the hub knows of it is old. With no machine at all there is no page to
 * look at any of it on, so nothing does.
 */
export const looksOf = ({
  isWhole = false,
  items,
  machines,
  now,
  places = [],
  projects,
  requests = [],
  troubles,
}: Heard) => {
  if (machines.length === 0) {
    return [];
  }

  const reporting = new Map(
    machines.flatMap((machine) =>
      isTailscaleOnly(machine) ? [] : [[machine.name, machine] as const]
    )
  );

  return [
    ...projects.flatMap<Look>((project) =>
      looksOfProject(
        project,
        reporting.get(project.machine) ?? null,
        troubles,
        now
      )
    ),
    ...(isWhole
      ? []
      : unreadLooks({ now, projects, troubles }, reporting).map<Look>(
          (look) => ({ ...look, ...UNREAD })
        )),
    ...databasesIn(machines).flatMap<Look>((database) => {
      const machine = reporting.get(database.machine);

      return machine === undefined ? [] : databaseLooks(database, machine, now);
    }),
    ...places.flatMap<Look>(placeLooks),
    ...requestLooks(requests),
    ...items.flatMap<Look>((item) => {
      const machine = reporting.get(item.machine);

      return machine === undefined ? [] : [lookOfItem(item, machine)];
    }),
  ].toSorted((a, b) => timeOf(b) - timeOf(a));
};

const TAB_OF = {
  backup: "data",
  down: "overview",
  failed: "overview",
  locked: "overview",
  stale: "data",
} as const satisfies Record<Trouble, ProjectTab>;

/** The tab of a database's page that says the most about `trouble`. */
export const databaseTabFor = (trouble: DatabaseTrouble) =>
  (trouble === "backup" ? "backups" : "overview") satisfies DatabaseTab;

/** The tab of a project's page that says the most about `trouble`. */
export const tabFor = (trouble: Trouble) => TAB_OF[trouble];

/** The three parts of the page, in the order it shows them. */
export const LOOK_BANDS = [
  { severity: "urgent", title: "Needs you now" },
  { severity: "warning", title: "When you have a moment" },
  { severity: "info", title: "For your information" },
] as const satisfies readonly { severity: Severity; title: string }[];

/** How many of `looks` need the person now. */
export const urgentCount = (looks: readonly Look[]) =>
  looks.filter(({ severity }) => severity === "urgent").length;

/** What tells one thing that needs a look from the others, for as long as it does. */
export const idOf = (look: Look) => {
  if (look.kind === "machine") {
    return keyOf(look.item);
  }

  if (look.kind === "notice-place") {
    return `${look.kind} ${look.place.id}`;
  }

  if (look.kind === "requests") {
    return look.kind;
  }

  const { machine, name } =
    look.kind === "database" ? look.database : look.project;

  return `${look.trouble} ${hrefOf({ machine, name, kind: look.kind, tab: "overview" })}`;
};
