import path from "node:path";

import { backupArgs, restoreArgs } from "@devbox/machine/backup-plan.ts";
import {
  BackupFailed,
  ensureRepository,
  fsFailed,
  mustHaveRun,
  newFolder,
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
  backUpWhole,
  beginHere,
  forgetAll,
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
import { mountpointOf } from "../deploy/docker.ts";
import { nowIso } from "../deploy/files.ts";
import { dumpInto, readFrom } from "./archives.ts";
import { databaseVolumeOf } from "./docker.ts";
import type { Kind } from "./docker.ts";
import {
  closeLogin,
  Login,
  loginOf,
  makeRoom,
  ownedIn,
  projectOf,
} from "./logins.ts";
import type { Owned } from "./logins.ts";
import type { Origin } from "./record.ts";
import { heldAt, heldIn, momentsIn } from "./snapshots.ts";
import type { Held } from "./snapshots.ts";

const KEEP_ALL_WITHIN = "2d";

const ABOUT = "database.json";

const About = Schema.Struct({
  database: nameOfA("database"),
  engine: Engine,
  version: EngineVersion,
  login: Login,
  bytes: Schema.Number,
});

const AboutJson = Schema.fromJsonString(About);

const dumpIn = (dir: string, login: string) => path.join(dir, `${login}.dump`);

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
          message: `it may take ${inMib(bytes)}, and the disk of ${dir} has ${inMib(free)} free`,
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

const staged = (
  { engine, name, version }: Dumped,
  { bytes, login }: Owned,
  stage: string
) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    yield* mustFit(path.dirname(stage), bytes);
    yield* asBackupFailed(dumpInto(dumpIn(stage, login), name, login));

    yield* fs
      .writeFileString(
        path.join(stage, ABOUT),
        `${Schema.encodeSync(AboutJson)({ bytes, engine, login, version, database: name })}\n`
      )
      .pipe(Effect.mapError(fsFailed));
  });

const Dumps = Schema.fromJsonString(Schema.Array(DatabaseDump));

