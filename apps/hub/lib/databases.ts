import type { StepState } from "@/lib/deploy";
import { machineNamed, workedAt } from "@/lib/machines";
import type { Database, Machine, Snapshot } from "@/lib/machines";
import { isProject, whyText } from "@/lib/projects";
import type { Project, ProjectName } from "@/lib/projects";
import { remember } from "@/lib/same";
import { nameIn } from "@/lib/typed-name";

/** A database with the machine it is on, and whether that one is online. */
export type FleetDatabase = Database & {
  readonly machine: string;
  readonly online: boolean;
};

/** What names one database: its name is its own only on its machine. */
export type DatabaseName = Pick<FleetDatabase, "machine" | "name">;

/** A project a database is connected to, or was on the way to when that was cut off. */
export type Connection = NonNullable<Database["projects"]>[number];

export const isDatabase = (one: DatabaseName, other: DatabaseName) =>
  one.machine === other.machine && one.name === other.name;

const collator = new Intl.Collator("en", { numeric: true });

/** The databases of `machine`, or null where its devboxd reports none it could hold. */
export const databasesOn = (machine: Pick<Machine, "host"> | null) =>
  machine?.host?.databases ?? null;

const fleetDatabasesOn = remember((machine: Machine) =>
  (databasesOn(machine) ?? []).map(
    (database) =>
      ({
        ...database,
        machine: machine.name,
        online: machine.state === "online",
      }) satisfies FleetDatabase
  )
);

/** Every database the machines report, by name and then by machine. */
export const databasesIn = (machines: readonly Machine[]) =>
  machines
    .flatMap((machine) => fleetDatabasesOn(machine))
    .toSorted(
      (a, b) =>
        collator.compare(a.name, b.name) ||
        collator.compare(a.machine, b.machine)
    );

/** The database `named`, or null when no machine reports it. */
export const databaseNamed = (
  machines: readonly Machine[],
  { machine, name }: DatabaseName
) => {
  const on = machineNamed(machines, machine);

  return on === null
    ? null
    : (databasesIn([on]).find((each) => each.name === name) ?? null);
};

/** The databases a machine makes, and the versions of each, as `EngineVersion` in packages/machine names them. */
export const DATABASE_VERSIONS = ["18", "19"] as const;

export type DatabaseVersion = (typeof DATABASE_VERSIONS)[number];

export const USUAL_VERSION: DatabaseVersion = "18";

/** The one engine a machine makes, as `Engine` in packages/machine names it. */
export const ENGINE = "postgresql";

/** The name a project gets a database's address under, unless another is asked for. */
export const USUAL_ENV = "DATABASE_URL";

const ENGINES = new Map([[ENGINE, "PostgreSQL"]]);

/** What a database is, such as `PostgreSQL 18`. An engine this page does not know goes by its own name. */
export const engineText = ({
  engine,
  version,
}: Pick<Database, "engine" | "version">) =>
  `${ENGINES.get(engine) ?? engine} ${version}`;

const NAME = /^[a-z0-9](?:[a-z0-9-]{0,30}[a-z0-9])?$/u;
const ENV = /^[A-Za-z_][A-Za-z0-9_]{0,63}$/u;

/** What is wrong with a new database's name on a machine that has `there`, or null when nothing is. */
export const nameProblem = (
  name: string,
  there: readonly Pick<Database, "name">[]
) => {
  if (!NAME.test(name)) {
    return "1 to 32 lowercase letters, digits or hyphens, with a letter or a digit at each end.";
  }

  return there.some((each) => each.name === name)
    ? "That machine has a database of this name already."
    : null;
};

/** The name `typed` goes in as, where a machine takes it and it is not what was typed. */
export const sentName = (typed: string) => {
  const name = nameIn(typed);

  return name === typed.trim() || !NAME.test(name) ? undefined : name;
};

/** The name of the variable a project gets a database's address under, and whether it may replace one. */
export interface EnvDraft {
  readonly env: string;
  readonly replace: boolean;
}

