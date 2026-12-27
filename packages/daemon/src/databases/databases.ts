import { BackupFailed } from "@devbox/machine/backup-run.ts";
import {
  DATABASE_CONNECTED,
  DATABASE_DOWN,
  DATABASE_DUMPING,
  DATABASE_REMOVE_UNFINISHED,
  DATABASE_SETTLING,
  DATABASE_TAKEN,
  DATABASE_UNWRITTEN,
  ENV_CONNECTED,
  NO_DATABASE,
  NO_DATABASE_BACKUP,
  NO_DOCKER_FOR_DATABASES,
  PROJECT_CONNECTED,
  VOLUME_LEFT,
  VOLUME_OF_ANOTHER,
} from "@devbox/machine/database.ts";
import type {
  Database,
  DatabaseAsk,
  DatabaseBackupAsk,
  RestoreAsk,
} from "@devbox/machine/database.ts";
import type { Host } from "@devbox/machine/host.ts";
import { Output } from "@devbox/machine/output.ts";
import { Effect, Option, Queue, Result, Semaphore } from "effect";
import type { FileSystem } from "effect";

import { backupsOf } from "../deploy/backing-up.ts";
import { databaseBackupFiles, isSetUp } from "../deploy/backup-files.ts";
import { dockerAnswers } from "../deploy/docker.ts";
import { nowIso } from "../deploy/files.ts";
import { refused } from "../deploy/projects.ts";
import type { Asking } from "../deploy/projects.ts";
import { connect, disconnect } from "./connections.ts";
import type { ProjectEnvs } from "./connections.ts";
import { kindOf, volumeKind } from "./docker.ts";
import { backUpDatabase, dumpsOf } from "./dumps.ts";
import { readDatabases, writeDatabase } from "./files.ts";
import type { DatabasePlaces } from "./files.ts";
import { keep, keptOf, takeOff } from "./keeper.ts";
import type { Kept, Shared } from "./keeper.ts";
import { askedNewest, connectionOf, madeOf, reported } from "./record.ts";
import type { DatabaseRecord } from "./record.ts";

/** The databases devboxd runs, and all a hub may ask of them. */
export interface Databases {
  /** Makes a database, brings one to the newest image of its version, or has a project reach it or not. */
  readonly settle: (ask: DatabaseAsk) => Asking<{ readonly database: string }>;
  /** Dumps one now, or makes a new one from a dump. */
  readonly backUp: (
    ask: DatabaseBackupAsk
  ) => Asking<{ readonly database: string }>;
  readonly remove: (database: string) => Asking<{ readonly removed: string }>;
  /** Does `removing`, which takes `project` off the machine, unless a database is connected to it, and lets nobody connect one meanwhile. */
  readonly unlessConnected: <A>(
    project: string,
    removing: Asking<A>
  ) => Asking<A>;
  readonly list: Effect.Effect<readonly Database[]>;
  /** Ends once `list` may say something it did not say when this last ended. */
  readonly changed: Effect.Effect<void>;
}

const SETTLING_LOOK_MS = 5000;

const NOWHERE = refused(409, NO_DOCKER_FOR_DATABASES);

const noDatabases = Effect.succeed(NOWHERE);

/** The databases of a machine that runs none. */
export const NO_DATABASES: Databases = {
  settle: () => noDatabases,
  backUp: () => noDatabases,
  remove: () => noDatabases,
  unlessConnected: (_project, removing) => removing,
  list: Effect.succeed([]),
  changed: Effect.never,
};

/**
 * The databases under `places`, taken up as they are written down, each kept by a fiber of its own
 * that lives as long as the scope does. `envs` is where a connected project gets its address.
 */
