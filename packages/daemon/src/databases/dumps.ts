import path from "node:path";

import { backupArgs, restoreArgs } from "@devbox/machine/backup-plan.ts";
import {
  BackupFailed,
  ensureRepository,
  forgetOld,
  fsFailed,
  mustHaveRun,
  onceUnlocked,
} from "@devbox/machine/backup-run.ts";
import type { Repository } from "@devbox/machine/backup-run.ts";
import {
  DatabaseDump,
  Engine,
  EngineVersion,
} from "@devbox/machine/database.ts";
import { Host } from "@devbox/machine/host.ts";
import { Output } from "@devbox/machine/output.ts";
import { absolutePath } from "@devbox/machine/paths.ts";
import { nameOfA } from "@devbox/machine/project.ts";
import { writeWhole } from "@devbox/machine/write-whole.ts";
import { Effect, FileSystem, Option, Schema } from "effect";

import {
  backingUp,
  beginHere,
  hiding,
  mustBeginHere,
  snapshotsIn,
  UPLOAD_MS,
} from "../deploy/backing-up.ts";
import {
  databaseBackupFiles,
  databaseTagOf,
  repositoryFor,
} from "../deploy/backup-files.ts";
import type { BackupPlaces } from "../deploy/backup-files.ts";
import { DockerError, reasonOf } from "../deploy/docker.ts";
import { serverOf } from "./docker.ts";
import type { Kind } from "./docker.ts";
import { closeLogin, Login, makeRoom, ownedIn } from "./logins.ts";
import type { Origin } from "./record.ts";

const DUMP_MS = 6 * 60 * 60_000;

const LOCK_WAIT = "60s";

const ABOUT = "database.json";

const About = Schema.Struct({
  database: nameOfA("database"),
  engine: Engine,
  version: EngineVersion,
  logins: Schema.Array(Login),
});

const AboutJson = Schema.fromJsonString(About);

const dumpIn = (dir: string, login: string) => path.join(dir, `${login}.dump`);

const INTO = 'umask 077; file="$1"; shift; exec "$@" >"$file"';

const FROM = 'file="$1"; shift; exec "$@" <"$file"';

const piped = (
  script: typeof FROM | typeof INTO,
  file: string,
  argv: readonly string[]
) =>
  Effect.gen(function* () {
    const host = yield* Host;

    const ran = yield* host.run(
      ["/bin/sh", "-c", script, "devbox-dump", file, ...argv],
      { timeoutMs: DUMP_MS }
    );

    if (ran.code !== 0) {
      return yield* new DockerError({ message: reasonOf(ran) });
    }
  });

const dumpOne = (database: string, login: string, dir: string) =>
  piped(INTO, dumpIn(dir, login), [
    "docker",
    "exec",
    "--user",
    "postgres",
    serverOf(database),
    "pg_dump",
    "--format=custom",
    "--compress=zstd",
    `--lock-wait-timeout=${LOCK_WAIT}`,
    `--dbname=${login}`,
  ]);

// WARNING: the login that owns the database reads its own dump in, never PostgreSQL's owner: a dump holds functions the project wrote, and some of them run while it is read.
const restoreOne = (database: string, login: string, dir: string) =>
  piped(FROM, dumpIn(dir, login), [
    "docker",
    "exec",
    "--interactive",
    "--user",
    "postgres",
    serverOf(database),
    "pg_restore",
    "--exit-on-error",
    "--no-owner",
    "--no-privileges",
    `--username=${login}`,
    `--dbname=${login}`,
  ]);

const MIB = 1024 * 1024;

const inMib = (bytes: number) => `${Math.ceil(bytes / MIB)} MiB`;

const mustFit = (dir: string, bytes: number) =>
  Effect.gen(function* () {
    const host = yield* Host;
    const disk = yield* host.diskOf(dir);

    if (Option.isSome(disk)) {
      const free = disk.value.total - disk.value.used;

      if (free < bytes) {
        return yield* new BackupFailed({
          message: `a dump may take ${inMib(bytes)}, and the disk of ${dir} has ${inMib(free)} free`,
        });
      }
    }
  });

