import path from "node:path";

import type { Source } from "@devbox/machine/backup-plan.ts";
import { kindOfPlace } from "@devbox/machine/backup-settings.ts";
import {
  backupPaths,
  isTurnedOff,
  namesRepository,
  parseEnv,
} from "@devbox/machine/backup.ts";
import { Host } from "@devbox/machine/host.ts";
import { newSealKey } from "@devbox/machine/seal.ts";
import { runSystemctl } from "@devbox/machine/systemd.ts";
import { BACKUP_SERVICE, BACKUP_TIMER } from "@devbox/machine/unit-names.ts";
import { SCOPES, STOPPED, unitFilePath } from "@devbox/machine/unit-scope.ts";
import type { Scope } from "@devbox/machine/unit-scope.ts";
import { BackupSetup } from "@devbox/machine/vitals.ts";
import type { BackupSnapshot } from "@devbox/machine/vitals.ts";
import { writeNew } from "@devbox/machine/write-whole.ts";
import { Effect, FileSystem, Option, Result, Schema } from "effect";

import { PROBE_MS } from "./apps.ts";
import { writeSecret } from "./dial.ts";

const MOST_SNAPSHOTS = 7;

const MOST_TAKES = 20;

const TAKE_CHARS = 40;

const WHY_CHARS = 400;

const SealKeyJson = Schema.fromJsonString(
  Schema.Struct({ key: Schema.String, sealTo: Schema.String })
);

const keptKey = (home: string) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;

    return Option.flatMap(
      yield* fs.readFileString(backupPaths(home).sealKey).pipe(Effect.option),
      Schema.decodeUnknownOption(SealKeyJson)
    );
  });

const freshKey = Effect.map(
  Effect.promise(newSealKey),
  (made) => `${Schema.encodeSync(SealKeyJson)(made)}\n`
);

/**
 * What this machine opens backup settings with, made the first time it is asked for and kept in the
 * user's own state folder, or none where that cannot be written. The agent and a spoke may both ask
 * first: one of them makes it, and both get that one.
 */
export const backupKeyHere = (home: string) =>
  Effect.gen(function* () {
    const kept = yield* keptKey(home);

    if (Option.isSome(kept)) {
      return kept;
    }

    const fs = yield* FileSystem.FileSystem;
    const file = backupPaths(home).sealKey;
    const made = yield* freshKey;

    yield* fs.exists(file).pipe(
      Effect.flatMap((isBroken) =>
        isBroken ? writeSecret(file, made) : writeNew(file, made)
      ),
      Effect.ignore
    );

    return yield* keptKey(home);
  });

/** Puts another key in place of the one this machine opens backup settings with, so nothing sealed before opens. */
export const changeBackupKey = (home: string) =>
  Effect.flatMap(freshKey, (made) =>
    writeSecret(backupPaths(home).sealKey, made)
  );

const Notes = Schema.fromJsonString(
  Schema.Struct({
    why: BackupSetup.fields.why,
    takes: BackupSetup.fields.takes,
    snapshots: BackupSetup.fields.snapshots,
  })
);

type Notes = typeof Notes.Type;

const NO_NOTES: Notes = { why: null, takes: [], snapshots: [] };

/** What the last runs of the backup wrote down for a report. */
export const backupNotes = (home: string) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;

    const text = yield* fs
      .readFileString(backupPaths(home).notes)
      .pipe(Effect.option);

    return Option.getOrElse(
      Option.flatMap(text, Schema.decodeUnknownOption(Notes)),
      () => NO_NOTES
    );
  });

const noted = (home: string, notes: Notes) =>
  writeSecret(
    backupPaths(home).notes,
    `${Schema.encodeSync(Notes)({
      why: notes.why?.slice(0, WHY_CHARS) ?? null,
      takes: notes.takes
        .slice(0, MOST_TAKES)
        .map((name) => name.slice(0, TAKE_CHARS)),
      snapshots: notes.snapshots.slice(0, MOST_SNAPSHOTS),
    })}\n`
  );

/** Writes down what a backup that worked took, and the newest snapshots there are now. */
export const noteTaken = (
  home: string,
  takes: readonly Source[],
  snapshots: readonly BackupSnapshot[]
) =>
  noted(home, {
    why: null,
    takes: takes.map(({ name }) => name),
    snapshots,
  });

/** Writes down why a backup failed, beside what the last one that worked left. */
export const noteFailed = (home: string, why: string) =>
  Effect.flatMap(backupNotes(home), (notes) => noted(home, { ...notes, why }));

const inScope = (scope: Scope, args: readonly string[]) =>
  Effect.gen(function* () {
    const host = yield* Host;

    const ran =
      scope === "system"
        ? yield* host.run(["systemctl", ...args], { timeoutMs: PROBE_MS })
        : yield* runSystemctl(scope, args, { timeoutMs: PROBE_MS });

    return ran.stdout.trim();
  });

