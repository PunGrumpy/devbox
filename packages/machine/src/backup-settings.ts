import { Option, Result, Schema } from "effect";

import { BACKUP_SETTINGS, unseal } from "./seal.ts";
import type { SealKey } from "./seal.ts";

/** What a hub may ask of a machine's backups of agent memory, in the field `act`. */
export const BACKUP_ACTS = ["turn-on", "run", "restore", "turn-off"] as const;

export type BackupAct = (typeof BACKUP_ACTS)[number];

export const isBackupAct = (act: string | undefined): act is BackupAct =>
  BACKUP_ACTS.some((each) => each === act);

/** What a machine answers, with 400, to a request about its backups that names nothing it does. */
export const BACKUP_ACT_REFUSED = "a backup request needs something to do";

/** What a machine answers, with 409, to settings sealed to a key it no longer has, or for another one. */
export const BACKUP_UNOPENED =
  "this machine cannot open those settings, which were sealed for another machine or before it changed its key";

/** What a machine answers, with 400, to settings it opened that name what a backup cannot use. */
export const BACKUP_SETTINGS_REFUSED =
  "those settings hold something a backup cannot use";

/** What a machine answers, with 409, when no backups are set up on it. */
export const NO_BACKUP_SETTINGS =
  "nothing backs up what agents remember on this machine";

/** What a machine answers, with 409, when no systemd timer runs its backups, or can. */
export const NO_BACKUP_TIMER = "no timer runs backups on this machine";

/** What a machine answers, with 400, to a restore that names no snapshot. */
export const SNAPSHOT_REFUSED = "a restore needs the id of a snapshot";

/** What a machine answers, with 502, when systemd did not start a backup. */
export const BACKUP_NOT_STARTED =
  "systemd did not start a backup on this machine";

/** What a machine answers, with 502, when it could not turn its backups off, so they stay on. */
export const BACKUP_STILL_ON =
  "this machine could not stop its backup timer, so its backups stay on";

/** The most characters of sealed settings a machine opens. */
export const MOST_SEALED_CHARS = 2700;

const matching = (pattern: RegExp) =>
  Schema.String.pipe(Schema.check(Schema.isPattern(pattern)));

const Place = Schema.Struct({
  endpoint: matching(
    /^https:\/\/[A-Za-z0-9](?:[A-Za-z0-9.-]{0,250}[A-Za-z0-9])?(?::\d{1,5})?$/u
  ),
  region: matching(/^[a-z0-9][a-z0-9-]{0,62}$/u),
  bucket: matching(/^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/u),
  folder: matching(/^[A-Za-z0-9][A-Za-z0-9._-]{0,62}$/u),
  keyId: matching(/^[!-&(-~]{1,256}$/u),
  secret: matching(/^[!-&(-~]{1,256}$/u),
  password: matching(/^(?!\s)[^\p{Cc}\p{Zl}\p{Zp}]{1,128}(?<!\s)$/u),
});

/**
 * Where a machine's backups go and what opens them, as the hub's page seals it. The repository is
 * always a folder in a bucket reached over HTTPS, and no other setting can be named. A shell and
 * restic both read the env file these end up in, so none may hold a single quote, a line break or
 * another control character.
 */
export type BackupPlace = typeof Place.Type;

const PlaceJson = Schema.fromJsonString(Place);

/** The settings `text` holds, or none where it names another setting or a value a backup cannot use. */
export const placeOf = (text: string) =>
  Schema.decodeUnknownOption(PlaceJson, { onExcessProperty: "error" })(text);

/** The settings `sealed` holds for the machine whose key this is, or why it takes none from it. */
export const openPlace = async (key: SealKey, sealed: string) => {
  if (sealed.length > MOST_SEALED_CHARS) {
    return Result.fail(BACKUP_SETTINGS_REFUSED);
  }

  try {
    return Option.match(placeOf(await unseal(key, BACKUP_SETTINGS, sealed)), {
      onNone: () => Result.fail(BACKUP_SETTINGS_REFUSED),
      onSome: (place) => Result.succeed(place),
    });
  } catch {
    return Result.fail(BACKUP_UNOPENED);
  }
};

/** The restic repository in the folder of the bucket that `place` names. */
export const repositoryIn = ({
  bucket,
  endpoint,
  folder,
}: Pick<BackupPlace, "bucket" | "endpoint" | "folder">) =>
  `s3:${endpoint}/${bucket}/${folder}`;

const R2 = /^s3:https:\/\/[^/]+\.r2\.cloudflarestorage\.com(?:[:/]|$)/iu;

/** The kind of place a restic repository is in, which says none of its address. */
export const kindOfPlace = (repository: string) => {
  if (R2.test(repository)) {
    return "r2";
  }

  return repository.startsWith("s3:") ? "s3" : "other";
};

/**
 * What `devbox backup setup` prints as it goes, each on a line of its own, so the hub's page can tell
 * how far a machine is.
 */
export const SETUP_STEPS = {
  opened: "backups: opened the settings",
  tried: "backups: the storage takes backups from this machine",
  kept: "backups: kept the settings",
  started: "backups: started the first backup",
} as const;

export type SetupStep = keyof typeof SETUP_STEPS;

/** What `devbox backup setup` exits with for each thing that stops it, so the hub's page can say which. */
export const SETUP_CODES = {
  unopened: 20,
  "no-tools": 21,
  "no-answer": 22,
  "keys-refused": 23,
  "no-bucket": 24,
  "wrong-password": 25,
  storage: 26,
  unwritten: 27,
  up: 28,
  "no-timer": 29,
  "not-started": 30,
} as const;

export type SetupStop = keyof typeof SETUP_CODES;