const asBackupFailed = Effect.mapError(
  ({ message }: { readonly message: string }) => new BackupFailed({ message })
);

/** A database to dump, and what runs it. */
export interface Dumped extends Kind {
  readonly name: string;
}

const staged = ({ engine, name, version }: Dumped, stage: string) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const { bytes, logins } = yield* asBackupFailed(ownedIn(name));
    yield* mustFit(path.dirname(stage), bytes);

    yield* Effect.forEach(
      logins,
      (login) => dumpOne(name, login, stage).pipe(asBackupFailed),
      { discard: true }
    );

    yield* fs
      .writeFileString(
        path.join(stage, ABOUT),
        `${Schema.encodeSync(AboutJson)({ engine, logins, version, database: name })}\n`
      )
      .pipe(Effect.mapError(fsFailed));
  });

const Dumps = Schema.fromJsonString(Schema.Array(DatabaseDump));

const writeDumps = (repository: Repository, file: string) =>
  Effect.gen(function* () {
    const snapshots = yield* snapshotsIn(repository);

    const dumps = snapshots
      .map(({ short_id: id, time }) => ({
        id,
        at: new Date(time).toISOString(),
      }))
      .toReversed();

    yield* writeWhole(
      file,
      `${Schema.encodeSync(Dumps)(dumps)}\n`,
      Option.some(0o600)
    ).pipe(asBackupFailed);
  }).pipe(
    Effect.catch(({ message }) =>
      Effect.flatMap(Output, (out) =>
        out.warn(`the hub will not hear of the newest dump: ${message}`)
      )
    )
  );

/** The dumps of `database` that the repository held after its last backup, the newest first. */
export const dumpsOf = (places: BackupPlaces, database: string) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;

    const text = yield* fs
      .readFileString(databaseBackupFiles(places, database).dumps)
      .pipe(Effect.option);

    return Option.getOrElse(
      Option.flatMap(text, Schema.decodeUnknownOption(Dumps)),
      () => []
    );
  });

const upload = (repository: Repository, stage: string) =>
  Effect.gen(function* () {
    const host = yield* Host;

    const argv = backupArgs(
      { sources: [], stage: absolutePath(stage) },
      repository,
      []
    );

    const ran = yield* onceUnlocked(
      repository,
      host.run(argv, { env: repository.env, timeoutMs: UPLOAD_MS })
    );

    yield* mustHaveRun(argv, ran);
  });

const dumpNow = <R>(
  places: BackupPlaces,
  dumped: Dumped,
  {
    byHand,
    whileUp,
  }: {
    readonly byHand: boolean;
    readonly whileUp: (
      dump: ReturnType<typeof staged>
    ) => Effect.Effect<void, BackupFailed, R>;
  }
) =>
  Effect.gen(function* () {
    const { name } = dumped;
    const fs = yield* FileSystem.FileSystem;
    const { begun, dumps, stage, work } = databaseBackupFiles(places, name);

    const repository = yield* repositoryFor(places, databaseTagOf(name), [
      "restic",
    ]);

    yield* ensureRepository(repository);
    yield* mustBeginHere(repository, begun, {
      byHand,
      name,
      again: `devboxd backup database run ${name}`,
    });

    yield* fs
      .makeDirectory(stage, { recursive: true, mode: 0o700 })
      .pipe(Effect.mapError(fsFailed));

    yield* whileUp(staged(dumped, stage)).pipe(
      Effect.andThen(upload(repository, stage)),
      Effect.ensuring(
        Effect.ignore(fs.remove(work, { recursive: true, force: true }))
      )
    );

    yield* forgetOld(repository);
    yield* writeDumps(repository, dumps);
  });

