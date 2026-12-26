import { createHash } from "node:crypto";
import path from "node:path";

import {
  backupArgs,
  forgetPartialArgs,
  partialTag,
  setAsideArgs,
  snapshotsArgs,
  Source,
} from "@devbox/machine/backup-plan.ts";
import {
  BackupFailed,
  ensureRepository,
  forgetOld,
  fsFailed,
  mustHaveRun,
  onceUnlocked,
  restic,
  restoreInto,
  verifyLatest,
} from "@devbox/machine/backup-run.ts";
import type { Repository } from "@devbox/machine/backup-run.ts";
import { lastRun, recordRun } from "@devbox/machine/backup.ts";
import { Host } from "@devbox/machine/host.ts";
import type { Ran } from "@devbox/machine/host.ts";
import { lockFile } from "@devbox/machine/lock.ts";
import { Output } from "@devbox/machine/output.ts";
import {
  BACKUP_RUNNING,
  NO_BACKUP,
  NO_DATA,
  NO_DOCKER,
} from "@devbox/machine/project.ts";
import type { ProjectBackup } from "@devbox/machine/project.ts";
import type { Backup } from "@devbox/machine/vitals.ts";
import {
  Cause,
  Clock,
  Effect,
  Exit,
  FileSystem,
  Option,
  Result,
  Schedule,
  Schema,
  Semaphore,
} from "effect";

import {
  backupDir,
  backupFiles,
  envHere,
  environmentFile,
  isSetUp,
  repositoryFolder,
  repositoryFor,
  whyOf,
} from "./backup-files.ts";
import type { BackupPlaces } from "./backup-files.ts";
import { mountpointOf, volumesOf } from "./docker.ts";
import { nowIso } from "./files.ts";
import { jailed, selfInJail, stopJail } from "./jail.ts";

const HOUR_MS = 60 * 60_000;

const DAY_MS = 24 * HOUR_MS;

const NIGHT_MS = 20.5 * HOUR_MS;

/** Over how long after the night's start the projects of every machine spread their backups. */
export const SPREAD_MS = 30 * 60_000;

/** How often devboxd looks which project is due a backup. */
export const DUE_MS = 60_000;

const SNAPSHOTS_MS = HOUR_MS;

/** How long one upload may hold up the others. What it sent stays, so the next one goes on from there. */
export const UPLOAD_MS = 6 * HOUR_MS;

const OPEN_MS = 10 * 60_000;

const spreadOf = (host: string, project: string) =>
  createHash("sha256").update(`${host}/${project}`).digest().readUInt32BE(0) %
  SPREAD_MS;

/**
 * Whether a backup that last ended at `ended`, or never did, is due at `now`. One is due once a day,
 * from 03:30 in Bangkok, when `devbox-backup.timer` runs too, and `spread` after it. A machine that
 * was off then is due as soon as it is back.
 */
export const isDue = (ended: number | null, now: number, spread: number) => {
  const from = NIGHT_MS + spread;
  const night = Math.floor((now - from) / DAY_MS) * DAY_MS + from;

  return ended === null || ended < night || ended > now;
};

const endedAt = (backup: Backup) =>
  backup.last === "never" ? null : Date.parse(backup.at);

class Held extends Schema.TaggedError<Held>()("Held", {}) {
  override get message() {
    return "another backup of a project runs on this machine";
  }
}

const HELD_LOOK_MS = 10_000;

const locking = (places: BackupPlaces) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const dir = backupDir(places);
    yield* fs
      .makeDirectory(dir, { recursive: true, mode: 0o700 })
      .pipe(Effect.mapError(fsFailed));

    return yield* Effect.acquireRelease(
      lockFile(path.join(dir, "lock")).pipe(
        Effect.mapError(({ held, message }) =>
          held ? new Held() : new BackupFailed({ message })
        )
      ),
      (lock) =>
        Effect.sync(() => {
          lock.close();
        })
    );
  });

const isLeft = (name: string) =>
  name === "work" || name === "restic.env" || name.startsWith("verify-");

const clearLeft = (places: BackupPlaces) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const all = path.dirname(backupFiles(places, "any").dir);

    const under = (dir: string) =>
      fs.readDirectory(dir).pipe(Effect.orElseSucceed(() => []));

    for (const project of yield* under(all)) {
      const dir = path.join(all, project);

      yield* Effect.forEach(
        (yield* under(dir)).filter(isLeft),
        (name) =>
          fs.remove(path.join(dir, name), { recursive: true, force: true }),
        { discard: true }
      ).pipe(Effect.ignore);
    }
  });

