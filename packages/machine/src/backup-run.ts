import { closeSync, openSync, readSync } from "node:fs";
import path from "node:path";

import { Effect, FileSystem, Option, Result, Schema } from "effect";

import {
  BACKUP_TIMEOUT_MS,
  excludeFile,
  forgetArgs,
  hasSqliteHeader,
  Manifest,
  MANIFEST,
  manifestOf,
  quickCheckArgs,
  restoreArgs,
  sidecars,
  snapshotOf,
  SnapshotId,
  sqliteBackupArgs,
  SQLITE_HEADER,
  stagedEntry,
  vacuumIntoArgs,
} from "./backup-plan.ts";
import type {
  BackupPlan,
  Filed,
  ManifestEntry,
  Source,
  SqliteSnapshot,
} from "./backup-plan.ts";
import { Host, TIMED_OUT } from "./host.ts";
import type { Ran } from "./host.ts";
import { Output, plural } from "./output.ts";
import { AbsolutePath, absolutePath, isUnderRoot } from "./paths.ts";

export class BackupFailed extends Schema.TaggedError<BackupFailed>()(
  "BackupFailed",
  {
    message: Schema.String,
    hint: Schema.optional(Schema.String),
  }
) {}

/** Whether a file or folder is one a backup leaves alone. */
export type Excluded = (path: string) => boolean;

type Env = Readonly<Record<string, string>>;

/** A restic repository, and which of the snapshots in it are this backup's. */
export interface Repository extends Filed {
  /** What restic finds the repository with: its address, its password and the keys to its storage. */
  readonly env: Env;
  /** Whether what restic prints goes to this process's own output. It names the repository. */
  readonly shows: boolean;
}

/** Turns a file error into the failure of a backup. */
export const fsFailed = (error: { readonly message: string }) =>
  new BackupFailed({ message: error.message });

const headerOf = (file: string) => {
  const buffer = new Uint8Array(SQLITE_HEADER.length);
  const fd = openSync(file, "r");

  try {
    const read = readSync(fd, buffer, 0, buffer.length, 0);

    return buffer.subarray(0, read);
  } finally {
    closeSync(fd);
  }
};

const isSqlite = (file: string) =>
  Effect.try(() => hasSqliteHeader(headerOf(file))).pipe(
    Effect.orElseSucceed(() => false)
  );

/** Every file under `dir`, through no link, without those `excluded` names. */
export const walk: (
  dir: string,
  excluded?: Excluded
) => Effect.Effect<readonly string[], never, FileSystem.FileSystem | Output> = (
  dir,
  excluded = () => false
) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const out = yield* Output;

    const entries = yield* fs
      .readDirectoryEntries(dir)
      .pipe(
        Effect.catch((error) =>
          Effect.as(out.warn(`cannot read ${dir}: ${error.message}`), [])
        )
      );

    const nested = yield* Effect.forEach(entries, (entry) => {
      const file = path.join(dir, entry.name);

      if (excluded(file)) {
        return Effect.succeed([]);
      }

      if (entry.type === "File") {
        return Effect.succeed([file]);
      }

      if (entry.type === "Directory") {
        return walk(file, excluded);
      }

      return Effect.succeed([]);
    });

    return nested.flat();
  });

/**
 * The plan of a backup of `sources`: each SQLite file in them, told by its header, to snapshot in
 * `stage`. One that has the name of another's sidecar is that, and sqlite3 deletes it with the first
 * look at the other.
 */
export const discover = (
  stage: AbsolutePath,
  sources: readonly Source[],
  excluded: Excluded = () => false
) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const snapshots: SqliteSnapshot[] = [];

    for (const source of sources) {
      if (excluded(source.path)) {
        continue;
      }

      const info = yield* fs.stat(source.path).pipe(Effect.mapError(fsFailed));

      const files =
        info.type === "Directory"
          ? yield* walk(source.path, excluded)
          : [source.path];

      for (const live of files) {
        if (yield* isSqlite(live)) {
          snapshots.push(snapshotOf(source, live));
        }
      }
    }

    const beside = new Set(
      snapshots.flatMap(({ live }) => sidecars(live).slice(1))
    );

    return {
      stage,
      sources,
      snapshots: snapshots.filter(({ live }) => !beside.has(live)),
    } satisfies BackupPlan;
  });