const timerScopes = (home: string) =>
  Effect.gen(function* () {
    const host = yield* Host;
    const fs = yield* FileSystem.FileSystem;

    return host.systemd
      ? yield* Effect.filter(SCOPES, (scope) =>
          fs
            .exists(unitFilePath(scope, BACKUP_TIMER, { etc: host.etc, home }))
            .pipe(Effect.orElseSucceed(() => false))
        )
      : [];
  });

const isTimed = (scope: Scope) =>
  Effect.map(
    Effect.all(
      [
        inScope(scope, ["is-enabled", BACKUP_TIMER]),
        inScope(scope, ["is-active", BACKUP_TIMER]),
      ],
      { concurrency: 2 }
    ),
    ([enabled, active]) => enabled === "enabled" && !STOPPED.has(active)
  );

const RUNS = new Set(["active", "activating", "deactivating", "reloading"]);

const isRunning = (scope: Scope) =>
  Effect.map(inScope(scope, ["is-active", BACKUP_SERVICE]), (state) =>
    RUNS.has(state)
  );

const placeHere = (home: string) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;

    const env = yield* fs
      .readFileString(backupPaths(home).env)
      .pipe(Effect.result);

    return Result.match(env, {
      onFailure: ({ reason }) =>
        reason._tag === "NotFound" ? null : kindOfPlace(""),
      onSuccess: (text) => {
        const parsed = parseEnv(text);

        return namesRepository(parsed)
          ? kindOfPlace(parsed.values.RESTIC_REPOSITORY ?? "")
          : null;
      },
    });
  });

/** How this machine's nightly backups are set up, for a report. It asks no network. */
export const backupSetupHere = (home: string) =>
  Effect.gen(function* () {
    const host = yield* Host;

    const [key, place, turnedOff, scopes, notes] = yield* Effect.all(
      [
        backupKeyHere(home),
        placeHere(home),
        isTurnedOff(home),
        timerScopes(home),
        backupNotes(home),
      ],
      { concurrency: 5 }
    );

    const [timed, running] = yield* Effect.all(
      [
        Effect.forEach(scopes, isTimed, { concurrency: 2 }),
        Effect.forEach(scopes, isRunning, { concurrency: 2 }),
      ],
      { concurrency: 2 }
    );

    const isOn = timed.includes(true);
    const timer = isOn ? "on" : "off";

    const setup: BackupSetup = {
      place,
      off: place !== null && turnedOff && !isOn,
      timer: host.systemd ? timer : "none",
      running: running.includes(true),
      why: notes.why,
      takes: notes.takes,
      snapshots: notes.snapshots,
    };

    return Option.match(key, {
      onNone: () => setup,
      onSome: ({ sealTo }) => ({ ...setup, sealTo }) satisfies BackupSetup,
    });
  });

const BRIEF_SNAPSHOTS = 2;

const BRIEF_WHY_CHARS = 120;

/** The same, in few enough bytes for a report with little room left. */
export const briefly = ({ snapshots, takes: _, why, ...setup }: BackupSetup) =>
  ({
    ...setup,
    why: why?.slice(0, BRIEF_WHY_CHARS) ?? null,
    takes: [],
    snapshots: snapshots.slice(0, BRIEF_SNAPSHOTS),
  }) satisfies BackupSetup;

/** Whether `devbox up` put a timer in place that starts backups here. */
export const hasBackupTimer = (home: string) =>
  Effect.map(timerScopes(home), (scopes) => scopes.length > 0);

const ASK_MS = 3000;

/**
 * Starts the unit the nightly timer starts and does not wait for it, and says whether systemd took
 * it. While one runs already, it starts no other.
 */
export const startBackupHere = (home: string) =>
  Effect.gen(function* () {
    const [scope] = yield* timerScopes(home);

    if (scope === undefined) {
      return false;
    }

    const ran = yield* runSystemctl(
      scope,
      ["start", BACKUP_SERVICE, "--no-block"],
      { timeoutMs: ASK_MS }
    );

    return ran.code === 0;
  });

/**
 * Turns this machine's nightly backups off, and says whether it did. A file says so first, so no
 * later `devbox up` turns them on again, and it goes when systemd does not stop the timer. The
 * settings, the password and every backup stay.
 */
export const stopBackupsHere = (home: string) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const { turnedOff } = backupPaths(home);
    const scopes = yield* timerScopes(home);

    yield* fs.makeDirectory(path.dirname(turnedOff), { recursive: true });
    yield* fs.writeFileString(turnedOff, "");

    const stopped = yield* Effect.forEach(scopes, (scope) =>
      runSystemctl(scope, ["disable", "--now", BACKUP_TIMER], {
        timeoutMs: ASK_MS,
      })
    );

    if (stopped.some(({ code }) => code !== 0)) {
      yield* fs.remove(turnedOff, { force: true });

      return false;
    }

    yield* changeBackupKey(home).pipe(Effect.ignore);

    return true;
  }).pipe(Effect.orElseSucceed(() => false));