const alone = <A, E, R>(places: BackupPlaces, run: Effect.Effect<A, E, R>) =>
  Effect.scoped(
    locking(places).pipe(
      Effect.andThen(stopJail),
      Effect.andThen(clearLeft(places)),
      Effect.andThen(run)
    )
  );

const STOPPING_MS = 3000;

// WARNING: systemd stops devboxd and what it runs at once, so a command that failed may be one that was stopped; without the wait a restart is recorded as a failed backup.
const unlessStopping = <A, R>(run: Effect.Effect<A, BackupFailed, R>) =>
  Effect.tapError(run, () => Effect.sleep(STOPPING_MS));

const recorded = <R>(file: string, run: Effect.Effect<void, BackupFailed, R>) =>
  Effect.onExit(run, (exit) =>
    Effect.gen(function* () {
      if (Exit.isFailure(exit) && Cause.hasInterrupts(exit.cause)) {
        return;
      }

      const out = yield* Output;

      yield* recordRun(file, Exit.isSuccess(exit), yield* nowIso).pipe(
        Effect.catch(({ message }) =>
          out.warn(`the hub will not hear how this backup went: ${message}`)
        )
      );
    })
  );

const sourcesOf = (project: string) =>
  Effect.gen(function* () {
    const volumes = yield* volumesOf(project);

    return yield* Effect.forEach(volumes, ({ volume }) =>
      Effect.flatMap(mountpointOf(volume), (at) =>
        Option.match(
          Schema.decodeUnknownOption(Source)({ name: volume, path: at }),
          {
            onNone: () =>
              Effect.fail(
                new BackupFailed({
                  message: `docker keeps ${JSON.stringify(volume)} in no folder devboxd can back up`,
                })
              ),
            onSome: (source) => Effect.succeed(source),
          }
        )
      )
    );
  }).pipe(Effect.mapError(({ message }) => new BackupFailed({ message })));

const snapshotsOf = (
  { work }: ReturnType<typeof backupFiles>,
  sources: readonly Source[]
) =>
  Effect.gen(function* () {
    const { binary, reads } = yield* selfInJail;

    const argv = [
      binary,
      "backup",
      "stage",
      "--work",
      work,
      ...sources.map((source) => `${source.name}=${source.path}`),
    ];

    const ran = yield* jailed(argv, {
      reads,
      envFile: null,
      limitMs: SNAPSHOTS_MS,
      writes: [work, ...sources.map((source) => source.path)],
    });

    if (ran.code !== 0) {
      return yield* new BackupFailed({
        message: "devboxd could not snapshot its databases",
        hint: ran.stderr,
      });
    }
  });

const SOME_UNREAD = 3;

const setAside = (repository: Repository, { stdout }: Ran) =>
  Effect.gen(function* () {
    const id = /^snapshot (?<id>[0-9a-f]+) saved$/mu.exec(stdout)?.groups?.id;

    if (id !== undefined) {
      yield* restic(repository, setAsideArgs(repository.tag, id));
      yield* restic(repository, forgetPartialArgs(repository));
    }
  });

const Listed = Schema.fromJsonString(
  Schema.NullOr(Schema.Array(Schema.Unknown))
);

const mustBeginHere = (
  repository: Repository,
  { begun, dir }: ReturnType<typeof backupFiles>,
  { byHand, project }: { readonly byHand: boolean; readonly project: string }
) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const host = yield* Host;

    if (yield* fs.exists(begun).pipe(Effect.mapError(fsFailed))) {
      return;
    }

    if (!byHand) {
      const argv = snapshotsArgs(repository);

      const ran = yield* onceUnlocked(
        repository,
        host.run(argv, { env: repository.env })
      );

      yield* mustHaveRun(argv, ran);

      const listed = yield* Schema.decodeUnknownEffect(Listed)(ran.stdout).pipe(
        Effect.mapError(
          () => new BackupFailed({ message: "restic listed no snapshots" })
        )
      );

      if (listed !== null && listed.length > 0) {
        return yield* new BackupFailed({
          message: `the repository has backups of ${project} that this machine did not make`,
          hint: `restore one if you want it, then run: sudo devboxd backup run ${project}`,
        });
      }
    }

    yield* fs
      .makeDirectory(dir, { recursive: true, mode: 0o700 })
      .pipe(
        Effect.andThen(fs.writeFileString(begun, "", { mode: 0o600 })),
        Effect.mapError(fsFailed)
      );
  });