const sameOwner = (from: string, to: string) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const { gid, mode, uid } = yield* fs.stat(from);
    yield* fs.chmod(to, mode % 0o1000);
    yield* fs.chown(
      to,
      Option.getOrElse(uid, () => 0),
      Option.getOrElse(gid, () => 0)
    );
  }).pipe(Effect.mapError(fsFailed));

const snapshotInto = (tmp: string, snapshot: SqliteSnapshot, env: Env) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const host = yield* Host;
    const out = yield* Output;
    const dest = path.join(tmp, snapshot.entry);
    yield* fs
      .makeDirectory(path.dirname(dest), { recursive: true })
      .pipe(Effect.mapError(fsFailed));

    let taken = yield* host.run(sqliteBackupArgs(snapshot.live, dest), {
      env,
      timeoutMs: BACKUP_TIMEOUT_MS,
    });

    if (taken.code === TIMED_OUT) {
      yield* out.warn(
        `${snapshot.live} changes too fast for .backup, using VACUUM INTO`
      );
      yield* Effect.forEach(
        sidecars(dest),
        (file) => fs.remove(file, { force: true }),
        {
          discard: true,
        }
      ).pipe(Effect.mapError(fsFailed));
      taken = yield* host.run(vacuumIntoArgs(snapshot.live, dest), {
        env,
        timeoutMs: BACKUP_TIMEOUT_MS,
      });
    }

    if (taken.code !== 0) {
      return yield* new BackupFailed({
        message: `sqlite3 could not snapshot ${snapshot.live}`,
        hint: taken.stderr.trim() || undefined,
      });
    }

    const checked = yield* host.run(quickCheckArgs(dest), { env });

    if (checked.stdout.trim() !== "ok") {
      return yield* new BackupFailed({
        message: `snapshot of ${snapshot.live} failed quick_check`,
        hint: checked.stdout.trim() || checked.stderr.trim() || undefined,
      });
    }

    return dest;
  });

/**
 * Leaves a snapshot of each of the plan's SQLite files in its stage, with the manifest that says
 * where each belongs, and writes what restic must leave out to `excludes`. The stage is replaced
 * whole. With `keepsOwners` a snapshot gets the owner and the mode of the file it is of, which only
 * root can give it.
 */
export const stageSnapshots = (
  plan: BackupPlan,
  {
    env,
    excludes,
    keepsOwners,
  }: {
    readonly env: Env;
    readonly excludes: string;
    readonly keepsOwners: boolean;
  }
) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const tmp = `${plan.stage}.tmp`;
    yield* fs
      .remove(tmp, { recursive: true, force: true })
      .pipe(Effect.mapError(fsFailed));
    yield* fs
      .makeDirectory(tmp, { recursive: true })
      .pipe(Effect.mapError(fsFailed));

    for (const snapshot of plan.snapshots) {
      const dest = yield* snapshotInto(tmp, snapshot, env);

      if (keepsOwners) {
        yield* sameOwner(snapshot.live, dest);
      }
    }

    yield* fs
      .writeFileString(
        path.join(tmp, MANIFEST),
        `${JSON.stringify(manifestOf(plan), null, 2)}\n`
      )
      .pipe(Effect.mapError(fsFailed));
    yield* fs
      .remove(plan.stage, { recursive: true, force: true })
      .pipe(Effect.mapError(fsFailed));
    yield* fs.rename(tmp, plan.stage).pipe(Effect.mapError(fsFailed));
    yield* fs
      .writeFileString(excludes, excludeFile(plan))
      .pipe(Effect.mapError(fsFailed));
  });

/** Fails unless `ran`, which is how `argv` went, went well. */
export const mustHaveRun = (argv: readonly string[], ran: Ran) =>
  ran.code === 0
    ? Effect.void
    : Effect.fail(
        new BackupFailed({
          message: `${argv.slice(0, 2).join(" ")} exited with ${ran.code}`,
          hint: ran.stderr.trim() || undefined,
        })
      );

const LOCKED_EXIT_SINCE_RESTIC_0_17 = 11;

const LOCKED = "already locked";

/** Whether restic gave up because another one holds the repository's lock. */
export const isLockedOut = ({ code, stderr }: Ran) =>
  code === LOCKED_EXIT_SINCE_RESTIC_0_17 ||
  (code !== 0 && stderr.includes(LOCKED));

