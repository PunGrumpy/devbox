import { randomBytes } from "node:crypto";
import { closeSync, openSync, readSync } from "node:fs";
import path from "node:path";

import {
  backupPaths,
  namesRepository,
  parseEnv,
  recordBackup,
} from "@devbox/machine/backup.ts";
import { MachineFile, machineFile } from "@devbox/machine/config.ts";
import { Host, TIMED_OUT } from "@devbox/machine/host.ts";
import { Locations } from "@devbox/machine/locations.ts";
import { Output, plural } from "@devbox/machine/output.ts";
import {
  AbsolutePath,
  absolutePath,
  isUnderRoot,
} from "@devbox/machine/paths.ts";
import {
  Cause,
  DateTime,
  Effect,
  Exit,
  FileSystem,
  Option,
  Result,
  Schema,
} from "effect";

import { ensureConfig } from "./config.ts";
import { excludedBy } from "./exclude.ts";
import type { Excluded } from "./exclude.ts";
import {
  backupArgs,
  BACKUP_TIMEOUT_MS,
  entriesFromStage,
  excludeFile,
  forgetArgs,
  hasSqliteHeader,
  Manifest,
  MANIFEST,
  manifestOf,
  parseSources,
  quickCheckArgs,
  restoreArgs,
  sidecars,
  snapshotOf,
  SnapshotId,
  sqliteBackupArgs,
  SQLITE_HEADER,
  stagedEntry,
  vacuumIntoArgs,
} from "./model.ts";
import type {
  BackupPlan,
  ManifestEntry,
  Source,
  SqliteSnapshot,
} from "./model.ts";

export class BackupFailed extends Schema.TaggedError<BackupFailed>()(
  "BackupFailed",
  {
    message: Schema.String,
    hint: Schema.optional(Schema.String),
  }
) {}

/** A backup that never began: another holds the lock, or no repository is set up to back up to. */
export class BackupRefused extends Schema.TaggedError<BackupRefused>()(
  "BackupRefused",
  {
    message: Schema.String,
    hint: Schema.optional(Schema.String),
  }
) {}

const fsFailed = (error: { readonly message: string }) =>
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
  Effect.sync(() => hasSqliteHeader(headerOf(file))).pipe(
    Effect.orElseSucceed(() => false)
  );

const walk: (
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

const tools = (needed: readonly string[]) =>
  Effect.gen(function* () {
    const host = yield* Host;

    const missing = yield* Effect.filter(needed, (name) =>
      Effect.map(host.which(name), (found) => !found)
    );

    if (missing.length > 0) {
      return yield* new BackupFailed({
        message: `${missing.join(" and ")} ${missing.length === 1 ? "is" : "are"} not installed`,
        hint: "run `devbox up` with passwordless sudo to install them with apt, or install them yourself",
      });
    }
  });

const prepareConfig = Effect.gen(function* () {
  const { home } = yield* Locations;
  const out = yield* Output;

  for (const created of yield* ensureConfig(home).pipe(
    Effect.mapError(fsFailed)
  )) {
    yield* out.note(`created ${created}`);
  }

  return { home, paths: backupPaths(home) };
});

const dataDir = (home: string) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;

    const text = yield* fs
      .readFileString(machineFile(home))
      .pipe(Effect.option);

    return Option.match(
      Option.flatMap(
        text,
        Schema.decodeUnknownOption(Schema.fromJsonString(MachineFile))
      ),
      {
        onNone: () => home,
        onSome: (machine) => machine.data,
      }
    );
  });

const session = (needed: readonly string[]) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const machine = yield* Host;
    const { home, paths } = yield* prepareConfig;

    const text = yield* fs
      .readFileString(paths.env)
      .pipe(Effect.mapError(fsFailed));

    const { values, invalid } = parseEnv(text);

    if (invalid.length > 0) {
      return yield* new BackupFailed({
        message: `${paths.env} line ${invalid.join(", ")} is not NAME=value`,
      });
    }

    if (!namesRepository({ values })) {
      return yield* new BackupRefused({
        message: `RESTIC_REPOSITORY is not set in ${paths.env}`,
        hint: "fill in the restic and R2 variables there, then run again",
      });
    }

    yield* tools(needed);
    yield* fs
      .makeDirectory(paths.state, { recursive: true })
      .pipe(Effect.mapError(fsFailed));
    const named = values.RESTIC_HOST;
    const host = named === undefined || named === "" ? machine.hostname : named;

    return {
      home,
      paths,
      host,
      env: { ...values, RESTIC_HOST: host, DEVBOX_DATA: yield* dataDir(home) },
    };
  });

const LOCK_GRACE_MS = 10_000;

const LOCK_TRIES = 10;

const isDevbox = (arg: string, self: readonly string[]) =>
  ["devbox", "cli.ts", path.basename(self.at(-1) ?? "")].includes(
    path.basename(arg)
  );

