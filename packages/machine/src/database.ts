import { Result, Schema } from "effect";

import { AskedBy, nameOfA, ProjectName, read, SecretName } from "./project.ts";
import type { Fields } from "./signed.ts";
import { Backup } from "./vitals.ts";

export const DatabaseName = nameOfA("database");

/** The engines a machine makes a database with. It alone knows which image each is. */
export const Engine = Schema.Literals(["postgresql"]);

export type Engine = typeof Engine.Type;

/** The major versions a machine makes. One never becomes another, which takes a dump. */
export const EngineVersion = Schema.Literals(["18", "19"]);

export type EngineVersion = typeof EngineVersion.Type;

/** The name a project gets a database's address under, unless another is asked for. */
export const USUAL_ENV = "DATABASE_URL";

/**
 * A project a database is connected to, and the name in the project's env file that holds the
 * database's address. `connected` is false while connecting or disconnecting them has not ended, or
 * was cut off, and the project does not reach the database then. Asking again goes on with it.
 */
export const Connection = Schema.Struct({
  project: Schema.String,
  env: Schema.String,
  connected: Schema.Boolean,
});

export type Connection = typeof Connection.Type;

/** Which dump of a database is meant: its id in the machine's repository, or the newest one. */
export const DumpId = Schema.String.pipe(
  Schema.check(Schema.isPattern(/^(?:latest|[0-9a-f]{8,64})$/u))
);

/**
 * A moment a database can be brought back to: the id of the last dump made then in the machine's
 * repository, and when that was. Each project comes back as it was in its newest dump by then.
 */
export const DatabaseDump = Schema.Struct({
  id: Schema.String,
  at: Schema.String,
});

export type DatabaseDump = typeof DatabaseDump.Type;

/**
 * How the backups of a database stand, whether one runs now, and the dumps the repository held after
 * the last one, the newest first.
 */
export const DatabaseBackup = Schema.Struct({
  running: Schema.Boolean,
  last: Backup,
  dumps: Schema.Array(DatabaseDump),
});

export type DatabaseBackup = typeof DatabaseBackup.Type;

/** What a database was made from: the dump `dump` of `database`, but for the projects in `without`. */
export const DatabaseOrigin = Schema.Struct({
  database: Schema.String,
  dump: Schema.String,
  without: Schema.Array(Schema.String),
});

/**
 * A database, as the machine it runs on reports it. `image` is the digest it runs, null before it
 * first worked, and `running` whether that one's container runs. `volume` is the docker volume its
 * data is in, which stays when it is removed. `last` is what was last asked for, which is to make
 * it or to bring it to the newest image of its version: `outcome` is `settling`, `settled` or
 * `failed`, and `step` is the one it is at or failed at, `find`, `pull`, `stop`, `start`, `check`,
 * `restore` or `settle`, null once settled. An update that failed leaves the image from before running.
 * `projects` are the ones it is connected to, absent from a devboxd that connects none, and `backup`
 * is null while the machine has no backups set up, and absent from a devboxd that makes none. `from`
 * is null for one that began empty, and absent from a devboxd that does not say. Its `dump` is an id,
 * or `latest` until the machine found which one that is. The
 * engine, its version, `outcome` and `step` are any string on the wire, so a hub older than one of
 * them still keeps the rest of the report.
 */
export const Database = Schema.Struct({
  name: Schema.String,
  engine: Schema.String,
  version: Schema.String,
  image: Schema.NullOr(Schema.String),
  running: Schema.Boolean,
  volume: Schema.String,
  projects: Schema.optionalKey(Schema.Array(Connection)),
  backup: Schema.optionalKey(Schema.NullOr(DatabaseBackup)),
  from: Schema.optionalKey(Schema.NullOr(DatabaseOrigin)),
  last: Schema.Struct({
    askedAt: Schema.String,
    askedBy: Schema.String,
    endedAt: Schema.NullOr(Schema.String),
    outcome: Schema.String,
    step: Schema.NullOr(Schema.String),
    why: Schema.NullOr(Schema.String),
  }),
});

export type Database = typeof Database.Type;

/** What a machine answers a request about a database it took with, unless it was to remove it. */
export const SettlingDatabase = Schema.Struct({ database: Schema.String });

/** What a machine answers once a database is gone from it. */
export const RemovedDatabase = Schema.Struct({ removed: Schema.String });

/** Why a request about a database is refused, before anything is signed and again on the machine. */
export const DATABASE_REFUSED =
  "that is not something to ask of a database: act, database, and what the act needs";