const upload = (
  repository: Repository,
  files: ReturnType<typeof backupFiles>,
  sources: readonly Source[]
) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const { RESTIC_CACHE_DIR: cache = "" } = repository.env;
    const folder = repositoryFolder(repository);

    yield* fs.makeDirectory(cache, { recursive: true, mode: 0o700 }).pipe(
      Effect.andThen(fs.remove(files.env, { force: true })),
      Effect.andThen(
        fs.writeFileString(files.env, environmentFile(repository.env), {
          flag: "wx",
          mode: 0o600,
        })
      ),
      Effect.mapError(fsFailed)
    );

    const argv = backupArgs({ sources, stage: files.stage }, repository, [
      files.excludes,
    ]);

    const ran = yield* onceUnlocked(
      repository,
      jailed(argv, {
        envFile: files.env,
        limitMs: UPLOAD_MS,
        reads: [files.work, ...sources.map((source) => source.path)],
        writes: [cache, ...(folder === null ? [] : [folder])],
      })
    );

    if (ran.code === SOME_UNREAD) {
      yield* setAside(repository, ran);

      return yield* new BackupFailed({
        message: `restic could not read every file, so what it read is apart, under the tag ${partialTag(repository.tag)}`,
        hint: ran.stderr,
      });
    }

    yield* mustHaveRun(argv, ran);
  });

const backUp = (places: BackupPlaces, project: string, byHand: boolean) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const files = backupFiles(places, project);

    const clear = Effect.forEach(
      [files.work, files.env],
      (each) => fs.remove(each, { recursive: true, force: true }),
      { discard: true }
    );

    const repository = yield* repositoryFor(places, project, [
      "restic",
      "sqlite3",
    ]);

    yield* selfInJail;
    const sources = yield* sourcesOf(project);
    yield* ensureRepository(repository);
    yield* mustBeginHere(repository, files, { byHand, project });
    yield* clear.pipe(
      Effect.andThen(
        fs.makeDirectory(files.work, { recursive: true, mode: 0o700 })
      ),
      Effect.mapError(fsFailed)
    );

    yield* snapshotsOf(files, sources).pipe(
      Effect.andThen(upload(repository, files, sources)),
      Effect.ensuring(Effect.ignore(clear))
    );

    yield* forgetOld(repository);
  });

const hiding = <A, R>(
  places: BackupPlaces,
  run: Effect.Effect<A, BackupFailed, R>
) =>
  run.pipe(
    Effect.catch((error) =>
      Effect.flatMap(envHere(places), (env) =>
        Effect.fail(new BackupFailed({ message: whyOf(error, env) }))
      )
    )
  );

const lastOf = (places: BackupPlaces, project: string) =>
  lastRun(backupFiles(places, project).last);

/**
 * Backs up the folders `project` keeps on this machine, one project at a time, and records how that
 * went. It fails with `Held`, and records nothing, while another devboxd does. Unless someone ran it
 * `byHand`, the first one here fails where the repository already has backups of `project` under this
 * machine's name: they are of a machine this one replaces, and the empty folders of a new one would
 * take the place of the latest.
 */
export const backUpProject = (
  places: BackupPlaces,
  project: string,
  { byHand }: { readonly byHand: boolean }
) =>
  alone(
    places,
    recorded(
      backupFiles(places, project).last,
      unlessStopping(hiding(places, backUp(places, project, byHand)))
    )
  );

/** Checks the repository, and that each SQLite file in the latest backup of `project` opens. */
export const verifyProject = (places: BackupPlaces, project: string) =>
  alone(
    places,
    hiding(
      places,
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const { dir, stage } = backupFiles(places, project);

        const repository = yield* repositoryFor(places, project, [
          "restic",
          "sqlite3",
        ]);

        yield* fs
          .makeDirectory(dir, { recursive: true, mode: 0o700 })
          .pipe(Effect.mapError(fsFailed));

        yield* verifyLatest(repository, {
          dir,
          stage,
          opening: (argv, target) =>
            jailed(argv, {
              envFile: null,
              limitMs: OPEN_MS,
              reads: [],
              writes: [target],
            }),
        });
      })
    )
  );

