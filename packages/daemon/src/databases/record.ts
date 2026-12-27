import {
  Connection,
  DumpId,
  Engine,
  EngineVersion,
} from "@devbox/machine/database.ts";
import type {
  Database,
  DatabaseAsk,
  DatabaseBackup,
} from "@devbox/machine/database.ts";
import { AskedBy, nameOfA, ProjectName } from "@devbox/machine/project.ts";
import { Effect, Schema } from "effect";

import type { Asked } from "../deploy/record.ts";
import { databaseVolumeOf } from "./docker.ts";
import { askedAgain, found, givenUp, settled } from "./steps.ts";
import type { Standing, Step } from "./steps.ts";

const STEPS = [
  "find",
  "pull",
  "stop",
  "start",
  "check",
  "restore",
  "settle",
] as const;

/** The dump a database begins from: which one, of which database, and the projects it leaves out. */
export const Origin = Schema.Struct({
  database: nameOfA("database"),
  dump: DumpId,
  without: Schema.Array(ProjectName),
});

export type Origin = typeof Origin.Type;

/**
 * What devboxd writes down of one database, in one file: its engine and version, which never change,
 * the image it runs and the one on its way, and how what was last asked went. `fresh` is whether its
 * volume never held a database that worked. `projects` are the ones connected to it, none in a file
 * from a devboxd that connected none. `from` is the dump it was made from, null for one that began
 * empty. `leaving` is whether someone asked to remove it, so a
 * removal that was cut off goes on and never brings the database back.
 */
export const DatabaseRecord = Schema.Struct({
  name: nameOfA("database"),
  engine: Engine,
  version: EngineVersion,
  live: Schema.NullOr(Schema.String),
  next: Schema.NullOr(Schema.String),
  fresh: Schema.Boolean,
  leaving: Schema.Boolean,
  projects: Schema.Array(Connection).pipe(
    Schema.withDecodingDefaultKey(Effect.succeed([]))
  ),
  from: Schema.NullOr(Origin).pipe(
    Schema.withDecodingDefaultKey(Effect.succeed(null))
  ),
  last: Schema.Struct({
    askedAt: Schema.String,
    askedBy: AskedBy,
    endedAt: Schema.NullOr(Schema.String),
    outcome: Schema.Literals(["settling", "settled", "failed"]),
    step: Schema.NullOr(Schema.Literals(STEPS)),
    why: Schema.NullOr(Schema.String),
  }),
});

export type DatabaseRecord = typeof DatabaseRecord.Type;

/** `DatabaseRecord` as its file holds it. */
export const DatabaseRecordJson = Schema.fromJsonString(DatabaseRecord);

const startedBy = ({ at, by }: Asked) =>
  ({
    askedAt: at,
    askedBy: by,
    endedAt: null,
    outcome: "settling",
    step: null,
    why: null,
  }) satisfies DatabaseRecord["last"];

/**
 * A new database, on its way. `fresh` is whether the machine holds no volume of its name yet, which
 * one made `from` a dump needs.
 */
export const madeOf = (
  {
    by,
    database,
    engine,
    version,
  }: Omit<Extract<DatabaseAsk, { act: "make" }>, "act">,
  at: string,
  { fresh, from }: Pick<DatabaseRecord, "fresh" | "from">
) =>
  ({
    engine,
    fresh,
    from,
    version,
    name: database,
    live: null,
    next: null,
    leaving: false,
    projects: [],
    last: startedBy({ at, by }),
  }) satisfies DatabaseRecord;

/** How `record` stands, as `stepOf` reads it. */
export const standingOf = ({ fresh, from, last, live, next }: DatabaseRecord) =>
  ({
    fresh,
    live,
    next,
    asked: last.outcome === "settling",
    filled: from !== null,
  }) satisfies Standing;

const at = (record: DatabaseRecord, { fresh, live, next }: Standing) =>
  ({ ...record, fresh, live, next }) satisfies DatabaseRecord;

/** `record` on its way to the newest image of its version, or null while it is already. */
export const askedNewest = (record: DatabaseRecord, asked: Asked) => {
  const again = askedAgain(standingOf(record));

  return again === null
    ? null
    : ({
        ...at(record, again),
        last: startedBy(asked),
      } satisfies DatabaseRecord);
};

/** `record` with what was last asked at `step`. */
export const atStep = (record: DatabaseRecord, step: Step) =>
  ({
    ...record,
    last: { ...record.last, step: step.do },
  }) satisfies DatabaseRecord;

/** `record` once the newest image was found to be `image`. */
export const foundAt = (record: DatabaseRecord, image: string) =>
  at(record, found(standingOf(record), image));

const ended = (
  record: DatabaseRecord,
  standing: Standing,
  how: Pick<DatabaseRecord["last"], "endedAt" | "outcome" | "step" | "why">
) =>
  ({
    ...at(record, standing),
    last: { ...record.last, ...how },
  }) satisfies DatabaseRecord;

/** `record` once the image on its way answers. */
export const nowSettled = (record: DatabaseRecord, endedAt: string) =>
  ended(record, settled(standingOf(record)), {
    endedAt,
    outcome: "settled",
    step: null,
    why: null,
  });

/** `record` once what was last asked failed at the step it was at, and why. */
export const nowFailed = (
  record: DatabaseRecord,
  endedAt: string,
  why: string
) =>
  ended(record, givenUp(standingOf(record)), {
    endedAt,
    why,
    outcome: "failed",
    step: record.last.step,
  });

/** The connection of `record` to `project`, or undefined where it has none. */
export const connectionOf = ({ projects }: DatabaseRecord, project: string) =>
  projects.find((each) => each.project === project);

/** The projects of `record` that reach it. */
export const reachedBy = ({ projects }: DatabaseRecord) =>
  projects.flatMap(({ connected, project }) => (connected ? [project] : []));

/** `record` without a connection to `project`. */
export const without = (record: DatabaseRecord, project: string) =>
  ({
    ...record,
    projects: record.projects.filter((each) => each.project !== project),
  }) satisfies DatabaseRecord;

/** `record` with `connection` in place of any it had to that project. */
export const withConnection = (
  record: DatabaseRecord,
  connection: Connection
) =>
  ({
    ...record,
    projects: [...without(record, connection.project).projects, connection],
  }) satisfies DatabaseRecord;

/** `record` as a report carries it. */
export const reported = (
  { engine, from, last, live, name, projects, version }: DatabaseRecord,
  running: boolean,
  backup: DatabaseBackup | null
) =>
  ({
    backup,
    engine,
    from,
    last,
    name,
    projects,
    running,
    version,
    image: live,
    volume: databaseVolumeOf(name),
  }) satisfies Database;