/** Why a request that names no database, or one no machine could hold, is refused. */
export const DATABASE_NAME_REFUSED =
  "a database's name is lowercase letters, digits and '-', 32 at most";

/** What devboxd answers, with 409, to a database where docker does not answer. */
export const NO_DOCKER_FOR_DATABASES =
  "docker does not answer on this machine, so devboxd runs no databases here";

/** What devboxd answers, with 404, to a request for a database it does not hold. */
export const NO_DATABASE = "this machine has no database of that name";

/** What devboxd answers, with 409, to a new database with the name of one it holds. */
export const DATABASE_TAKEN =
  "this machine already has a database of that name";

/** What devboxd answers, with 409, while what was last asked of the same database is on its way. */
export const DATABASE_SETTLING =
  "devboxd still works on what was last asked of that database";

/**
 * What devboxd answers, with 409, to a new database where one of that name was removed and left a
 * volume it cannot open.
 */
export const VOLUME_OF_ANOTHER =
  "a database of that name was removed and left its volume here, and it was of another version, so choose another name or that version";

/** What devboxd answers, with 502, when it could not take a database off the machine whole. */
export const DATABASE_REMOVE_UNFINISHED =
  "devboxd could not remove all of that database, so ask again";

/** What devboxd answers, with 500, when it could not write the database down, so it changed nothing. */
export const DATABASE_UNWRITTEN =
  "devboxd could not write that database down, so it changed nothing";

/** What devboxd answers, with 409, to a connection while the database does not run. */
export const DATABASE_DOWN = "that database does not run now";

/** What devboxd answers, with 409, to a connection the database and the project already have. */
export const ALREADY_CONNECTED =
  "that project is already connected to that database";

/** What devboxd answers, with 409, to a connection under a name the project's env file already sets. */
export const ENV_TAKEN = "that project already has a value of that name";

/** What devboxd answers, with 409, to a connection under a name another database's address is under. */
export const ENV_CONNECTED =
  "another database gives that project its address under that name";

/** What devboxd answers, with 404, to a disconnection of a project that is not connected. */
export const NOT_CONNECTED = "that project is not connected to that database";

/** What devboxd answers, with 502, when it could not connect or disconnect a project whole. */
export const CONNECT_UNFINISHED =
  "devboxd did not finish that between the project and the database, so ask again";

/** What devboxd answers, with 409, to the removal of a database a project is connected to. */
export const DATABASE_CONNECTED =
  "a project is connected to that database, so disconnect it first";

/** What devboxd answers, with 409, to the removal of a project that is connected to a database. */
export const PROJECT_CONNECTED =
  "that project is connected to a database, so disconnect it first";

/** Why a request to back a database up or restore one is refused, before anything is signed and again on the machine. */
export const DATABASE_BACKUP_REFUSED =
  "that is not something to ask of a database's backups: act, database, and what the act needs";

/** What devboxd answers, with 409, to a dump or a restore on a machine with no backups set up. */
export const NO_DATABASE_BACKUP = "no backups are set up on this machine";

/** What devboxd answers, with 409, to what cannot be done to a database while it is dumped. */
export const DATABASE_DUMPING = "devboxd makes a dump of that database now";

/** What devboxd answers, with 409, to a restore under the name of a removed database that left its volume. */
export const VOLUME_LEFT =
  "a database of that name was removed and left its data here, so choose another name to restore into";

/** Has a project get a database's address under `env`, in place of a value of its own only where `replace` says so. */
export interface ConnectAsk {
  readonly act: "connect";
  readonly database: string;
  readonly project: string;
  readonly env: string;
  readonly replace: boolean;
  readonly by: string;
}

/** Takes a database away from a project, whose data stays in it. */
export interface DisconnectAsk {
  readonly act: "disconnect";
  readonly database: string;
  readonly project: string;
  readonly by: string;
}

/**
 * A database to make, one the machine holds to bring to the newest image of its version, or a project
 * to connect to one or disconnect from it.
 */
export type DatabaseAsk =
  | {
      readonly act: "make";
      readonly database: string;
      readonly engine: Engine;
      readonly version: EngineVersion;
      readonly by: string;
    }
  | { readonly act: "update"; readonly database: string; readonly by: string }
  | ConnectAsk
  | DisconnectAsk;

/** The database a request names, or why it is refused. */
export const databaseNamed = (fields: Fields) =>
  Result.map(
    read(DatabaseName, fields.database, DATABASE_NAME_REFUSED),
    (database) => ({ database })
  );