/** How often restic is run again while another machine holds the repository's lock. */
export const LOCK_LOOK_MS = 30_000;

/** How long that goes on for before it counts as a failure. */
export const LOCK_WAIT_MS = 30 * 60_000;

const PRUNE_WAIT_MS = 5 * 60_000;

const dropStaleResticLocks = ({ env }: Pick<Repository, "env">) =>
  Effect.gen(function* () {
    const host = yield* Host;
    yield* host.run(["restic", "unlock"], { env });
  });

/**
 * How `run`, a restic on `repository`, went once no other held the repository's lock, or the last
 * time it was tried in `waitMs`. Restic learned to wait by itself in 0.16, which is newer than what
 * Debian 12 has.
 */
export const onceUnlocked = <E, R>(
  repository: Pick<Repository, "env">,
  run: Effect.Effect<Ran, E, R>,
  waitMs = LOCK_WAIT_MS
) => {
  const again: (left: number) => Effect.Effect<Ran, E, R | Host> = (left) =>
    Effect.flatMap(run, (ran) =>
      isLockedOut(ran) && left > 0
        ? Effect.sleep(LOCK_LOOK_MS).pipe(
            Effect.andThen(dropStaleResticLocks(repository)),
            Effect.andThen(again(left - LOCK_LOOK_MS))
          )
        : Effect.succeed(ran)
    );

  return again(waitMs);
};

/** Runs restic on `repository`, waiting for its lock, and fails when it does. */
export const restic = (
  { env, shows }: Pick<Repository, "env" | "shows">,
  argv: readonly string[]
) =>
  Effect.gen(function* () {
    const host = yield* Host;
    const out = yield* Output;

    const ran = yield* onceUnlocked(
      { env },
      host.run(argv, { env, inherit: shows ? "stdout" : false })
    );

    yield* mustHaveRun(argv, ran);

    if (shows && ran.stderr.trim() !== "") {
      yield* out.log(ran.stderr.trimEnd());
    }
  });

const NO_REPOSITORY = "Is there a repository at the following location?";

const NO_REPOSITORY_EXIT_SINCE_RESTIC_0_17 = 10;

/** Leaves a repository there to back up to, without the lock of a restic that was killed. */
export const ensureRepository = (repository: Repository) =>
  Effect.gen(function* () {
    const { env } = repository;
    const host = yield* Host;
    const out = yield* Output;
    yield* dropStaleResticLocks(repository);
    const probe = yield* host.run(["restic", "cat", "config"], { env });

    if (probe.code === 0) {
      return;
    }

    if (
      probe.code !== NO_REPOSITORY_EXIT_SINCE_RESTIC_0_17 &&
      !probe.stderr.includes(NO_REPOSITORY)
    ) {
      return yield* new BackupFailed({
        message: `restic cannot open the repository (exit ${probe.code})`,
        hint: probe.stderr.trim() || undefined,
      });
    }

    yield* out.log("restic: creating the repository");
    yield* restic(repository, ["restic", "init"]);
  });

/**
 * Prunes the repository's snapshots of this backup down to those worth keeping. The backup is made
 * by then, so one that finds the repository locked by another machine leaves it to the next run.
 * With `within`, such as `2d`, it also keeps every one made in that while.
 */
export const forgetOld = (repository: Repository, within?: string) =>
  Effect.gen(function* () {
    const host = yield* Host;
    const out = yield* Output;
    const { env, shows } = repository;
    const argv = forgetArgs(repository, within);

    const ran = yield* onceUnlocked(
      repository,
      host.run(argv, { env, inherit: shows ? "stdout" : false }),
      PRUNE_WAIT_MS
    );

    if (isLockedOut(ran)) {
      return yield* out.warn(
        "another machine uses the repository, so old backups go after the next one"
      );
    }

    yield* mustHaveRun(argv, ran);
  });

const readManifest = (stage: string) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;

    const text = yield* fs
      .readFileString(path.join(stage, MANIFEST))
      .pipe(Effect.option);

    if (Option.isNone(text)) {
      return Option.none<readonly ManifestEntry[]>();
    }

    return Option.some(
      yield* Schema.decodeUnknownEffect(Schema.fromJsonString(Manifest))(
        text.value
      ).pipe(
        Effect.mapError(
          () =>
            new BackupFailed({
              message: `${path.join(stage, MANIFEST)} is not a backup manifest`,
            })
        )
      )
    );
  });