/** What a project's env file holds under a name a database's address would go to. */
export type EnvStand =
  | { readonly kind: "free" }
  | { readonly kind: "held"; readonly by: string }
  | { readonly kind: "invalid" }
  | { readonly kind: "set" };

/** Whether an address can go where `stand` says, by what the person allowed. */
export const canWrite = (stand: EnvStand, { replace }: EnvDraft) =>
  stand.kind === "free" || (stand.kind === "set" && replace);

/**
 * Whether `env` is free in `project` for the address of the database called `name`. One that holds
 * the address of another database stays that one's, and one the project set itself can be replaced,
 * though its value is kept nowhere.
 */
export const envStand = (
  env: string,
  project: Pick<Project, "machine" | "name" | "secrets">,
  databases: readonly FleetDatabase[],
  name: string
) => {
  if (!ENV.test(env)) {
    return { kind: "invalid" } satisfies EnvStand;
  }

  const holder = databases.find(
    (each) =>
      each.machine === project.machine &&
      (each.projects ?? []).some(
        (connection) =>
          connection.project === project.name && connection.env === env
      )
  );

  if (holder !== undefined) {
    return (
      holder.name === name
        ? { kind: "free" }
        : { by: holder.name, kind: "held" }
    ) satisfies EnvStand;
  }

  return (
    project.secrets.includes(env) ? { kind: "set" } : { kind: "free" }
  ) satisfies EnvStand;
};

const envIn = (name: string) =>
  `${/^\d/u.test(name) ? "DB_" : ""}${name.toUpperCase().replaceAll("-", "_")}_URL`;

/**
 * The name to offer for the address of the database called `name` in `project`: the usual one, and
 * where the project has that already, one made from the database's own name.
 */
export const freeEnv = (
  project: Pick<Project, "machine" | "name" | "secrets">,
  databases: readonly FleetDatabase[],
  name: string
) => {
  const own = name === "" ? USUAL_ENV : envIn(name);
  const numbered = Array.from({ length: 9 }, (_, at) => `${own}_${at + 2}`);

  return (
    [USUAL_ENV, own, ...numbered].find(
      (env) => envStand(env, project, databases, name).kind === "free"
    ) ?? USUAL_ENV
  );
};

/** The databases on `project`'s machine that it is connected to, each with its connection. */
export const databasesOf = (
  databases: readonly FleetDatabase[],
  project: ProjectName
) =>
  databases.flatMap((database) => {
    const connection =
      database.machine === project.machine
        ? database.projects?.find((each) => each.project === project.name)
        : undefined;

    return connection === undefined ? [] : [{ connection, database }];
  });

/** The projects on `database`'s machine that it is not connected to, not even halfway. */
export const projectsLeft = (
  database: FleetDatabase,
  projects: readonly Project[]
) => {
  const connected = new Set(database.projects?.map(({ project }) => project));

  return projects
    .filter(
      ({ machine, name }) =>
        machine === database.machine && !connected.has(name)
    )
    .toSorted((a, b) => collator.compare(a.name, b.name));
};

/** How a database stands: what is on its way, what is wrong, or that it runs. */
export type DatabaseStanding = "down" | "failed" | "held" | "settling" | "up";

/**
 * How `database` stands. `failed` never worked, and `held` runs what it ran before an update that
 * failed. An outcome this page does not know says nothing, so what runs then decides.
 */
export const databaseStanding = ({
  image,
  last,
  running,
}: Pick<Database, "image" | "last" | "running">) => {
  if (last.outcome === "settling") {
    return "settling" satisfies DatabaseStanding;
  }

  if (last.outcome === "failed" && image === null) {
    return "failed" satisfies DatabaseStanding;
  }

  if (!running) {
    return "down" satisfies DatabaseStanding;
  }

  return last.outcome === "failed"
    ? ("held" satisfies DatabaseStanding)
    : ("up" satisfies DatabaseStanding);
};

/** What a page says of a new database its machine took and has not reported in time. */
export const unseenText = ({ machine, name }: DatabaseName) =>
  `${machine} took this and has not reported ${name} yet. It is under Databases once it does.`;

