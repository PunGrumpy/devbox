import { randomBytes } from "node:crypto";
import path from "node:path";

import {
  backupNotes,
  noteFailed,
  noteTaken,
} from "@devbox/daemon/backup-here.ts";
import { whyWithoutPaths } from "@devbox/daemon/backup-why.ts";
import {
  backupArgs,
  excludeLine,
  MANIFEST,
  sizeArgs,
  SnapshotId,
  snapshotsArgs,
} from "@devbox/machine/backup-plan.ts";
import type { Source } from "@devbox/machine/backup-plan.ts";
import {
  BackupFailed,
  discover,
  ensureRepository,
  forgetOld,
  fsFailed,
  mustNameSnapshot,
  restic,
  restoreInto,
  stageSnapshots,
  verifyLatest,
  walk,
} from "@devbox/machine/backup-run.ts";
import type { Excluded, Repository } from "@devbox/machine/backup-run.ts";
import {
  backupPaths,
  namesRepository,
  parseEnv,
  recordRun,
} from "@devbox/machine/backup.ts";
import { Host } from "@devbox/machine/host.ts";
import { Locations } from "@devbox/machine/locations.ts";
import { Output, plural } from "@devbox/machine/output.ts";
import { AbsolutePath, exists, isUnderRoot } from "@devbox/machine/paths.ts";
import { NonNegative } from "@devbox/machine/vitals.ts";
import {
  Cause,
  DateTime,
  Effect,
  Exit,
  FileSystem,
  Option,
  Schema,
} from "effect";

import { claudeCaches, claudeSources, foldersOf } from "./claude.ts";
import { ensureConfig } from "./config.ts";
import { excludedBy } from "./exclude.ts";
import { entriesFromStage, parseSources, RESTIC_TAG } from "./model.ts";

/** A backup that never began: another holds the lock, or no repository is set up to back up to. */
export class BackupRefused extends Schema.TaggedError<BackupRefused>()(
  "BackupRefused",
  {
    message: Schema.String,
    hint: Schema.optional(Schema.String),
  }
) {}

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

    const { data } = yield* foldersOf(home);
    yield* tools(needed);
    yield* fs
      .makeDirectory(paths.state, { recursive: true })
      .pipe(Effect.mapError(fsFailed));
    const named = values.RESTIC_HOST;
    const host = named === undefined || named === "" ? machine.hostname : named;

    const env = {
      ...values,
      RESTIC_HOST: host,
      DEVBOX_DATA: data,
    };

    return {
      env,
      home,
      paths,
      repository: {
        env,
        host,
        shows: true,
        tag: RESTIC_TAG,
      } satisfies Repository,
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

  const { data } = yield* foldersOf(home);
  const { sources, issues } = parseSources(text, home, data);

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

/** Claude homes are looked up each time, since T3 Code gets new ones after the sources file is written. */
export const loadSources = Effect.gen(function* () {
  const { home } = yield* Locations;
  const sources = yield* Effect.flatMap(readSources, resolveSources);
  const { homes, unread } = yield* claudeSources(home);
  const found = yield* resolveSources(homes);

  for (const claude of found) {
    if (!sources.some((source) => isUnderRoot(claude.path, source.path))) {
      sources.push(claude);
    }
  }

  return { sources, unread, caches: claudeCaches(found) };
});

const Listed = Schema.fromJsonString(
  Schema.NullOr(
    Schema.Array(
      Schema.Struct({
        short_id: SnapshotId,
        time: Schema.String,
        summary: Schema.optional(
          Schema.Struct({ total_bytes_processed: Schema.optional(NonNegative) })
        ),
      })
    )
  )
);

const Stats = Schema.fromJsonString(Schema.Struct({ total_size: NonNegative }));

const LIST_MS = 2 * 60_000;

const newestSnapshots = (home: string, repository: Repository) =>
  Effect.gen(function* () {
    const host = yield* Host;
    const { snapshots: before } = yield* backupNotes(home);

    const ask = (argv: readonly string[]) =>
      Effect.map(
        host.run(argv, { env: repository.env, timeoutMs: LIST_MS }),
        ({ stdout }) => stdout
      );

    const listed = Option.flatMap(
      Schema.decodeUnknownOption(Listed)(yield* ask(snapshotsArgs(repository))),
      Option.fromNullishOr
    );

    if (Option.isNone(listed)) {
      return before;
    }

    const newest = listed.value
      .filter(({ time }) => !Number.isNaN(Date.parse(time)))
      .map(({ short_id: id, summary, time }) => ({
        id,
        at: new Date(time).toISOString(),
        bytes:
          summary?.total_bytes_processed ??
          before.find((each) => each.id === id)?.bytes ??
          null,
      }))
      .toSorted((a, b) => b.at.localeCompare(a.at));

    const [first, ...older] = newest;

    if (first === undefined || first.bytes !== null) {
      return newest;
    }

    const stats = Schema.decodeUnknownOption(Stats)(
      yield* ask(sizeArgs(first.id))
    );

    return [
      {
        ...first,
        bytes: Option.getOrNull(
          Option.map(stats, ({ total_size: size }) => size)
        ),
      },
      ...older,
    ];
  });

const neverEnded = (cause: Cause.Cause<BackupFailed | BackupRefused>) =>
  Cause.hasInterrupts(cause) ||
  Option.exists(
    Cause.findErrorOption(cause),
    (error) => error instanceof BackupRefused
  );

const envHere = (home: string) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;

    const text = yield* fs
      .readFileString(backupPaths(home).env)
      .pipe(Effect.orElseSucceed(() => ""));

    return parseEnv(text).values;
  });

