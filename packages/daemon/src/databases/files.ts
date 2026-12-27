import { randomBytes } from "node:crypto";
import path from "node:path";

import { DATABASE_UNWRITTEN } from "@devbox/machine/database.ts";
import { writeWhole } from "@devbox/machine/write-whole.ts";
import { Effect, FileSystem, Option, Schema } from "effect";

import { DockerError } from "../deploy/docker.ts";
import { recordsIn } from "../deploy/files.ts";
import type { ProjectPlaces } from "../deploy/files.ts";
import { DatabaseRecordJson } from "./record.ts";
import type { DatabaseRecord } from "./record.ts";

/** Where devboxd keeps the databases it runs, and where their backups are set up. */
export type DatabasePlaces = Pick<ProjectPlaces, "etc" | "state">;

const databasesDir = ({ state }: DatabasePlaces) =>
  path.join(state, "databases");

const recordFile = (places: DatabasePlaces, database: string) =>
  path.join(databasesDir(places), `${database}.json`);

/**
 * The file a new database reads its owner's password from, once. The owner needs none from inside its
 * container, which is how devboxd reaches it, and a password sent over the network has to be this one.
 */
export const passwordFile = (places: DatabasePlaces, database: string) =>
  path.join(databasesDir(places), `${database}.password`);

/** Writes a new password for the owner of `database`, which nobody is told. */
export const writePassword = (places: DatabasePlaces, database: string) =>
  writeWhole(
    passwordFile(places, database),
    `${randomBytes(32).toString("base64url")}\n`,
    Option.some(0o600)
  ).pipe(
    Effect.mapError(
      () => new DockerError({ message: "devboxd could not write its password" })
    )
  );

/** Writes a database down, whole or not at all. */
export const writeDatabase = (places: DatabasePlaces, record: DatabaseRecord) =>
  writeWhole(
    recordFile(places, record.name),
    `${Schema.encodeSync(DatabaseRecordJson)(record)}\n`,
    Option.some(0o600)
  ).pipe(
    Effect.mapError(() => new DockerError({ message: DATABASE_UNWRITTEN }))
  );

/** Every database written down, and the names of the files that hold none devboxd can read. */
export const readDatabases = (places: DatabasePlaces) =>
  recordsIn(databasesDir(places), DatabaseRecordJson);

/** Forgets a database, its record last, so one that was cut off is still found and removed again. */
export const forgetDatabase = (places: DatabasePlaces, database: string) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    yield* fs.remove(passwordFile(places, database), { force: true });
    yield* fs.remove(recordFile(places, database), { force: true });
  }).pipe(
    Effect.mapError(
      () => new DockerError({ message: "devboxd could not remove its files" })
    )
  );