/** Whether `database` can take a project now, or a dump: it runs, and nothing is on its way. */
export const isFree = (database: FleetDatabase) => {
  const standing = databaseStanding(database);

  return (
    database.online &&
    (standing === "up" || standing === "held") &&
    database.backup?.running !== true
  );
};

/** Whether the machines report a database that changes by itself soon. */
export const isDatabaseMoving = ({ machines }: Pick<Snapshot, "machines">) =>
  machines.some(
    (machine) =>
      machine.state === "online" &&
      (databasesOn(machine) ?? []).some(
        ({ backup, last }) =>
          last.outcome === "settling" || backup?.running === true
      )
  );

/** The steps a machine takes, in order. `restore` is there only for one made from a dump. */
export const DATABASE_STEPS = [
  "find",
  "pull",
  "stop",
  "start",
  "check",
  "restore",
  "settle",
] as const;

export type DatabaseStep = (typeof DATABASE_STEPS)[number];

const isDatabaseStep = (step: string | null): step is DatabaseStep =>
  DATABASE_STEPS.some((known) => known === step);

/** What each step is called, and what it does, in the words of someone who waits for it. */
export const DATABASE_STEP_WORDS = {
  check: { does: "Wait until it takes connections", name: "Check" },
  find: { does: "Look up the newest image", name: "Find" },
  pull: { does: "Fetch it, if it is new", name: "Pull" },
  restore: { does: "Read the dump into it", name: "Restore" },
  settle: { does: "Write down that it works", name: "Settle" },
  start: { does: "Run it on its own volume", name: "Start" },
  stop: { does: "Stop the old one first", name: "Stop" },
} satisfies Record<DatabaseStep, { does: string; name: string }>;

/**
 * The steps `database` goes through and where it is. Only an update has something to stop, and
 * a restore shows once it is known to be one, which a machine says only by the step. A step this
 * page does not know leaves every one it does know waiting.
 */
export const databaseSteps = (
  { last }: Pick<Database, "last">,
  { isRestore, isUpdate }: { isRestore: boolean; isUpdate: boolean }
) => {
  const { outcome, step } = last;

  const left = new Set<DatabaseStep>([
    ...(isUpdate ? [] : (["stop"] as const)),
    ...(isRestore ? [] : (["restore"] as const)),
  ]);

  const shown = DATABASE_STEPS.filter(
    (each) => each === step || !left.has(each)
  );

  const at = isDatabaseStep(step) ? shown.indexOf(step) : -1;
  const isOver = outcome === "settled";
  const hasFailed = outcome === "failed";

  const stateAt: (index: number) => StepState = (index) => {
    if (isOver || index < at) {
      return "done";
    }

    if (index === at) {
      return hasFailed ? "failed" : "now";
    }

    return hasFailed ? "unreached" : "waiting";
  };

  return shown.map((each, index) => ({ state: stateAt(index), step: each }));
};

// WARNING: a machine words this, in packages/daemon/src/databases/dumps.ts; test/databases.test.ts reads it there.
const LEAVE_OUT =
  /^devboxd could not read the dumps of (?<named>[a-z0-9-]+(?:, [a-z0-9-]+)*), so leave them out/u;

/**
 * The projects a restore that failed can go on without, by its `why`, where a machine names them and
 * nowhere else. None when no dump could be read, since then there is nothing left to restore.
 */
export const unreadIn = ({ outcome, why }: Database["last"]) =>
  outcome === "failed" && why !== null
    ? (LEAVE_OUT.exec(why)?.groups?.named?.split(", ") ?? [])
    : [];

// WARNING: a machine words these too, in packages/daemon/src/databases/dumps.ts; test/databases.test.ts reads them there.
const NO_DUMP =
  /^(?:the repository has no dump of|[0-9a-f]{8,64} is no dump of) /u;

/** Whether a restore failed because the machine found no dump by the name or the id it was given. */
export const isDumpMissing = ({ outcome, why }: Database["last"]) =>
  outcome === "failed" && why !== null && NO_DUMP.test(why);

/**
 * Whether `database` was made from a dump. A devboxd that does not say so shows it only while it
 * reads the dump, or once that failed.
 */