const writeDumps = (repository: Repository, file: string) =>
  Effect.gen(function* () {
    const moments = momentsIn(heldIn(yield* snapshotsIn(repository)));
    const [newest] = moments;

    if (newest !== undefined && newest.at > (yield* nowIso)) {
      const out = yield* Output;
      yield* out.warn(
        `the dump ${newest.id} says it is of ${newest.at}, which is still to come, so until then a restore of the latest brings that one back`
      );
    }

    yield* writeWhole(
      file,
      `${Schema.encodeSync(Dumps)(moments)}\n`,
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

const ownOf = (repository: Repository, login: string) =>
  ({
    ...repository,
    tag: `${repository.tag},${login}`,
  }) satisfies Repository;

const upload = (
  repository: Repository,
  login: string,
  { began, stage }: { readonly began: string; readonly stage: string }
) =>
  Effect.gen(function* () {
    const host = yield* Host;

    yield* backUpWhole(
      repository,
      {
        argvTo: (to) =>
          backupArgs(
            { sources: [], stage: absolutePath(stage) },
            to,
            [],
            began
          ),
        run: (argv) =>
          host.run(argv, {
            env: { ...repository.env, TZ: "UTC" },
            timeoutMs: UPLOAD_MS,
          }),
      },
      ownOf(repository, login).tag
    );
  });

/** Runs what needs a database's server, and holds off what would stop it meanwhile. */
export type WhileUp<R> = <A>(
  run: Effect.Effect<A, BackupFailed, FileSystem.FileSystem | Host>
) => Effect.Effect<A, BackupFailed, R>;

interface Spoiled {
  readonly project: string;
  readonly why: string;
}

const spoiledBy = (
  login: string,
  { hint, message }: { readonly message: string; readonly hint?: string }
) =>
  [
    {
      project: projectOf(login),
      why: hint === undefined ? message : `${message}, so ${hint}`,
    },
  ] satisfies Spoiled[];

const whysOf = (spoiled: readonly Spoiled[]) =>
  spoiled
    .map(({ project, why }) =>
      spoiled.length === 1 ? why : `${project}: ${why}`
    )
    .join("; ");

const spoiling = <A, E extends { readonly message: string }, R>(
  login: string,
  run: Effect.Effect<A, E, R>
) =>
  run.pipe(
    Effect.as<Spoiled[]>([]),
    Effect.catch((error) => Effect.succeed(spoiledBy(login, error)))
  );

const allOf = (
  spoiled: readonly Spoiled[],
  said: (projects: string) => string
) =>
  spoiled.length === 0
    ? Effect.void
    : Effect.fail(
        new BackupFailed({
          message: `${said(spoiled.map(({ project }) => project).join(", "))}: ${whysOf(spoiled)}`,
        })
      );

const beganAt = Effect.map(nowIso, (now) =>
  now.slice(0, "2026-12-27T01:02:03".length).replace("T", " ")
);

/**
 * How to dump a database. `accept` names the projects whose dump may go on from ones this machine did
 * not make, and `whileUp` is given each part that needs the server.
 */
export interface HowToDump<R> {
  readonly accept: readonly string[];
  readonly whileUp: WhileUp<R>;
}

const mustKeep = (
  database: string,
  owned: readonly Owned[],
  accept: readonly string[]
) => {
  const kept = new Set(owned.map(({ login }) => login));
  const none = accept.filter((project) => !kept.has(loginOf(project)));

  return none.length === 0
    ? Effect.void
    : Effect.fail(
        new BackupFailed({
          message: `${database} keeps nothing of ${none.join(", ")}`,
        })
      );
};

const dumpNow = <R>(
  places: BackupPlaces,
  dumped: Dumped,
  { accept, whileUp }: HowToDump<R>
) =>
  Effect.gen(function* () {
    const { name } = dumped;
    const fs = yield* FileSystem.FileSystem;
    const { begun, dumps, stage, work } = databaseBackupFiles(places, name);

    const repository = yield* repositoryFor(places, databaseTagOf(name), [
      "restic",
    ]);

    const all = yield* whileUp(asBackupFailed(ownedIn(name)));
    yield* mustKeep(name, all, accept);
    yield* ensureRepository(repository);
    const began = yield* beganAt;

    const dumpOne = (owned: Owned) =>
      Effect.gen(function* () {
        yield* fs
          .makeDirectory(stage, { recursive: true, mode: 0o700 })
          .pipe(Effect.mapError(fsFailed));

        const { login } = owned;
        const project = projectOf(login);

        yield* mustBeginHere(
          ownOf(repository, login),
          path.join(begun, login),
          {
            byHand: accept.includes(project),
            name: project,
            again: `devboxd backup database run ${name} --accept ${project}`,
          }
        );

        yield* whileUp(staged(dumped, owned, stage));
        yield* upload(repository, login, { began, stage });
      }).pipe(
        Effect.ensuring(
          Effect.ignore(fs.remove(work, { recursive: true, force: true }))
        )
      );

    const failures = yield* Effect.forEach(all, (owned) =>
      spoiling(owned.login, dumpOne(owned))
    );

    const pruned = yield* Effect.result(forgetAll(repository, KEEP_ALL_WITHIN));
    yield* writeDumps(repository, dumps);
    yield* allOf(
      failures.flat(),
      (projects) => `devboxd could not dump ${projects}`
    );
    yield* Effect.fromResult(pruned);
  });

/**
 * Dumps what each project keeps in a database to the machine's repository, one backup at a time, and
 * records how that went. A dump holds what was there when it began, and blocks nobody who reads or
 * writes. Each project's is a snapshot of its own, so one that cannot be dumped makes the backup a
 * failed one, and takes nothing from the others or from what it had. It fails with `Held` as
 * `backUpProject` does, and refuses the first dump here of a project the repository has dumps of,
 * unless someone at the machine names it to `accept`.
 */
export const backUpDatabase = <R>(
  places: BackupPlaces,
  dumped: Dumped,
  how: HowToDump<R>
) =>
  backingUp(
    places,
    databaseBackupFiles(places, dumped.name).last,
    dumpNow(places, dumped, how)
  );

/**
 * Forgets that backups of `database` were ever made here, once it is to begin with nothing in it. The
 * next dump of a project the repository has dumps of is then refused, as on a new machine, and never
 * takes the place of what they hold.
 */
export const beginAgain = (places: BackupPlaces, database: string) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const { begun, last } = databaseBackupFiles(places, database);
    yield* fs.remove(last, { force: true });
    yield* fs.remove(begun, { recursive: true, force: true });
  }).pipe(Effect.mapError(fsFailed));

/** Takes away what a restore into `database` that was cut off had brought. */
export const dropRestore = (places: BackupPlaces, database: string) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const { restore } = databaseBackupFiles(places, database);
    yield* fs.remove(restore, { recursive: true, force: true });
  }).pipe(Effect.mapError(fsFailed));

const repositoryOf = (places: BackupPlaces, database: string) =>
  repositoryFor(places, databaseTagOf(database), ["restic"]);

const heldBy = (
  repository: Repository,
  { database, dump }: Pick<Origin, "database" | "dump">
) =>
  Effect.gen(function* () {
    const held = heldAt(heldIn(yield* snapshotsIn(repository)), dump);

    if (Option.isNone(held)) {
      return yield* new BackupFailed({
        message:
          dump === "latest"
            ? `the repository has no dump of ${database}`
            : `${dump} is no dump of ${database}`,
      });
    }

    return held.value;
  });

