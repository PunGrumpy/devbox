import { createHash } from "node:crypto";
import path from "node:path";

import {
  fileUnderArgs,
  forgetTheseArgs,
  partialTag,
  snapshotsArgs,
} from "@devbox/machine/backup-plan.ts";
import {
  BackupFailed,
  forgetOld,
  fsFailed,
  mustHaveRun,
  isLockedOut,
  onceUnlocked,
} from "@devbox/machine/backup-run.ts";
import type { Repository } from "@devbox/machine/backup-run.ts";
import { lastRun, recordRun } from "@devbox/machine/backup.ts";
import { Host } from "@devbox/machine/host.ts";
import type { Ran } from "@devbox/machine/host.ts";
import { lockFile } from "@devbox/machine/lock.ts";
import { Output } from "@devbox/machine/output.ts";
import type { Backup } from "@devbox/machine/vitals.ts";
import {
  Cause,
  Clock,
  Effect,
  Exit,
  FileSystem,
  Result,
  Schedule,
  Schema,
  Semaphore,
} from "effect";

import { whyOf } from "../backup-why.ts";
import { BACKED_UP, backupDir, envHere, isSetUp } from "./backup-files.ts";
import type { BackupPlaces } from "./backup-files.ts";
import { nowIso } from "./files.ts";
import { stopJail } from "./jail.ts";

const HOUR_MS = 60 * 60_000;

const DAY_MS = 24 * HOUR_MS;

const NIGHT_MS = 20.5 * HOUR_MS;

/** Over how long after the night's start every machine spreads its backups. */
export const SPREAD_MS = 30 * 60_000;

/** How often devboxd looks what is due a backup. */
export const DUE_MS = 60_000;

/** How long one upload may hold up the others. What it sent stays, so the next one goes on from there. */
export const UPLOAD_MS = 6 * HOUR_MS;

const spreadOf = (seed: string) =>
  createHash("sha256").update(seed).digest().readUInt32BE(0) % SPREAD_MS;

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
    return "another backup runs on this machine";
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

    const under = (dir: string) =>
      fs.readDirectory(dir).pipe(Effect.orElseSucceed(() => []));

    for (const kind of BACKED_UP) {
      const all = path.join(backupDir(places), kind);

      for (const each of yield* under(all)) {
        const dir = path.join(all, each);

        yield* Effect.forEach(
          (yield* under(dir)).filter(isLeft),
          (name) =>
            fs.remove(path.join(dir, name), { recursive: true, force: true }),
          { discard: true }
        ).pipe(Effect.ignore);
      }
    }
  });

/**
 * Does `run` while no other backup runs on this machine, in this devboxd or another, once what a cut
 * off one left is gone. It fails with `Held` while one does.
 */
export const alone = <A, E, R>(
  places: BackupPlaces,
  run: Effect.Effect<A, E, R>
) =>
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