/**
 * Checks the repository, restores the SQLite snapshots of the latest backup into a folder in `dir`,
 * which goes again, and opens each one its manifest names. `opening` runs sqlite3 on a file in that folder.
 */
export const verifyLatest = <R>(
  repository: Repository,
  {
    dir,
    opening,
    stage,
  }: {
    readonly dir: string;
    readonly stage: string;
    readonly opening: (
      argv: readonly string[],
      target: string
    ) => Effect.Effect<Ran, BackupFailed, R>;
  }
) =>
  Effect.gen(function* () {
    const out = yield* Output;
    const fs = yield* FileSystem.FileSystem;
    yield* dropStaleResticLocks(repository);
    yield* restic(repository, ["restic", "check"]);

    const target = yield* fs
      .makeTempDirectory({ directory: dir, prefix: "verify-" })
      .pipe(Effect.mapError(fsFailed));

    yield* Effect.gen(function* () {
      yield* restic(
        repository,
        restoreArgs(repository, "latest", target, stage)
      );

      const restored = (yield* walk(target)).filter(
        (file) => file !== path.join(target, stage, MANIFEST)
      );

      const listed = Option.getOrElse(
        yield* readManifest(path.join(target, stage)),
        () => []
      );

      const lost = listed.find(
        (entry) =>
          !restored.includes(path.join(target, stage, stagedEntry(entry)))
      );

      if (lost !== undefined) {
        return yield* new BackupFailed({
          message: `the latest snapshot lacks ${path.join(lost.path, lost.relative)}`,
          hint: "an exclude pattern leaves its copy out, so a restore would fail",
        });
      }

      if (restored.length === 0) {
        yield* out.note(
          "the latest snapshot holds no sqlite file, so only restic check ran"
        );

        return yield* out.success(
          "verify ok: the repository passed restic check"
        );
      }

      for (const db of restored) {
        const checked = yield* opening(quickCheckArgs(db), target);

        if (checked.stdout.trim() !== "ok") {
          return yield* new BackupFailed({
            message: `restored ${db} failed quick_check`,
            hint: checked.stdout.trim() || checked.stderr.trim() || undefined,
          });
        }
      }

      yield* out.success(
        `verify ok: ${plural(restored.length, "sqlite file")} restored and readable`
      );
    }).pipe(
      Effect.ensuring(
        fs.remove(target, { recursive: true, force: true }).pipe(Effect.ignore)
      )
    );
  });

/** The snapshots in a restored stage: where each belongs, and the folders nothing says that of. */
export interface Staged {
  readonly entries: readonly ManifestEntry[];
  readonly unknown: readonly string[];
}

const NOTHING_STAGED: Staged = { entries: [], unknown: [] };

const realOrAbove: (
  dir: string
) => Effect.Effect<string, never, FileSystem.FileSystem> = (dir) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const real = yield* fs.realPath(dir).pipe(Effect.option);

    return Option.isSome(real) || path.dirname(dir) === dir
      ? Option.getOrElse(real, () => dir)
      : yield* realOrAbove(path.dirname(dir));
  });

const mustStayIn = (target: AbsolutePath, dir: string) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const root = yield* fs.realPath(target).pipe(Effect.mapError(fsFailed));

    if (!isUnderRoot(yield* realOrAbove(dir), AbsolutePath.make(root))) {
      return yield* new BackupFailed({
        message: `${dir} leads outside ${target}`,
        hint: "a symlink inside the restored files points elsewhere",
      });
    }
  });

const place = (
  target: AbsolutePath,
  stage: AbsolutePath,
  entries: readonly ManifestEntry[],
  keepsOwners: boolean
) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;

    const placed = entries.map((entry) => ({
      entry,
      from: path.join(stage, stagedEntry(entry)),
      to: path.join(target, entry.path, entry.relative),
    }));

    for (const { entry, from, to } of placed) {
      if (
        !isUnderRoot(to, target) ||
        !isUnderRoot(from, stage) ||
        to === target
      ) {
        return yield* new BackupFailed({
          message: `${entry.source}: ${entry.path} ${entry.relative} points outside ${target}`,
        });
      }

      yield* mustStayIn(target, path.dirname(to));
      yield* Effect.forEach(
        sidecars(to),
        (file) => fs.remove(file, { force: true }),
        {
          discard: true,
        }
      ).pipe(Effect.mapError(fsFailed));
    }

    for (const { from, to } of placed) {
      yield* mustStayIn(stage, from);
      yield* mustStayIn(target, path.dirname(to));
      yield* fs
        .makeDirectory(path.dirname(to), { recursive: true })
        .pipe(Effect.mapError(fsFailed));
      yield* fs.copyFile(from, to).pipe(Effect.mapError(fsFailed));

      if (keepsOwners) {
        yield* sameOwner(from, to);
      }
    }
  });

