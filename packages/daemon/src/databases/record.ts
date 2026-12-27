import { Engine, EngineVersion } from "@devbox/machine/database.ts";
import type { Database, DatabaseAsk } from "@devbox/machine/database.ts";
import { AskedBy, nameOfA } from "@devbox/machine/project.ts";
import { Schema } from "effect";

import type { Asked } from "../deploy/record.ts";
import { databaseVolumeOf } from "./docker.ts";
import { askedAgain, found, givenUp, settled } from "./steps.ts";
import type { Standing, Step } from "./steps.ts";

const STEPS = ["find", "pull", "stop", "start", "check", "settle"] as const;

/**
 * What devboxd writes down of one database, in one file: its engine and version, which never change,
 * the image it runs and the one on its way, and how what was last asked went. `fresh` is whether its
 * volume never held a database that worked. `leaving` is whether someone asked to remove it, so a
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

/** A new database, on its way. `fresh` is whether the machine holds no volume of its name yet. */
export const madeOf = (
  { by, database, engine, version }: Extract<DatabaseAsk, { act: "make" }>,
  at: string,
  fresh: boolean
) =>
  ({
    engine,
    fresh,
    version,
    name: database,
    live: null,
    next: null,
    leaving: false,
    last: startedBy({ at, by }),
  }) satisfies DatabaseRecord;

/** How `record` stands, as `stepOf` reads it. */
export const standingOf = ({ fresh, last, live, next }: DatabaseRecord) =>
  ({
    fresh,
    live,
    next,
    asked: last.outcome === "settling",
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

/** `record` as a report carries it. */
export const reported = (
  { engine, last, live, name, version }: DatabaseRecord,
  running: boolean
) =>
  ({
    engine,
    last,
    name,
    running,
    version,
    image: live,
    volume: databaseVolumeOf(name),
  }) satisfies Database;