const takesLock = (argv: readonly string[], self: readonly string[]) => {
  const at = argv.indexOf("backup");

  const asked = argv
    .slice(at + 1)
    .find((arg) => ["run", "verify", "restore", "sources"].includes(arg));

  return (
    argv.slice(0, Math.max(at, 0)).some((arg) => isDevbox(arg, self)) &&
    (asked === "run" || asked === "verify")
  );
};

const isYoung = (at: Date) =>
  Math.abs(Date.now() - at.getTime()) < LOCK_GRACE_MS;

const refuseIfRunning = (pid: number) =>
  Effect.gen(function* () {
    const host = yield* Host;

    const running = (yield* host.processes).some(
      (proc) =>
        proc.pid === pid && pid !== host.pid && takesLock(proc.argv, host.self)
    );

    if (running) {
      return yield* new BackupRefused({
        message: `another devbox backup is running (pid ${pid})`,
      });
    }
  });

const clearLockFile = (lock: string, written: Option.Option<Date>) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;

    const text = (yield* fs
      .readFileString(lock)
      .pipe(Effect.orElseSucceed(() => ""))).trim();

    if (/^\d+$/u.test(text)) {
      yield* refuseIfRunning(Number(text));
    } else if (Option.exists(written, isYoung)) {
      return yield* new BackupRefused({
        message: "another devbox backup is starting",
      });
    }

    // WARNING: keep this without `recursive`: it must fail when another run's lock, a folder, took the file's place.
    yield* fs.remove(lock, { force: true }).pipe(Effect.ignore);
  });

const clearLockFolder = (lock: string) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;

    const holders = yield* fs
      .readDirectory(lock)
      .pipe(Effect.orElseSucceed(() => []));

    for (const holder of holders) {
      yield* refuseIfRunning(Number(holder.split("-")[0]));
      yield* fs
        .remove(path.join(lock, holder), { recursive: true, force: true })
        .pipe(Effect.ignore);
    }
  });

// WARNING: a holder names its entry with a random word, so emptying a stale lock by that name never takes the lock of a run that got there first; never remove the folder itself.
const withLock = <A, E, R>(lock: string, work: Effect.Effect<A, E, R>) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const host = yield* Host;
    const holder = `${host.pid}-${randomBytes(8).toString("hex")}`;
    const own = `${lock}.${holder}`;

    const take: (
      tries: number
    ) => Effect.Effect<
      void,
      BackupFailed | BackupRefused,
      FileSystem.FileSystem | Host
    > = (tries) =>
      fs.rename(own, lock).pipe(
        Effect.catch((error) =>
          Effect.gen(function* () {
            if (tries === 0) {
              return yield* fsFailed(error);
            }

            const info = yield* fs.stat(lock).pipe(Effect.option);

            if (Option.isSome(info)) {
              yield* info.value.type === "Directory"
                ? clearLockFolder(lock)
                : clearLockFile(lock, info.value.mtime);
            }

            yield* take(tries - 1);
          })
        )
      );

    const discard = fs
      .remove(own, { recursive: true, force: true })
      .pipe(Effect.ignore);

    const acquire = fs
      .makeDirectory(path.join(own, holder), { recursive: true })
      .pipe(
        Effect.mapError(fsFailed),
        Effect.andThen(take(LOCK_TRIES)),
        Effect.onError(() => discard)
      );

    return yield* Effect.acquireUseRelease(
      acquire,
      () => work,
      () => fs.rename(lock, own).pipe(Effect.andThen(discard), Effect.ignore)
    );
  });

export const resolveSources = (sources: readonly Source[]) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const out = yield* Output;
    const present: Source[] = [];

    for (const source of sources) {
      const real = yield* fs.realPath(source.path).pipe(Effect.option);

      if (Option.isSome(real)) {
        present.push({
          name: source.name,
          path: AbsolutePath.make(real.value),
        });
      } else {
        yield* out.log(`skip ${source.name}: ${source.path} not found`);
      }
    }

    return present;
  });

const readSources = Effect.gen(function* () {
  const { home } = yield* Locations;
  const fs = yield* FileSystem.FileSystem;
  const paths = backupPaths(home);

  const text = yield* fs
    .readFileString(paths.sources)
    .pipe(Effect.mapError(fsFailed));

  const { sources, issues } = parseSources(text, home, yield* dataDir(home));

  if (issues.length > 0) {
    return yield* new BackupFailed({
      message: `${paths.sources} has ${plural(issues.length, "line")} that cannot be read`,
      hint: issues
        .map((issue) => `line ${issue.line}: ${issue.why}`)
        .join("\n"),
    });
  }

  return sources;
});

export const loadSources = Effect.flatMap(readSources, resolveSources);