const fetched = (
  places: BackupPlaces,
  repository: Repository,
  {
    database,
    held: { id, login, shortId },
    into,
  }: { readonly database: string; readonly held: Held; readonly into: string }
) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const host = yield* Host;
    const { stage } = databaseBackupFiles(places, database);
    const argv = restoreArgs(repository, id, into, stage);

    const ran = yield* onceUnlocked(
      repository,
      host.run(argv, { env: repository.env, timeoutMs: UPLOAD_MS })
    );

    yield* mustHaveRun(argv, ran);
    const dir = path.join(into, stage);

    const about = yield* fs
      .readFileString(path.join(dir, ABOUT))
      .pipe(
        Effect.flatMap(Schema.decodeUnknownEffect(AboutJson)),
        Effect.option
      );

    if (Option.isNone(about) || about.value.login !== login) {
      return yield* new BackupFailed({
        message: `${shortId} holds no dump of ${login}`,
      });
    }

    return { ...about.value, file: dumpIn(dir, login) };
  });

const emptied = (dir: string) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    yield* fs.remove(dir, { recursive: true, force: true });
    yield* fs.makeDirectory(dir, { recursive: true, mode: 0o700 });
  }).pipe(Effect.mapError(fsFailed));

/**
 * `from` with the id of the dump it means now. Written down before the first of it is read, so one
 * that is cut off goes on with the same, whatever is dumped meanwhile.
 */
export const settledOrigin = (places: BackupPlaces, from: Origin) =>
  hiding(
    places,
    Effect.gen(function* () {
      const repository = yield* repositoryOf(places, from.database);
      const { id } = yield* heldBy(repository, from);

      return { ...from, dump: id } satisfies Origin;
    })
  );

/**
 * Reads the dump `from` into `database`, whose server answers and holds nothing of anyone's yet. Each
 * project's own database is made again, so one that was cut off can be done again. No project gets in
 * until it is connected. One whose dump cannot be read fails the whole, once the others were tried.
 * One that is left out keeps its dumps, since the next one of it here is refused as a new machine's is.
 */
export const restoreInto = (
  places: BackupPlaces,
  database: string,
  { from, version }: { readonly from: Origin; readonly version: EngineVersion }
) => {
  const { begun, restore } = databaseBackupFiles(places, database);
  const left = new Set(from.without.map(loginOf));

  return Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const repository = yield* repositoryOf(places, from.database);
    const { dumps } = yield* heldBy(repository, from);

    const volume = yield* asBackupFailed(
      mountpointOf(databaseVolumeOf(database))
    );

    const restoreOne = (held: Held) =>
      Effect.gen(function* () {
        yield* emptied(restore);

        const dump = yield* fetched(places, repository, {
          held,
          database: from.database,
          into: restore,
        });

        const { login } = held;

        if (Number(dump.version) > Number(version)) {
          return yield* new BackupFailed({
            message: `its dump is of version ${dump.version}, and a database of version ${version} cannot take it`,
          });
        }

        yield* mustFit(volume, dump.bytes);
        yield* makeRoom(database, login);
        yield* readFrom(dump.file, database, login);
        yield* closeLogin(database, login);
      });

    const wanted = dumps.filter(({ login }) => !left.has(login));

    const failures = yield* Effect.forEach(wanted, (each) =>
      spoiling(each.login, restoreOne(each))
    ).pipe(
      Effect.ensuring(
        Effect.ignore(fs.remove(restore, { recursive: true, force: true }))
      )
    );

    const spoiled = failures.flat();

    const hint =
      spoiled.length < wanted.length
        ? ", so leave them out to get the others"
        : "";

    yield* allOf(
      spoiled,
      (projects) => `devboxd could not read the dumps of ${projects}${hint}`
    );

    if (from.database === database) {
      yield* Effect.forEach(
        wanted,
        ({ login }) => beginHere(path.join(begun, login)),
        { discard: true }
      );
    }
  }).pipe((run) => hiding(places, run));
};

/** Leaves the dump `from` in the folder `into`, a new or empty one that root alone may open. */
export const fetchDump = (
  places: BackupPlaces,
  from: Pick<Origin, "database" | "dump">,
  into: string
) =>
  hiding(
    places,
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const target = path.resolve(into);
      const repository = yield* repositoryOf(places, from.database);
      const { dumps } = yield* heldBy(repository, from);
      yield* newFolder(target, 0o700);
      const fetching = path.join(target, ".fetching");

      yield* Effect.forEach(
        dumps,
        (held) =>
          fetched(places, repository, {
            held,
            database: from.database,
            into: fetching,
          }).pipe(
            Effect.flatMap(({ file, login }) =>
              fs
                .rename(file, dumpIn(target, login))
                .pipe(Effect.mapError(fsFailed))
            )
          ),
        { discard: true }
      ).pipe(
        Effect.ensuring(
          Effect.ignore(fs.remove(fetching, { recursive: true, force: true }))
        )
      );

      return { target, dumps: dumps.length };
    })
  );