/**
 * Dumps what each project keeps in a database to the machine's repository, one backup at a time, and
 * records how that went. A dump holds what was there when it began, and blocks nobody who reads or
 * writes. `whileUp` is given the part that needs the server, to hold off what would stop it.
 * It fails with `Held`, and refuses a repository with dumps of another machine, as `backUpProject` does.
 */
export const backUpDatabase = <R>(
  places: BackupPlaces,
  dumped: Dumped,
  how: Parameters<typeof dumpNow<R>>[2]
) =>
  backingUp(
    places,
    databaseBackupFiles(places, dumped.name).last,
    dumpNow(places, dumped, how)
  );

const fetched = (places: BackupPlaces, from: Origin, into: string) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const host = yield* Host;
    const { stage } = databaseBackupFiles(places, from.database);

    const repository = yield* repositoryFor(
      places,
      databaseTagOf(from.database),
      ["restic"]
    );

    const argv = restoreArgs(repository, from.dump, into, stage);

    const ran = yield* onceUnlocked(
      repository,
      host.run(argv, { env: repository.env, timeoutMs: UPLOAD_MS })
    );

    yield* mustHaveRun(argv, ran);
    const dir = path.join(into, stage);

    const about = yield* fs.readFileString(path.join(dir, ABOUT)).pipe(
      Effect.flatMap(Schema.decodeUnknownEffect(AboutJson)),
      Effect.mapError(
        () =>
          new BackupFailed({
            message: `${from.dump} is no dump of ${from.database}`,
          })
      )
    );

    return { about, dir };
  });

const emptied = (dir: string) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    yield* fs.remove(dir, { recursive: true, force: true });
    yield* fs.makeDirectory(dir, { recursive: true, mode: 0o700 });
  }).pipe(Effect.mapError(fsFailed));

/**
 * Reads the dump `from` into `database`, whose server answers and holds nothing of anyone's yet. Each
 * project's own database is made again, so one that was cut off can be done again. No project gets in
 * until it is connected.
 */
export const restoreInto = (
  places: BackupPlaces,
  database: string,
  { from, version }: { readonly from: Origin; readonly version: EngineVersion }
) => {
  const { begun, restore } = databaseBackupFiles(places, database);

  return Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    yield* emptied(restore);

    yield* Effect.gen(function* () {
      const { about, dir } = yield* fetched(places, from, restore);

      if (Number(about.version) > Number(version)) {
        return yield* new BackupFailed({
          message: `that dump is of version ${about.version}, and a database of version ${version} cannot take it`,
        });
      }

      for (const login of about.logins) {
        yield* makeRoom(database, login).pipe(
          Effect.andThen(restoreOne(database, login, dir)),
          Effect.andThen(closeLogin(database, login)),
          asBackupFailed
        );
      }
    }).pipe(
      Effect.ensuring(
        Effect.ignore(fs.remove(restore, { recursive: true, force: true }))
      )
    );

    if (from.database === database) {
      yield* beginHere(begun);
    }
  }).pipe((run) => hiding(places, run));
};

/** Leaves the dump `from` in the folder `into`, a new or empty one that root alone may open. */
export const fetchDump = (places: BackupPlaces, from: Origin, into: string) =>
  hiding(
    places,
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const target = path.resolve(into);

      const there = yield* fs
        .readDirectory(target)
        .pipe(Effect.orElseSucceed(() => []));

      if (there.length > 0) {
        return yield* new BackupFailed({
          message: `${target} is not empty`,
          hint: "name a new or empty folder",
        });
      }

      yield* emptied(target);
      const { about, dir } = yield* fetched(places, from, target);

      yield* Effect.forEach(
        [ABOUT, ...about.logins.map((login) => `${login}.dump`)],
        (name) => fs.rename(path.join(dir, name), path.join(target, name)),
        { discard: true }
      ).pipe(
        Effect.andThen(
          fs.remove(
            path.join(target, dir.slice(target.length).split("/")[1] ?? ""),
            {
              recursive: true,
            }
          )
        ),
        Effect.mapError(fsFailed)
      );

      return { target, ...about };
    })
  );