const discover = (
  stage: AbsolutePath,
  sources: readonly Source[],
  excluded: Excluded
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

    return { stage, sources, snapshots } satisfies BackupPlan;
  });

const must = (
  argv: readonly string[],
  env: Readonly<Record<string, string>>,
  options: { readonly inherit?: boolean } = {}
) =>
  Effect.gen(function* () {
    const host = yield* Host;
    const ran = yield* host.run(argv, { env, ...options });

    if (ran.code !== 0) {
      return yield* new BackupFailed({
        message: `${argv.slice(0, 2).join(" ")} exited with ${ran.code}`,
        hint: ran.stderr.trim() || undefined,
      });
    }

    return ran;
  });

const stageSnapshots = (
  plan: BackupPlan,
  env: Readonly<Record<string, string>>
) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const host = yield* Host;
    const out = yield* Output;
    const tmp = `${plan.stage}.tmp`;
    yield* fs
      .remove(tmp, { recursive: true, force: true })
      .pipe(Effect.mapError(fsFailed));
    yield* fs
      .makeDirectory(tmp, { recursive: true })
      .pipe(Effect.mapError(fsFailed));

    for (const snapshot of plan.snapshots) {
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
  });

const NO_REPOSITORY = "Is there a repository at the following location?";

const NO_REPOSITORY_EXIT_SINCE_RESTIC_0_17 = 10;

const dropStaleResticLocks = (env: Readonly<Record<string, string>>) =>
  Effect.gen(function* () {
    const host = yield* Host;
    yield* host.run(["restic", "unlock"], { env });
  });

const ensureRepository = (env: Readonly<Record<string, string>>) =>
  Effect.gen(function* () {
    const host = yield* Host;
    const out = yield* Output;
    yield* dropStaleResticLocks(env);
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
    yield* must(["restic", "init"], env, { inherit: true });
  });

const neverEnded = (cause: Cause.Cause<BackupFailed | BackupRefused>) =>
  Cause.hasInterrupts(cause) ||
  Option.exists(
    Cause.findErrorOption(cause),
    (error) => error instanceof BackupRefused
  );

const recorded = <A, R>(
  run: Effect.Effect<A, BackupFailed | BackupRefused, R>
) =>
  Effect.onExit(run, (exit) =>
    Effect.gen(function* () {
      if (Exit.isFailure(exit) && neverEnded(exit.cause)) {
        return;
      }

      const { home } = yield* Locations;
      const out = yield* Output;
      const at = DateTime.formatIso(yield* DateTime.now);

      yield* recordBackup(home, Exit.isSuccess(exit), at).pipe(
        Effect.catch((error) =>
          out.warn(
            `the hub will not hear how this backup went: ${error.message}`
          )
        )
      );
    })
  );

const backUp = Effect.gen(function* () {
  const out = yield* Output;
  const fs = yield* FileSystem.FileSystem;

  const {
    home,
    paths,
    env,
    host: resticHost,
  } = yield* session(["restic", "sqlite3"]);

  yield* withLock(
    paths.lock,
    Effect.gen(function* () {
      const sources = yield* loadSources;

      if (sources.length === 0) {
        return yield* new BackupFailed({
          message: `no source in ${paths.sources} exists`,
        });
      }

      const excludes = yield* fs
        .readFileString(paths.excludes)
        .pipe(Effect.mapError(fsFailed));

      const named = excludedBy(excludes, {
        ...process.env,
        HOME: home,
        ...env,
      });

      const own = AbsolutePath.make(
        yield* fs.realPath(paths.state).pipe(Effect.mapError(fsFailed))
      );

      const excluded: Excluded = (file) =>
        isUnderRoot(file, own) || named(file);

      const plan = yield* discover(paths.stage, sources, excluded);
      yield* stageSnapshots(plan, env);
      yield* fs
        .writeFileString(paths.generatedExcludes, excludeFile(plan))
        .pipe(Effect.mapError(fsFailed));
      yield* out.log(`sqlite snapshots: ${plan.snapshots.length}`);
      yield* ensureRepository(env);
      yield* must(
        backupArgs(plan, {
          generated: paths.generatedExcludes,
          user: paths.excludes,
        }),
        env,
        { inherit: true }
      );
      yield* must(forgetArgs(resticHost), env, { inherit: true });
      yield* out.success(
        `backed up ${plural(plan.sources.length, "source")} and ${plural(plan.snapshots.length, "sqlite snapshot")}`
      );
    })
  );
});

export const runBackup = recorded(backUp);

