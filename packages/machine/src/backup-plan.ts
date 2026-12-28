import path from "node:path";

import { Schema } from "effect";

import { AbsolutePath } from "./paths.ts";

export const KEEP = [
  "--keep-daily",
  "7",
  "--keep-weekly",
  "4",
  "--keep-monthly",
  "6",
] as const;

export const SQLITE_HEADER = "SQLite format 3\0";

/** What a source is called: a word its snapshots are staged under. */
export const SourceName = Schema.String.pipe(
  Schema.check(Schema.isPattern(/^[A-Za-z0-9][\w.-]*$/u))
);

export const Source = Schema.Struct({ name: SourceName, path: AbsolutePath });

export type Source = typeof Source.Type;

export const MANIFEST = ".manifest.json";

export const ManifestEntry = Schema.Struct({
  source: SourceName,
  path: Schema.String,
  relative: Schema.String,
});

export type ManifestEntry = typeof ManifestEntry.Type;

export const Manifest = Schema.Array(ManifestEntry);

export type SqliteSnapshot = ManifestEntry & {
  readonly live: string;
  readonly entry: string;
};

export interface BackupPlan {
  readonly stage: AbsolutePath;
  readonly sources: readonly Source[];
  readonly snapshots: readonly SqliteSnapshot[];
}

export const hasSqliteHeader = (bytes: Uint8Array) =>
  bytes.length === SQLITE_HEADER.length &&
  SQLITE_HEADER.split("").every((char, i) => bytes[i] === char.codePointAt(0));

export const stagedEntry = (entry: ManifestEntry) =>
  path.join(
    entry.source,
    entry.relative === "" ? path.basename(entry.path) : entry.relative
  );

export const snapshotOf = (source: Source, live: string) => {
  const entry = {
    source: source.name,
    path: source.path,
    relative: live === source.path ? "" : live.slice(source.path.length + 1),
  };

  return { ...entry, live, entry: stagedEntry(entry) } satisfies SqliteSnapshot;
};

export const manifestOf = (plan: BackupPlan) =>
  plan.snapshots.map(
    (snapshot) =>
      ({
        source: snapshot.source,
        path: snapshot.path,
        relative: snapshot.relative,
      }) satisfies ManifestEntry
  );

export const sidecars = (live: string) => [
  live,
  `${live}-wal`,
  `${live}-shm`,
  `${live}-journal`,
];

const GENERIC_SIDECARS = [
  "*.sqlite-wal",
  "*.sqlite-shm",
  "*.db-wal",
  "*.db-shm",
] as const;

const globEscape = (file: string) => file.replaceAll(/[\\*?[]/gu, "\\$&");

/**
 * `file` as a line of a restic exclude file. Restic expands `$VARS` there, so a literal `$` is written
 * as `$$`. It reads a pattern a line and trims it, so a line break, or a space at the end, is written
 * as `?`.
 */
export const excludeLine = (file: string) =>
  globEscape(file)
    .replaceAll("$", "$$$$")
    .replaceAll(/[\r\n]|(?:\s$)/gu, "?");

/**
 * What restic leaves out: each live database, and what looks like a sidecar in a source. The stage
 * is no source, so the snapshot of a database that has a sidecar's name stays in.
 */
export const excludeFile = (plan: BackupPlan) =>
  [
    ...plan.snapshots
      .flatMap((snapshot) => sidecars(snapshot.live))
      .map(excludeLine),
    ...plan.sources.flatMap((source) =>
      GENERIC_SIDECARS.map(
        (pattern) => `${excludeLine(source.path)}/**/${pattern}`
      )
    ),
  ]
    .map((line) => `${line}\n`)
    .join("");

/** Which snapshots in a repository are one backup's: those of `host` that carry `tag`. */
export interface Filed {
  readonly host: string;
  readonly tag: string;
}

/** What backs `sources` and `stage` up. With `time`, as `2026-12-27 01:02:03`, the snapshot says it was made then. */
export const backupArgs = (
  { sources, stage }: Pick<BackupPlan, "sources" | "stage">,
  { host, tag }: Filed,
  excludes: readonly string[],
  time?: string
) => [
  "restic",
  "backup",
  ...(time === undefined ? [] : ["--time", time]),
  "--host",
  host,
  "--tag",
  tag,
  "--exclude-caches",
  ...excludes.flatMap((file) => ["--exclude-file", file]),
  ...sources.map((source) => source.path),
  stage,
];

/** What prunes each group of snapshots that carry the same tags down to `KEEP`, and to all made `within` a while such as `2d`. */
export const forgetArgs = ({ host, tag }: Filed, within?: string) => [
  "restic",
  "forget",
  "--host",
  host,
  "--tag",
  tag,
  "--group-by",
  "host,tags",
  ...KEEP,
  ...(within === undefined ? [] : ["--keep-within", within]),
  "--prune",
];

/**
 * The tag of the backups of `tag` that did not end well: ones restic could not read every file for,
 * and ones that were cut off. Each begins under it, so whatever stops one, it is never the latest of
 * `tag`. A project's name holds no `.`, so this is never the tag of a project of its own.
 */
export const partialTag = (tag: string) => `${tag}.partial`;

/**
 * Files a snapshot under `tag`, or each of the tags a comma parts in it, and under no other. Restic
 * ends well also where it could not write that, and the snapshot that has the tag is a new one, whose
 * `original` is the id of `snapshot`.
 */
export const fileUnderArgs = (tag: string, snapshot: string) => [
  "restic",
  "tag",
  "--set",
  tag,
  snapshot,
];

/** Forgets the snapshots with these ids. What they alone held goes with the next `forgetArgs`. */
export const forgetTheseArgs = (snapshots: readonly string[]) => [
  "restic",
  "forget",
  ...snapshots,
];

export const snapshotsArgs = ({ host, tag }: Filed) => [
  "restic",
  "snapshots",
  "--json",
  "--host",
  host,
  "--tag",
  tag,
];

export const SnapshotId = Schema.String.pipe(
  Schema.check(Schema.isPattern(/^[A-Za-z0-9]+$/u))
);

/** What says how many bytes `snapshot` brings back. */
export const sizeArgs = (snapshot: string) => [
  "restic",
  "stats",
  "--json",
  "--mode",
  "restore-size",
  snapshot,
];

export const restoreArgs = (
  { host, tag }: Filed,
  snapshot: string,
  target: string,
  include?: string
) => [
  "restic",
  "restore",
  snapshot,
  "--host",
  host,
  "--tag",
  tag,
  "--target",
  target,
  ...(include === undefined ? [] : ["--include", globEscape(include)]),
];

/**
 * How long `sqlite3 .backup` may run before the copy falls back to `VACUUM INTO`.
 * `.backup` starts over whenever another connection writes while it copies, so a very busy database never finishes.
 */
export const BACKUP_TIMEOUT_MS = 120_000;

export const sqliteBackupArgs = (live: string, dest: string) => [
  "sqlite3",
  "-cmd",
  ".timeout 30000",
  live,
  `.backup "${dest.replaceAll("\\", "\\\\").replaceAll('"', '\\"')}"`,
];

export const vacuumIntoArgs = (live: string, dest: string) => [
  "sqlite3",
  "-cmd",
  ".timeout 30000",
  live,
  `vacuum into '${dest.replaceAll("'", "''")}'`,
];

export const quickCheckArgs = (db: string) => [
  "sqlite3",
  db,
  "pragma quick_check",
];