const updateOf = (fields: Fields) =>
  Result.all({
    act: Result.succeed("update" as const),
    database: read(DatabaseName, fields.database, DATABASE_NAME_REFUSED),
    by: read(AskedBy, fields.by, DATABASE_REFUSED),
  });

const makeOf = (fields: Fields) =>
  Result.all({
    act: Result.succeed("make" as const),
    database: read(DatabaseName, fields.database, DATABASE_NAME_REFUSED),
    engine: read(Engine, fields.engine, DATABASE_REFUSED),
    version: read(EngineVersion, fields.version, DATABASE_REFUSED),
    by: read(AskedBy, fields.by, DATABASE_REFUSED),
  });

const connectOf = (fields: Fields) =>
  Result.all({
    act: Result.succeed("connect" as const),
    database: read(DatabaseName, fields.database, DATABASE_NAME_REFUSED),
    project: read(ProjectName, fields.project, DATABASE_REFUSED),
    env: read(SecretName, fields.env ?? USUAL_ENV, DATABASE_REFUSED),
    replace: Result.map(
      read(
        Schema.Literals(["yes", "no"]),
        fields.replace ?? "no",
        DATABASE_REFUSED
      ),
      (replace) => replace === "yes"
    ),
    by: read(AskedBy, fields.by, DATABASE_REFUSED),
  });

const disconnectOf = (fields: Fields) =>
  Result.all({
    act: Result.succeed("disconnect" as const),
    database: read(DatabaseName, fields.database, DATABASE_NAME_REFUSED),
    project: read(ProjectName, fields.project, DATABASE_REFUSED),
    by: read(AskedBy, fields.by, DATABASE_REFUSED),
  });

const ACTS = new Map<
  string | undefined,
  (fields: Fields) => Result.Result<DatabaseAsk, string>
>([
  ["make", makeOf],
  ["update", updateOf],
  ["connect", connectOf],
  ["disconnect", disconnectOf],
]);

/** What a request about a database asks for, unless it is to remove it, or why it is refused. */
export const databaseAskOf = (fields: Fields) =>
  ACTS.get(fields.act)?.(fields) ?? Result.fail(DATABASE_REFUSED);

/** Has the machine back a database up now, and not only at night. */
export interface DumpAsk {
  readonly act: "dump";
  readonly database: string;
  readonly by: string;
}

/**
 * Makes `database`, a new one, from a dump of `from`, which stays as it is and may be gone from the
 * machine. Its version is the dump's or a newer one. The projects in `without` are left out, since a
 * dump that cannot be read fails the whole.
 */
export interface RestoreAsk {
  readonly act: "restore";
  readonly database: string;
  readonly from: string;
  readonly dump: string;
  readonly without: readonly string[];
  readonly engine: Engine;
  readonly version: EngineVersion;
  readonly by: string;
}

/** A backup of a database to make now, or one to restore into a new database. */
export type DatabaseBackupAsk = DumpAsk | RestoreAsk;

const dumpOf = (fields: Fields) =>
  Result.all({
    act: Result.succeed("dump" as const),
    database: read(DatabaseName, fields.database, DATABASE_NAME_REFUSED),
    by: read(AskedBy, fields.by, DATABASE_BACKUP_REFUSED),
  });

const readProjects = Schema.decodeUnknownResult(Schema.Array(ProjectName));

const projectsIn = (listed: string | undefined) =>
  Result.mapError(
    readProjects(listed?.split(",") ?? []),
    () => DATABASE_BACKUP_REFUSED
  );

const restoreOf = (fields: Fields) =>
  Result.all({
    act: Result.succeed("restore" as const),
    database: read(DatabaseName, fields.database, DATABASE_NAME_REFUSED),
    from: read(DatabaseName, fields.from, DATABASE_NAME_REFUSED),
    dump: read(DumpId, fields.dump ?? "latest", DATABASE_BACKUP_REFUSED),
    without: projectsIn(fields.without),
    engine: read(Engine, fields.engine, DATABASE_BACKUP_REFUSED),
    version: read(EngineVersion, fields.version, DATABASE_BACKUP_REFUSED),
    by: read(AskedBy, fields.by, DATABASE_BACKUP_REFUSED),
  });

const BACKUP_ACTS = new Map<
  string | undefined,
  (fields: Fields) => Result.Result<DatabaseBackupAsk, string>
>([
  ["dump", dumpOf],
  ["restore", restoreOf],
]);

/** What a request about the backups of a database asks for, or why it is refused. */
export const databaseBackupAskOf = (fields: Fields) =>
  BACKUP_ACTS.get(fields.act)?.(fields) ?? Result.fail(DATABASE_BACKUP_REFUSED);