const sayWhereTo = (project: string, target: string) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const out = yield* Output;

    const volumes = yield* volumesOf(project).pipe(
      Effect.orElseSucceed(() => [])
    );

    for (const { path: at, volume } of volumes) {
      const live = yield* mountpointOf(volume).pipe(
        Effect.orElseSucceed(() => "")
      );

      const restored = path.join(target, live);

      const isThere =
        live !== "" &&
        (yield* fs.exists(restored).pipe(Effect.orElseSucceed(() => false)));

      if (isThere) {
        yield* out.log(`  ${restored} holds ${at}, from the volume ${volume}`);
      }
    }

    yield* out.log(
      "Each folder is under the path docker kept its volume at. docs/projects.md says how to put one back in a volume."
    );
    yield* out.log(
      `Only root opens ${target}. Keep it so, since it holds what a container wrote, with the owners and modes it chose.`
    );
  });

/**
 * Restores a backup of `project` into the folder `into`, which root alone may open and nothing on
 * the machine uses. It needs restic and the env file, and no docker, so it works on a new machine.
 */
export const restoreProject = (
  places: BackupPlaces,
  {
    into,
    project,
    snapshot,
  }: {
    readonly project: string;
    readonly into: string;
    readonly snapshot: string;
  }
) =>
  hiding(
    places,
    Effect.gen(function* () {
      const repository = yield* repositoryFor(places, project, ["restic"]);

      const { target } = yield* restoreInto(repository, {
        into,
        snapshot,
        keepsOwners: true,
        mode: 0o700,
        stage: backupFiles(places, project).stage,
        unlisted: (_, stage) =>
          Effect.fail(
            new BackupFailed({
              message: `the snapshot says nothing of where the databases in ${stage} belong`,
            })
          ),
      });

      yield* sayWhereTo(project, target);
    })
  );

const refused = (error: string) => Result.fail({ error, status: 409 });

/**
 * The backups of the projects of one devboxd. `changed` runs whenever how one stands changes, and
 * those it starts live as long as the scope does.
 */
export const backupsHere = (
  places: BackupPlaces,
  changed: Effect.Effect<unknown>
) =>
  Effect.gen(function* () {
    const { hostname } = yield* Host;
    const out = yield* Output;
    const scope = yield* Effect.scope;
    const turn = Semaphore.makeUnsafe(1);
    const running = new Set<string>();
    const tried = new Map<string, number>();

    const run = (project: string) =>
      Effect.gen(function* () {
        const went = yield* turn.withPermit(
          backUpProject(places, project, { byHand: false }).pipe(
            Effect.retry({
              while: ({ _tag }) => _tag === "Held",
              schedule: Schedule.spaced(HELD_LOOK_MS),
            }),
            Effect.result
          )
        );

        yield* out.log(
          Result.isSuccess(went)
            ? `devboxd: backed up project ${project}`
            : `devboxd: the backup of project ${project} failed: ${went.failure.message}`
        );
      }).pipe(
        Effect.ensuring(
          Effect.gen(function* () {
            running.delete(project);
            tried.set(project, yield* Clock.currentTimeMillis);
            yield* changed;
          })
        )
      );

    const start = (project: string) =>
      Effect.gen(function* () {
        if (!(yield* isSetUp(places))) {
          return refused(NO_BACKUP);
        }

        const data = yield* volumesOf(project).pipe(Effect.option);

        if (Option.isNone(data)) {
          return refused(NO_DOCKER);
        }

        if (data.value.length === 0) {
          return refused(NO_DATA);
        }

        if (running.has(project)) {
          return refused(BACKUP_RUNNING);
        }

        running.add(project);
        yield* changed;
        yield* Effect.forkIn(run(project), scope);

        return Result.succeed({ backingUp: project });
      });

    const ifDue = (project: string) =>
      Effect.gen(function* () {
        const ended = endedAt(yield* lastOf(places, project));
        const now = yield* Clock.currentTimeMillis;
        const before = tried.get(project) ?? null;

        const last =
          ended === null || before === null
            ? (ended ?? before)
            : Math.max(ended, before);

        if (
          running.has(project) ||
          !isDue(last, now, spreadOf(hostname, project))
        ) {
          return;
        }

        running.add(project);
        yield* changed;
        yield* run(project);
      });

    const nightly = (projects: Effect.Effect<readonly string[]>) =>
      Effect.forever(
        Effect.andThen(
          Effect.sleep(DUE_MS),
          Effect.gen(function* () {
            if (yield* isSetUp(places)) {
              yield* Effect.forEach(yield* projects, ifDue, { discard: true });
            }
          })
        )
      );

    const shown = (project: string) =>
      Effect.gen(function* () {
        return (yield* isSetUp(places))
          ? ({
              running: running.has(project),
              last: yield* lastOf(places, project),
            } satisfies ProjectBackup)
          : null;
      });

    return { nightly, shown, start };
  });