/** Refuses a file or folder that belongs to another user than the one this runs as. */
export const mustBeOwn = (file: string) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;

    const owner = Option.flatMap(
      yield* fs.stat(file).pipe(Effect.option),
      ({ uid }) => uid
    );

    if (Option.exists(owner, (uid) => uid !== process.getuid?.())) {
      return yield* new BackupFailed({
        message: `${file} belongs to another user`,
      });
    }
  });

/** Refuses what is not a restic snapshot id, so none reaches restic as a flag. */
export const mustNameSnapshot = (snapshot: string) =>
  Result.isFailure(Schema.decodeUnknownResult(SnapshotId)(snapshot))
    ? Effect.fail(
        new BackupFailed({
          message: `${snapshot} is not a snapshot id`,
          hint: "use an id from `restic snapshots`, or latest",
        })
      )
    : Effect.void;

/**
 * Leaves an empty folder at `target`, where there is none or an empty one now. With `mode` it gets
 * that, and must be this user's own.
 */
export const newFolder = (target: string, mode?: number) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;

    if (mode !== undefined) {
      yield* mustBeOwn(target);
    }

    const existing = yield* fs
      .readDirectory(target)
      .pipe(Effect.orElseSucceed(() => []));

    if (existing.length > 0) {
      return yield* new BackupFailed({
        message: `${target} is not empty`,
        hint: "restore into a new or empty folder, then move what you need into place",
      });
    }

    yield* fs
      .makeDirectory(target, { recursive: true })
      .pipe(Effect.mapError(fsFailed));

    if (mode !== undefined) {
      yield* fs.chmod(target, mode).pipe(Effect.mapError(fsFailed));
    }
  });

/**
 * Restores `snapshot` into the folder `into`, which must be new or empty and gets `mode`, and puts
 * each SQLite snapshot back at its live path inside it. `unlisted` says what a stage without a
 * manifest holds. Nothing outside the folder is written, whatever the snapshot holds.
 */
export const restoreInto = <R>(
  repository: Repository,
  {
    into,
    keepsOwners,
    mode,
    snapshot,
    stage: live,
    unlisted,
  }: {
    readonly into: string;
    readonly snapshot: string;
    /** Where the backup staged its SQLite snapshots. */
    readonly stage: string;
    readonly keepsOwners: boolean;
    /** The mode of the folder, which must then be this user's own, or undefined for the usual one. */
    readonly mode?: number;
    readonly unlisted: (
      target: AbsolutePath,
      stage: AbsolutePath
    ) => Effect.Effect<Staged, BackupFailed, R>;
  }
) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const out = yield* Output;
    const target = absolutePath(into);

    yield* newFolder(target, mode);
    yield* restic(repository, restoreArgs(repository, snapshot, target));
    const stage = absolutePath(path.join(target, live));
    yield* mustStayIn(target, stage);

    const isStaged = yield* fs.exists(stage).pipe(Effect.mapError(fsFailed));

    const manifest = isStaged
      ? yield* readManifest(stage)
      : Option.none<readonly ManifestEntry[]>();

    const { entries, unknown } = yield* Option.match(manifest, {
      onNone: () =>
        isStaged ? unlisted(target, stage) : Effect.succeed(NOTHING_STAGED),
      onSome: (listed) =>
        Effect.succeed<Staged>({ entries: listed, unknown: [] }),
    });

    yield* place(target, stage, entries, keepsOwners);

    if (unknown.length === 0) {
      yield* fs
        .remove(stage, { recursive: true, force: true })
        .pipe(Effect.mapError(fsFailed));
    }

    yield* out.success(
      `restored ${snapshot} into ${target} and put back ${plural(entries.length, "sqlite snapshot")}`
    );

    return { entries, target };
  });