/** `run`, whose failure says nothing the env file of the backups holds. */
export const hiding = <A, R>(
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

/** Does the backup `run` alone, and records in `last` how it went. One that finds another running records nothing. */
export const backingUp = <R>(
  places: BackupPlaces,
  last: string,
  run: Effect.Effect<void, BackupFailed, R>
) => alone(places, recorded(last, unlessStopping(hiding(places, run))));

const SOME_UNREAD = 3;

const SAVED = /^snapshot (?<id>[0-9a-f]+) saved$/mu;

const FILE_WAIT_MS = 60_000;

const MOST_PARTIAL = 3;

const PARTIAL_MS = 30 * DAY_MS;

const Snapshot = Schema.Struct({
  id: Schema.String,
  short_id: Schema.String,
  time: Schema.String,
  tags: Schema.optionalKey(Schema.NullOr(Schema.Array(Schema.String))),
  original: Schema.optionalKey(Schema.String),
});

/** A snapshot, as restic lists it. `original` is the id it had before it got other tags. */
export type Snapshot = typeof Snapshot.Type;

const Listed = Schema.fromJsonString(Schema.NullOr(Schema.Array(Snapshot)));

/** The snapshots in a repository that are of this backup, the oldest first. */
export const snapshotsIn = (repository: Repository) =>
  Effect.gen(function* () {
    const host = yield* Host;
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

    return listed ?? [];
  });

const dropPartial = (repository: Repository) =>
  Effect.gen(function* () {
    const host = yield* Host;
    const now = yield* Clock.currentTimeMillis;

    const partial = yield* snapshotsIn({
      ...repository,
      tag: partialTag(repository.tag),
    });

    const old = partial
      .toSorted((a, b) => Date.parse(b.time) - Date.parse(a.time))
      .filter(
        ({ time }, newer) =>
          newer >= MOST_PARTIAL || now - Date.parse(time) > PARTIAL_MS
      );

    if (old.length === 0) {
      return;
    }

    const argv = forgetTheseArgs(old.map(({ id }) => id));

    const ran = yield* onceUnlocked(
      repository,
      host.run(argv, { env: repository.env }),
      FILE_WAIT_MS
    );

    if (!isLockedOut(ran)) {
      yield* mustHaveRun(argv, ran);
    }
  });

/**
 * Prunes the repository after a backup, as `forgetOld` does, and first forgets the snapshots of it
 * that did not end well but for the newest few of the last month, so what they alone hold goes too.
 */
export const forgetAll = (repository: Repository, within?: string) =>
  Effect.andThen(dropPartial(repository), forgetOld(repository, within));

const fileUnder = (
  repository: Repository,
  tag: string,
  id: string,
  waitMs?: number
) =>
  Effect.gen(function* () {
    const host = yield* Host;
    const argv = fileUnderArgs(tag, id);

    const ran = yield* onceUnlocked(
      repository,
      host.run(argv, { env: repository.env }),
      waitMs
    );

    if (isLockedOut(ran)) {
      return false;
    }

    yield* mustHaveRun(argv, ran);
    const filed = yield* snapshotsIn({ ...repository, tag });

    if (!filed.some(({ original }) => original?.startsWith(id) === true)) {
      return yield* new BackupFailed({
        message: `restic could not give the snapshot ${id} the tag ${tag}`,
        hint: ran.stderr.trim() || undefined,
      });
    }

    return true;
  });

/** A restic that backs up: its command for a repository, and what runs it. */
export interface Upload<R> {
  readonly argvTo: (repository: Repository) => readonly string[];
  readonly run: (
    argv: readonly string[]
  ) => Effect.Effect<Ran, BackupFailed, R>;
}

const made = <R>(
  repository: Repository,
  { argvTo, run }: Upload<R>,
  tag: string
) =>
  Effect.gen(function* () {
    const apart = partialTag(repository.tag);
    const argv = argvTo({ ...repository, tag });
    const ran = yield* onceUnlocked(repository, run(argv));
    const id = SAVED.exec(ran.stdout)?.groups?.id;

    if (ran.code === SOME_UNREAD) {
      const isApart =
        tag === apart ||
        (id !== undefined && (yield* fileUnder(repository, apart, id)));

      yield* Effect.ignore(dropPartial(repository));

      return yield* new BackupFailed({
        message: isApart
          ? `restic could not read every file, so what it read is apart, under the tag ${apart}`
          : `restic could not read every file, and what it read is the latest under the tag ${tag}, since another machine uses the repository`,
        hint: ran.stderr.trim() || undefined,
      });
    }

    yield* mustHaveRun(argv, ran);

    if (id === undefined) {
      return yield* new BackupFailed({
        message: "restic did not say which snapshot it made",
      });
    }

    return id;
  });

/**
 * Backs up to `repository` with `upload`, under `tag`, and fails unless restic read every file. The
 * snapshot begins apart from the others and gets `tag` once it is whole, so one that is not is never
 * the latest. A new tag needs the repository to itself and a snapshot does not, so while another
 * machine uploads to it, restic makes the snapshot again, under `tag`, from what is there by then.
 */
export const backUpWhole = <R>(
  repository: Repository,
  upload: Upload<R>,
  tag = repository.tag
) =>
  Effect.gen(function* () {
    const id = yield* made(repository, upload, partialTag(repository.tag));

    if (!(yield* fileUnder(repository, tag, id, FILE_WAIT_MS))) {
      yield* made(repository, upload, tag);
    }
  });

/** Has the backups of what `begun` stands for go on from here, whatever the repository holds. */
export const beginHere = (begun: string) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    yield* fs.makeDirectory(path.dirname(begun), {
      recursive: true,
      mode: 0o700,
    });
    yield* fs.writeFileString(begun, "", { mode: 0o600 });
  }).pipe(Effect.mapError(fsFailed));

