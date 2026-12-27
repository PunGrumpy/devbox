import path from "node:path";

import {
  backupArgs,
  forgetPartialArgs,
  partialTag,
  setAsideArgs,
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
import type { Ran } from "@devbox/machine/host.ts";
import { Output } from "@devbox/machine/output.ts";
import {
  BACKUP_RUNNING,
  NO_BACKUP,
  NO_DATA,
  NO_DOCKER,
} from "@devbox/machine/project.ts";
import type { ProjectBackup } from "@devbox/machine/project.ts";
import { Effect, FileSystem, Option, Result, Schema } from "effect";

import {
  alone,
  backingUp,
  backupsOf,
  hiding,
  mustBeginHere,
  UPLOAD_MS,
} from "./backing-up.ts";
import {
  backupFiles,
  environmentFile,
  isSetUp,
  repositoryFolder,
  repositoryFor,
  tagOf,
} from "./backup-files.ts";
import type { BackupPlaces } from "./backup-files.ts";
import { mountpointOf, volumesOf } from "./docker.ts";
import { jailed, selfInJail } from "./jail.ts";

const SNAPSHOTS_MS = 60 * 60_000;

const OPEN_MS = 10 * 60_000;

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

    const repository = yield* repositoryFor(places, tagOf(project), [
      "restic",
      "sqlite3",
    ]);

    yield* selfInJail;
    const sources = yield* sourcesOf(project);
    yield* ensureRepository(repository);
    yield* mustBeginHere(repository, files.begun, {
      byHand,
      name: project,
      again: `devboxd backup run ${project}`,
    });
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
  backingUp(
    places,
    backupFiles(places, project).last,
    backUp(places, project, byHand)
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

        const repository = yield* repositoryFor(places, tagOf(project), [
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
      const repository = yield* repositoryFor(places, tagOf(project), [
        "restic",
      ]);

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
    const backups = yield* backupsOf(
      places,
      {
        what: "project",
        last: (project) => backupFiles(places, project).last,
        backUp: (project) => backUpProject(places, project, { byHand: false }),
      },
      changed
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

        if (backups.isRunning(project)) {
          return refused(BACKUP_RUNNING);
        }

        yield* backups.start(project);

        return Result.succeed({ backingUp: project });
      });

    const shown = (project: string) =>
      Effect.gen(function* () {
        return (yield* isSetUp(places))
          ? ((yield* backups.standing(project)) satisfies ProjectBackup)
          : null;
      });

    return { shown, start, nightly: backups.nightly };
  });