export const verifyBackup = Effect.gen(function* () {
  const out = yield* Output;
  const fs = yield* FileSystem.FileSystem;
  const host = yield* Host;

  const {
    paths,
    env,
    host: resticHost,
  } = yield* session(["restic", "sqlite3"]);

  yield* withLock(
    paths.lock,
    Effect.gen(function* () {
      yield* dropStaleResticLocks(env);
      yield* must(["restic", "check"], env, { inherit: true });

      const target = yield* fs
        .makeTempDirectory({ directory: paths.state, prefix: "verify-" })
        .pipe(Effect.mapError(fsFailed));

      yield* Effect.gen(function* () {
        yield* must(
          restoreArgs(resticHost, "latest", target, paths.stage),
          env,
          {
            inherit: true,
          }
        );

        const restored = (yield* walk(target)).filter(
          (file) => file !== path.join(target, paths.stage, MANIFEST)
        );

        if (restored.length === 0) {
          yield* out.note(
            "the latest snapshot holds no sqlite file, so only restic check ran"
          );

          return yield* out.success(
            "verify ok: the repository passed restic check"
          );
        }

        for (const db of restored) {
          const checked = yield* host.run(quickCheckArgs(db), { env });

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
          fs
            .remove(target, { recursive: true, force: true })
            .pipe(Effect.ignore)
        )
      );
    })
  );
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

const entriesOf = (target: string, stage: string) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const out = yield* Output;

    if (!(yield* fs.exists(stage).pipe(Effect.mapError(fsFailed)))) {
      return { entries: [], unknown: [] };
    }

    const manifest = yield* readManifest(stage);

    if (Option.isSome(manifest)) {
      return { entries: manifest.value, unknown: [] };
    }

    yield* out.note(
      `${MANIFEST} is missing from the snapshot, so the sources file maps the names`
    );
    const sources = yield* readSources;
    const directories = new Set<string>();

    for (const source of sources) {
      const info = yield* fs
        .stat(path.join(target, source.path))
        .pipe(Effect.option);

      if (Option.exists(info, (found) => found.type === "Directory")) {
        directories.add(source.name);
      }
    }

    const staged = (yield* walk(stage)).map((file) =>
      path.relative(stage, file)
    );

    const { entries, unknown } = entriesFromStage(staged, sources, (source) =>
      directories.has(source.name)
    );

    for (const name of unknown) {
      yield* out.warn(
        `no source named ${name} in the sources file, so its snapshots stay in ${stage}`
      );
    }

    return { entries, unknown };
  });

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
  entries: readonly ManifestEntry[]
) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;

    for (const entry of entries) {
      const from = path.join(stage, stagedEntry(entry));
      const to = path.join(target, entry.path, entry.relative);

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
      yield* fs
        .makeDirectory(path.dirname(to), { recursive: true })
        .pipe(Effect.mapError(fsFailed));

      yield* Effect.forEach(
        sidecars(to),
        (file) => fs.remove(file, { force: true }),
        {
          discard: true,
        }
      ).pipe(Effect.mapError(fsFailed));
      yield* fs.copyFile(from, to).pipe(Effect.mapError(fsFailed));
    }
  });

export const restoreBackup = (targetDir: string, snapshot: string) =>
  Effect.gen(function* () {
    const out = yield* Output;
    const fs = yield* FileSystem.FileSystem;

    if (Result.isFailure(Schema.decodeUnknownResult(SnapshotId)(snapshot))) {
      return yield* new BackupFailed({
        message: `${snapshot} is not a snapshot id`,
        hint: "use an id from `restic snapshots`, or latest",
      });
    }

    const { paths, env, host } = yield* session(["restic"]);
    const target = absolutePath(targetDir);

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
    yield* must(restoreArgs(host, snapshot, target), env, { inherit: true });
    const stage = absolutePath(path.join(target, paths.stage));
    yield* mustStayIn(target, stage);
    const { entries, unknown } = yield* entriesOf(target, stage);
    yield* place(target, stage, entries);

    if (unknown.length === 0) {
      yield* fs
        .remove(stage, { recursive: true, force: true })
        .pipe(Effect.mapError(fsFailed));
    }

    const sources = yield* readSources.pipe(Effect.orElseSucceed(() => []));
    const roots = new Set([...entries, ...sources].map((item) => item.path));
    yield* out.success(
      `restored ${snapshot} into ${target} and put back ${plural(entries.length, "sqlite snapshot")}`
    );
    yield* out.log("Stop the agents, then move what you need into place:");

    for (const root of roots) {
      if (
        yield* fs
          .exists(path.join(target, root))
          .pipe(Effect.orElseSucceed(() => false))
      ) {
        yield* out.log(`  ${path.join(target, root)} -> ${root}`);
      }
    }

    yield* out.log(
      "Delete any -wal or -shm file next to a database you replace."
    );
    yield* out.log(`Nothing outside ${target} was changed.`);
  });

export const listSources = Effect.gen(function* () {
  const out = yield* Output;
  yield* prepareConfig;

  for (const source of yield* loadSources) {
    yield* out.stdout(`${source.name}\t${source.path}\n`);
  }
});