const whyIn = (
  cause: Cause.Cause<BackupFailed | BackupRefused>,
  env: Readonly<Record<string, string>>
) =>
  Option.match(Cause.findErrorOption(cause), {
    onNone: () => "devbox stopped before it was done",
    onSome: (error) => whyWithoutPaths(error, env),
  });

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

      if (Exit.isFailure(exit)) {
        const env = yield* envHere(home);
        yield* noteFailed(home, whyIn(exit.cause, env)).pipe(Effect.ignore);
      }

      const at = DateTime.formatIso(yield* DateTime.now);

      yield* recordRun(backupPaths(home).last, Exit.isSuccess(exit), at).pipe(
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

  const { env, home, paths, repository } = yield* session([
    "restic",
    "sqlite3",
  ]);

  yield* withLock(
    paths.lock,
    Effect.gen(function* () {
      const { caches, sources, unread } = yield* loadSources;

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
        isUnderRoot(file, own) || caches.includes(file) || named(file);

      const plan = yield* discover(paths.stage, sources, excluded);
      yield* stageSnapshots(plan, {
        env,
        excludes: paths.generatedExcludes,
        keepsOwners: false,
      });

      const cacheExcludes = path.join(paths.state, "claude-excludes");
      yield* fs
        .writeFileString(
          cacheExcludes,
          caches.map((dir) => `${excludeLine(dir)}\n`).join("")
        )
        .pipe(Effect.mapError(fsFailed));
      yield* out.log(`sqlite snapshots: ${plan.snapshots.length}`);
      yield* ensureRepository(repository);
      yield* restic(
        repository,
        backupArgs(plan, repository, [
          paths.generatedExcludes,
          cacheExcludes,
          paths.excludes,
        ])
      );
      yield* forgetOld(repository);
      yield* noteTaken(
        home,
        plan.sources,
        yield* newestSnapshots(home, repository)
      ).pipe(Effect.ignore);

      if (Option.isSome(unread)) {
        return yield* new BackupFailed({
          message: `${unread.value} cannot be read, so Claude homes it names may be missing from this backup`,
          hint: "the rest was backed up. Fix that file, then run again",
        });
      }

      yield* out.success(
        `backed up ${plural(plan.sources.length, "source")} and ${plural(plan.snapshots.length, "sqlite snapshot")}`
      );
    })
  );
});

export const runBackup = recorded(backUp);

export const verifyBackup = Effect.gen(function* () {
  const host = yield* Host;
  const { env, paths, repository } = yield* session(["restic", "sqlite3"]);

  yield* withLock(
    paths.lock,
    verifyLatest(repository, {
      dir: paths.state,
      opening: (argv) => host.run(argv, { env }),
      stage: paths.stage,
    })
  );
});

const unlisted = (target: AbsolutePath, stage: AbsolutePath) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const out = yield* Output;

    yield* out.note(
      `${MANIFEST} is missing from the snapshot, so the sources file maps the names`
    );
    const { home } = yield* Locations;
    const listed = yield* readSources;
    const { homes } = yield* claudeSources(home, target);
    const sources = [...listed, ...homes];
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

export const restoreBackup = (targetDir: string, snapshot: string) =>
  Effect.gen(function* () {
    const out = yield* Output;
    yield* mustNameSnapshot(snapshot);
    const { home, paths, repository } = yield* session(["restic"]);

    const { entries, target } = yield* restoreInto(repository, {
      snapshot,
      unlisted,
      into: targetDir,
      keepsOwners: false,
      stage: paths.stage,
    });

    const sources = yield* readSources.pipe(Effect.orElseSucceed(() => []));

    const homes = yield* claudeSources(home, target).pipe(
      Effect.map((claude) => claude.homes),
      Effect.orElseSucceed(() => [])
    );

    const roots = new Set(
      [...entries, ...sources, ...homes].map((item) => item.path)
    );

    yield* out.log("Stop the agents, then move what you need into place:");

    for (const root of roots) {
      if (yield* exists(path.join(target, root))) {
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

  const { sources, unread } = yield* loadSources;

  for (const source of sources) {
    yield* out.stdout(`${source.name}\t${source.path}\n`);
  }

  if (Option.isSome(unread)) {
    yield* out.warn(
      `${unread.value} cannot be read, so Claude homes it names may be missing`
    );
  }
});