/**
 * Refuses the first backup here of `name` where the repository already has some under this machine's
 * name, unless someone runs it `byHand` with `again`: they are of a machine this one replaces, and
 * what a new machine starts with would take the place of the latest.
 */
export const mustBeginHere = (
  repository: Repository,
  begun: string,
  {
    again,
    byHand,
    name,
  }: { readonly byHand: boolean; readonly name: string; readonly again: string }
) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;

    if (yield* fs.exists(begun).pipe(Effect.mapError(fsFailed))) {
      return;
    }

    if (!byHand && (yield* snapshotsIn(repository)).length > 0) {
      return yield* new BackupFailed({
        message: `the repository has backups of ${name} that this machine did not make`,
        hint: `restore one if you want it, then run: sudo ${again}`,
      });
    }

    yield* beginHere(begun);
  });

/** One kind of thing devboxd backs up each night. */
export interface BackedUp<R> {
  readonly what: "database" | "project";
  /** The file that says how the last backup of one went. */
  readonly last: (name: string) => string;
  readonly backUp: (
    name: string
  ) => Effect.Effect<void, BackupFailed | Held, R>;
}

/**
 * The backups of one kind of thing, one at a time. `changed` runs whenever how one stands changes,
 * and those it starts live as long as the scope does.
 */
export const backupsOf = <R>(
  places: BackupPlaces,
  { backUp, last, what }: BackedUp<R>,
  changed: Effect.Effect<unknown>
) =>
  Effect.gen(function* () {
    const { hostname } = yield* Host;
    const out = yield* Output;
    const scope = yield* Effect.scope;
    const turn = Semaphore.makeUnsafe(1);
    const running = new Set<string>();
    const tried = new Map<string, number>();

    const seedOf = (name: string) =>
      what === "project"
        ? `${hostname}/${name}`
        : `${hostname}/${what}/${name}`;

    const run = (name: string) =>
      Effect.gen(function* () {
        const went = yield* turn.withPermit(
          backUp(name).pipe(
            Effect.retry({
              while: ({ _tag }) => _tag === "Held",
              schedule: Schedule.spaced(HELD_LOOK_MS),
            }),
            Effect.result
          )
        );

        yield* out.log(
          Result.isSuccess(went)
            ? `devboxd: backed up ${what} ${name}`
            : `devboxd: the backup of ${what} ${name} failed: ${went.failure.message}`
        );
      }).pipe(
        Effect.ensuring(
          Effect.gen(function* () {
            running.delete(name);
            tried.set(name, yield* Clock.currentTimeMillis);
            yield* changed;
          })
        )
      );

    const start = (name: string) =>
      Effect.gen(function* () {
        running.add(name);
        yield* changed;
        yield* Effect.forkIn(run(name), scope);
      });

    const ifDue = (name: string) =>
      Effect.gen(function* () {
        const ended = endedAt(yield* lastRun(last(name)));
        const now = yield* Clock.currentTimeMillis;
        const before = tried.get(name) ?? null;

        const latest =
          ended === null || before === null
            ? (ended ?? before)
            : Math.max(ended, before);

        if (running.has(name) || !isDue(latest, now, spreadOf(seedOf(name)))) {
          return;
        }

        running.add(name);
        yield* changed;
        yield* run(name);
      });

    const nightly = (names: Effect.Effect<readonly string[]>) =>
      Effect.forever(
        Effect.andThen(
          Effect.sleep(DUE_MS),
          Effect.gen(function* () {
            if (yield* isSetUp(places)) {
              yield* Effect.forEach(yield* names, ifDue, { discard: true });
            }
          })
        )
      );

    const standing = (name: string) =>
      Effect.gen(function* () {
        const isRunning = running.has(name);

        return { last: yield* lastRun(last(name)), running: isRunning };
      });

    return {
      nightly,
      standing,
      start,
      isRunning: (name: string) => running.has(name),
    };
  });