export const databasesHere = (places: DatabasePlaces, envs: ProjectEnvs) =>
  Effect.gen(function* () {
    const context = yield* Effect.context<
      FileSystem.FileSystem | Host | Output
    >();

    const out = yield* Output;
    const scope = yield* Effect.scope;

    const shared: Shared = {
      writing: Semaphore.makeUnsafe(1),
      changes: yield* Queue.sliding<true>(1),
    };

    const connecting = Semaphore.makeUnsafe(1);
    const kepts = new Map<string, Kept>();

    const drop = (kept: Kept) => {
      if (kepts.get(kept.name) === kept) {
        kepts.delete(kept.name);
        Queue.offerUnsafe(shared.changes, true);
      }
    };

    const carry = (record: DatabaseRecord) =>
      Effect.gen(function* () {
        const kept = yield* keptOf(places, record, shared);
        kepts.set(record.name, kept);
        yield* Effect.forkIn(
          Effect.andThen(
            keep(kept),
            Effect.sync(() => {
              drop(kept);
            })
          ),
          scope
        );
      });

    const take = (record: DatabaseRecord) =>
      Effect.gen(function* () {
        const written = yield* writeDatabase(places, record).pipe(
          Effect.option
        );

        if (Option.isNone(written)) {
          return refused(500, DATABASE_UNWRITTEN);
        }

        const kept = kepts.get(record.name);

        if (kept === undefined) {
          yield* carry(record);
        } else {
          kept.record = record;
          kept.starts = 0;
          yield* Queue.offer(kept.nudge, true);
        }

        yield* Queue.offer(shared.changes, true);

        return Result.succeed({ database: record.name });
      });

    const make = (ask: Extract<DatabaseAsk, { act: "make" }>) =>
      Effect.gen(function* () {
        if (kepts.has(ask.database)) {
          return refused(409, DATABASE_TAKEN);
        }

        const held = yield* volumeKind(ask.database).pipe(Effect.option);

        if (Option.isNone(held)) {
          return NOWHERE;
        }

        return held.value === null || held.value === kindOf(ask)
          ? yield* take(
              madeOf(ask, yield* nowIso, {
                fresh: held.value === null,
                from: null,
              })
            )
          : refused(409, VOLUME_OF_ANOTHER);
      });

    const update = ({
      by,
      database,
    }: Extract<DatabaseAsk, { act: "update" }>) =>
      Effect.gen(function* () {
        const kept = kepts.get(database);

        if (kept === undefined) {
          return refused(404, NO_DATABASE);
        }

        if (kept.record.leaving) {
          return refused(502, DATABASE_REMOVE_UNFINISHED);
        }

        if (kept.dumping) {
          return refused(409, DATABASE_DUMPING);
        }

        const record = askedNewest(kept.record, { by, at: yield* nowIso });

        return record === null
          ? refused(409, DATABASE_SETTLING)
          : yield* take(record);
      });

    const connection = (
      ask: Extract<DatabaseAsk, { act: "connect" | "disconnect" }>
    ) =>
      connecting.withPermit(
        Effect.gen(function* () {
          const kept = kepts.get(ask.database);

          if (kept === undefined) {
            return refused(404, NO_DATABASE);
          }

          if (ask.act === "disconnect") {
            return yield* disconnect(kept, envs, ask);
          }

          const isHeld = [...kepts.values()].some(
            (other) =>
              other !== kept &&
              connectionOf(other.record, ask.project)?.env === ask.env
          );

          return isHeld
            ? refused(409, ENV_CONNECTED)
            : yield* connect(kept, envs, ask);
        })
      );

    const took = (ask: DatabaseAsk) => {
      switch (ask.act) {
        case "make": {
          return shared.writing.withPermit(make(ask));
        }

        case "update": {
          return shared.writing.withPermit(update(ask));
        }

        case "connect":
        case "disconnect": {
          return connection(ask);
        }

        default: {
          return ask satisfies never;
        }
      }
    };

    const settle = (ask: DatabaseAsk) =>
      Effect.flatMap(dockerAnswers, (answers) =>
        answers ? took(ask) : noDatabases
      );

    const claimed = (kept: Kept) =>
      shared.writing.withPermit(
        Effect.suspend(() => {
          if (kept.record.leaving) {
            return Effect.fail(
              new BackupFailed({ message: "someone asked to remove it" })
            );
          }

          kept.dumping = kept.record.last.outcome !== "settling";

          return Effect.succeed(kept.dumping);
        })
      );

    const holding: <A, R>(
      kept: Kept,
      run: Effect.Effect<A, BackupFailed, R>
    ) => Effect.Effect<A, BackupFailed, R> = (kept, run) =>
      Effect.acquireUseRelease(
        claimed(kept),
        (isClaimed) =>
          isClaimed
            ? Effect.map(run, Option.some)
            : Effect.as(Effect.sleep(SETTLING_LOOK_MS), Option.none()),
        () =>
          Effect.sync(() => {
            kept.dumping = false;
          })
      ).pipe(
        Effect.flatMap(
          Option.match({
            onNone: () => holding(kept, run),
            onSome: Effect.succeed,
          })
        )
      );

    const backUpNow = (database: string) =>
      Effect.gen(function* () {
        const kept = kepts.get(database);

        if (kept === undefined) {
          return yield* new BackupFailed({ message: NO_DATABASE });
        }

        yield* backUpDatabase(places, kept.record, {
          accept: [],
          whileUp: (run) => holding(kept, run),
        });
      });

    const backups = yield* backupsOf(
      places,
      {
        what: "database",
        last: (database) => databaseBackupFiles(places, database).last,
        backUp: backUpNow,
      },
      Queue.offer(shared.changes, true)
    );

    const dump = (database: string) =>
      Effect.gen(function* () {
        const kept = kepts.get(database);

        if (kept === undefined) {
          return refused(404, NO_DATABASE);
        }

        if (kept.record.leaving) {
          return refused(502, DATABASE_REMOVE_UNFINISHED);
        }

        if (kept.record.last.outcome === "settling") {
          return refused(409, DATABASE_SETTLING);
        }

        if (!kept.isLiveUp) {
          return refused(409, DATABASE_DOWN);
        }

        if (backups.isRunning(database)) {
          return refused(409, DATABASE_DUMPING);
        }

        yield* backups.start(database);

        return Result.succeed({ database });
      });

    const restore = (ask: RestoreAsk) =>
      Effect.gen(function* () {
        if (kepts.has(ask.database)) {
          return refused(409, DATABASE_TAKEN);
        }

        const held = yield* volumeKind(ask.database).pipe(Effect.option);

        if (Option.isNone(held)) {
          return NOWHERE;
        }

        return held.value === null
          ? yield* take(
              madeOf(ask, yield* nowIso, {
                fresh: true,
                from: {
                  database: ask.from,
                  dump: ask.dump,
                  without: ask.without,
                },
              })
            )
          : refused(409, VOLUME_LEFT);
      });

    const backUp = (ask: DatabaseBackupAsk) =>
      Effect.gen(function* () {
        if (!(yield* dockerAnswers)) {
          return NOWHERE;
        }

        if (!(yield* isSetUp(places))) {
          return refused(409, NO_DATABASE_BACKUP);
        }

        return yield* shared.writing.withPermit(
          ask.act === "dump" ? dump(ask.database) : restore(ask)
        );
      });

    const unlessConnected = <A>(project: string, removing: Asking<A>) =>
      connecting.withPermit(
        Effect.suspend(() =>
          [...kepts.values()].some(
            ({ record }) => connectionOf(record, project) !== undefined
          )
            ? Effect.succeed(refused(409, PROJECT_CONNECTED))
            : removing
        )
      );

    const leaving = (database: string) =>
      shared.writing.withPermit(
        Effect.gen(function* () {
          const kept = kepts.get(database);

          if (kept === undefined) {
            return refused(404, NO_DATABASE);
          }

          if (kept.record.leaving) {
            return Result.succeed(kept);
          }

          if (kept.record.last.outcome === "settling") {
            return refused(409, DATABASE_SETTLING);
          }

          if (kept.dumping) {
            return refused(409, DATABASE_DUMPING);
          }

          if (kept.record.projects.length > 0) {
            return refused(409, DATABASE_CONNECTED);
          }

          const record = { ...kept.record, leaving: true };

          const written = yield* writeDatabase(places, record).pipe(
            Effect.option
          );

          if (Option.isNone(written)) {
            return refused(500, DATABASE_UNWRITTEN);
          }

          kept.record = record;

          return Result.succeed(kept);
        })
      );

    const remove = (database: string) =>
      Effect.gen(function* () {
        if (!(yield* dockerAnswers)) {
          return NOWHERE;
        }

        const kept = yield* leaving(database);

        if (Result.isFailure(kept)) {
          return Result.fail(kept.failure);
        }

        const gone = yield* takeOff(kept.success).pipe(Effect.result);

        if (Result.isFailure(gone)) {
          yield* out.log(
            `devboxd: database ${database} is not all removed: ${gone.failure.message}`
          );

          return refused(502, DATABASE_REMOVE_UNFINISHED);
        }

        drop(kept.success);
        yield* Queue.offer(kept.success.nudge, true);

        return Result.succeed({ removed: database });
      });

    const { records, unread } = yield* readDatabases(places);

    for (const file of unread) {
      yield* out.log(`devboxd: cannot read the database in ${file}`);
    }

    for (const record of records) {
      yield* carry(record);
    }

    const working = Effect.sync(() =>
      [...kepts.values()].flatMap(({ name, record }) =>
        record.live === null || record.leaving ? [] : [name]
      )
    );

    yield* Effect.forkIn(backups.nightly(working), scope);

    const listed = ({ isLiveUp, record }: Kept) =>
      Effect.gen(function* () {
        const { name } = record;

        const backup = (yield* isSetUp(places))
          ? {
              ...(yield* backups.standing(name)),
              dumps: yield* dumpsOf(places, name),
            }
          : null;

        return reported(record, isLiveUp, backup);
      });

    const given = Effect.provideContext(context);

    return {
      settle: (ask) => given(settle(ask)),
      backUp: (ask) => given(backUp(ask)),
      remove: (database) => given(remove(database)),
      list: given(
        Effect.suspend(() => Effect.forEach([...kepts.values()], listed))
      ),
      changed: Effect.asVoid(Queue.take(shared.changes)),
      unlessConnected,
    } satisfies Databases;
  });