export const isFromDump = ({ from, last }: Pick<Database, "from" | "last">) =>
  from === undefined ? last.step === "restore" : from !== null;

/** Whether `database` is a restore that failed at its dump, so that nothing came of it. */
export const isFailedRestore = (
  database: Pick<Database, "from" | "image" | "last">
) =>
  database.image === null &&
  database.last.outcome === "failed" &&
  database.last.step === "restore" &&
  isFromDump(database);

const FAILED_AT = {
  check: "It started, and did not take connections.",
  find: "The machine could not look up its newest image.",
  pull: "The machine could not fetch its image.",
  restore: "The dump could not be restored.",
  settle: "It works, and the machine could not write that down.",
  start: "It did not start.",
  stop: "The old one did not stop.",
} satisfies Record<DatabaseStep, string>;

/** What went wrong with what was last asked of a database, and why, as its machine says. */
export const databaseFailure = ({ step, why }: Database["last"]) => ({
  detail: why === null ? null : whyText(why),
  sentence: isDatabaseStep(step)
    ? FAILED_AT[step]
    : `It failed at ${step ?? "a step the machine did not name"}.`,
});

/** What is on its way or how it ended, as the title of its steps. */
export const databaseTitle = (
  database: Pick<Database, "image" | "last" | "name" | "running">,
  isRestore: boolean
) => {
  const { image, last, name } = database;
  const isFirst = image === null;

  if (last.outcome === "settling") {
    if (isRestore) {
      return `Restoring ${name}`;
    }

    return isFirst ? `Making ${name}` : `Updating ${name}`;
  }

  if (last.outcome === "failed") {
    if (isFirst) {
      return isRestore ? `${name} was not restored` : `${name} was not made`;
    }

    return `The update of ${name} failed`;
  }

  return `${name} is up`;
};

/** Whether a machine can back a database up: its devboxd is too old, root set nothing up, or it can. */
export const backupKind = ({ backup }: Pick<Database, "backup">) => {
  if (backup === undefined) {
    return "old" as const;
  }

  return backup === null ? ("none" as const) : ("ready" as const);
};

/** Whether this page can restore a dump of `database`: it makes only the one engine it knows. */
export const canRestore = ({ engine }: Pick<Database, "engine">) =>
  engine === ENGINE;

/** When the last backup of `database` that worked ended, or null. */
export const databaseWorkedAt = ({ backup }: Pick<Database, "backup">) =>
  backup === null || backup === undefined ? null : workedAt(backup.last);

/** Whether the last backup of `database` failed. */
export const isBackupFailed = ({ backup }: Pick<Database, "backup">) =>
  backup?.running !== true && backup?.last.last === "failed";

/** What the form that makes a database asks, in order. */
export const DATABASE_FORM_STEPS = [
  "Where it runs",
  "What it starts with",
  "Who uses it",
] as const;

/** The columns of the list of databases. */
export const DATABASE_HEADS = [
  "Database",
  "State",
  "Version",
  "Last backup",
  "Projects",
  "Machine",
] as const;

/** What a row of the list says of a database in words, but for its state and its backup. */
export const databaseWords = (database: FleetDatabase) => [
  database.name,
  database.machine,
  engineText(database),
  ...(database.projects ?? []).map(({ project }) => project),
];

/** The databases whose name, machine, version or a project holds `query`. */
export const databasesFound = (
  databases: readonly FleetDatabase[],
  query: string
) => {
  const wanted = query.trim().toLowerCase();

  return databases.filter((database) =>
    databaseWords(database).some((text) => text.toLowerCase().includes(wanted))
  );
};

/** The command that deletes a removed database's data for good. */
export const volumeCommand = ({ volume }: Pick<Database, "volume">) =>
  `sudo docker volume rm ${volume}`;

/** Whether a deploy of `project` started since `newest` was its newest release. */
export const hasDeployedSince = (
  projects: readonly Project[],
  named: ProjectName,
  newest: string | null
) =>
  (projects.find((each) => isProject(each, named))?.releases.at(0)?.id ??
    null) !== newest;
