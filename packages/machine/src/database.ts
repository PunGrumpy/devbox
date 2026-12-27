import { Result, Schema } from "effect";

import { AskedBy, nameOfA, read } from "./project.ts";
import type { Fields } from "./signed.ts";

export const DatabaseName = nameOfA("database");

/** The engines a machine makes a database with. It alone knows which image each is. */
export const Engine = Schema.Literals(["postgresql"]);

export type Engine = typeof Engine.Type;

/** The major versions a machine makes. One never becomes another, which takes a dump. */
export const EngineVersion = Schema.Literals(["18", "19"]);

export type EngineVersion = typeof EngineVersion.Type;

/**
 * A database, as the machine it runs on reports it. `image` is the digest it runs, null before it
 * first worked, and `running` whether that one's container runs. `volume` is the docker volume its
 * data is in, which stays when it is removed. `last` is what was last asked for, which is to make
 * it or to bring it to the newest image of its version: `outcome` is `settling`, `settled` or
 * `failed`, and `step` is the one it is at or failed at, `find`, `pull`, `stop`, `start`, `check` or
 * `settle`, null once settled. An update that failed leaves the image from before running. The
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

/** What a machine answers a database it took to make or update with. */
export const SettlingDatabase = Schema.Struct({ database: Schema.String });

/** What a machine answers once a database is gone from it. */
export const RemovedDatabase = Schema.Struct({ removed: Schema.String });

/** Why a request about a database is refused, before anything is signed and again on the machine. */
export const DATABASE_REFUSED =
  "that is not a database to make or update: act, database, engine and version";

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

/** A database to make, or one the machine holds to bring to the newest image of its version. */
export type DatabaseAsk =
  | {
      readonly act: "make";
      readonly database: string;
      readonly engine: Engine;
      readonly version: EngineVersion;
      readonly by: string;
    }
  | { readonly act: "update"; readonly database: string; readonly by: string };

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

/** What a request to make or update a database asks for, or why it is refused. */
export const databaseAskOf: (
  fields: Fields
) => Result.Result<DatabaseAsk, string> = (fields) => {
  if (fields.act === "make") {
    return makeOf(fields);
  }

  return fields.act === "update"
    ? updateOf(fields)
    : Result.fail(DATABASE_REFUSED);
};
