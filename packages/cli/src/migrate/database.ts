import path from "node:path";

import { Locations } from "@devbox/machine/locations.ts";
import { formatBytes } from "@devbox/machine/output.ts";
import { absolutePath, exists } from "@devbox/machine/paths.ts";
import type { AbsolutePath } from "@devbox/machine/paths.ts";
import { shellQuote } from "@devbox/machine/settings.ts";
import { SqliteClient } from "@effect/sql-sqlite-bun";
import { Data, Effect, Equal, FileSystem, Layer, Option, Schema } from "effect";
import { SqlClient } from "effect/sql";
import type { SqlError, Statement } from "effect/sql";

export const Tables = {
  projects: "projection_projects",
  threads: "orchestration_v2_projection_threads",
  runs: "orchestration_v2_projection_runs",
  runtimeRequests: "orchestration_v2_projection_runtime_requests",
  turnItems: "orchestration_v2_projection_turn_items",
  nodes: "orchestration_v2_projection_nodes",
  sessions: "orchestration_v2_projection_provider_sessions",
  providerThreads: "orchestration_v2_projection_provider_threads",
  checkpointScopes: "orchestration_v2_projection_checkpoint_scopes",
  events: "orchestration_v2_events",
  scheduledTasks: "scheduled_tasks",
} as const;

export type SchemaRequirement = Readonly<Record<string, readonly string[]>>;

export const BASE_SCHEMA = {
  [Tables.projects]: ["project_id", "title", "workspace_root", "deleted_at"],
  [Tables.threads]: [
    "thread_id",
    "project_id",
    "title",
    "deleted_at",
    "payload_json",
    "updated_at",
  ],
  [Tables.events]: ["sequence"],
} satisfies SchemaRequirement;

export type DbTarget = Data.TaggedEnum<{
  Live: { readonly path: AbsolutePath };
  Copy: { readonly path: AbsolutePath };
}>;

export const DbTarget = Data.taggedEnum<DbTarget>();

export class DatabaseNotFound extends Schema.TaggedError<DatabaseNotFound>()(
  "DatabaseNotFound",
  {
    path: Schema.String,
  }
) {
  override get message() {
    return `database not found: ${this.path}`;
  }
  get hint() {
    return "pass --db <path> or set T3_HOME";
  }
}

export class SchemaMismatch extends Schema.TaggedError<SchemaMismatch>()(
  "SchemaMismatch",
  {
    missing: Schema.Array(Schema.String),
  }
) {
  override get message() {
    return `this database is not one devbox knows: it has no ${this.missing.join(", no ")}`;
  }
  get hint() {
    return "T3 Code may have changed its database. Run `devbox update`, then this again";
  }
}

export class EventLogNotEmpty extends Schema.TaggedError<EventLogNotEmpty>()(
  "EventLogNotEmpty",
  {
    rows: Schema.Number,
  }
) {
  override get message() {
    return `${Tables.events} has ${this.rows} rows, and T3 Code may undo the change from them`;
  }
  get hint() {
    return "devbox cannot change the database of a T3 Code that keeps an event log. Nothing was changed";
  }
}

export class ProjectNotFound extends Schema.TaggedError<ProjectNotFound>()(
  "ProjectNotFound",
  {
    ref: Schema.String,
  }
) {
  override get message() {
    return `no project with id or title "${this.ref}"`;
  }
  get hint() {
    return "run `devbox migrate doctor` to list projects";
  }
}

export class AmbiguousProject extends Schema.TaggedError<AmbiguousProject>()(
  "AmbiguousProject",
  {
    ref: Schema.String,
    candidates: Schema.Array(
      Schema.Struct({ projectId: Schema.String, workspaceRoot: Schema.String })
    ),
  }
) {
  override get message() {
    const list = this.candidates
      .map((p) => `${p.projectId} (${p.workspaceRoot})`)
      .join(", ");

    return `"${this.ref}" names ${this.candidates.length} projects: ${list}`;
  }
  get hint() {
    return "use the project id instead of the title";
  }
}

export class BackupFailed extends Schema.TaggedError<BackupFailed>()(
  "BackupFailed",
  {
    message: Schema.String,
  }
) {}

export class DatabaseFailed extends Schema.TaggedError<DatabaseFailed>()(
  "DatabaseFailed",
  {
    reason: Schema.String,
  }
) {
  override get message() {
    return `the database could not be used: ${this.reason}`;
  }
}

/** What SQLite said, which the message of a `SqlError` leaves out. */
export const sqliteReason = ({ reason, message }: SqlError.SqlError) =>
  reason.cause instanceof Error ? reason.cause.message : message;

export const resolveTarget = Effect.fn("resolveTarget")(function* (
  db: Option.Option<string>
) {
  const { liveDb } = yield* Locations;

  if (Option.isNone(db)) {
    return DbTarget.Live({ path: liveDb });
  }

  const file = absolutePath(db.value);
  const fs = yield* FileSystem.FileSystem;

  const same = yield* Effect.all([fs.stat(file), fs.stat(liveDb)]).pipe(
    Effect.map(
      ([a, b]) =>
        a.dev === b.dev && Option.isSome(a.ino) && Equal.equals(a.ino, b.ino)
    ),
    Effect.orElseSucceed(() => file === liveDb)
  );

  return same ? DbTarget.Live({ path: file }) : DbTarget.Copy({ path: file });
});

export const databaseLayer = (file: AbsolutePath, access: "read" | "write") =>
  Layer.unwrap(
    Effect.gen(function* () {
      if (!(yield* exists(file))) {
        return yield* new DatabaseNotFound({ path: file });
      }

      return SqliteClient.layer({
        filename: file,
        readonly: access === "read",
        create: false,
        disableWAL: true,
      });
    })
  );

const Count = Schema.Array(Schema.Struct({ n: Schema.Number }));

export const count = <E, R>(
  statement: Effect.Effect<readonly object[], E, R>
) =>
  statement.pipe(
    Effect.flatMap(Schema.decodeUnknownEffect(Count)),
    Effect.map((rows) => rows[0]?.n ?? 0)
  );

export const columnsOf = Effect.fn("columnsOf")(function* (table: string) {
  const sql = yield* SqlClient.SqlClient;

  const rows = yield* sql<{
    name: string;
  }>`SELECT name FROM pragma_table_info(${table})`;

  return rows.map((row) => row.name);
});

export const schemaGaps = Effect.fn("schemaGaps")(function* (
  required: SchemaRequirement
) {
  const gaps: string[] = [];

  for (const [table, columns] of Object.entries(required)) {
    const present = yield* columnsOf(table);

    if (present.length === 0) {
      gaps.push(`table ${table}`);
    } else {
      for (const column of columns) {
        if (!present.includes(column)) {
          gaps.push(`column ${table}.${column}`);
        }
      }
    }
  }

  return gaps;
});

export const assertSchema = Effect.fn("assertSchema")(function* (
  required: SchemaRequirement
) {
  const missing = yield* schemaGaps(required);

  if (missing.length > 0) {
    return yield* new SchemaMismatch({ missing });
  }
});

export const eventCount = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;

  return yield* count(sql`SELECT count(*) AS n FROM ${sql(Tables.events)}`);
});

export const assertEventsEmpty = Effect.gen(function* () {
  const rows = yield* eventCount;

  if (rows > 0) {
    return yield* new EventLogNotEmpty({ rows });
  }
});

export const quickCheck = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  const rows = yield* sql<{ quick_check: string }>`PRAGMA quick_check`;

  return rows.map((row) => row.quick_check).join("; ");
});

/** A number that differs once another program changed the database. */
export const dataVersion = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;

  const rows = yield* sql<{
    n: number;
  }>`SELECT data_version AS n FROM pragma_data_version`;

  return rows[0]?.n ?? 0;
});

const two = (n: number) => String(n).padStart(2, "0");

const stamp = (now: Date) =>
  `${now.getFullYear()}${two(now.getMonth() + 1)}${two(now.getDate())}-${two(now.getHours())}${two(now.getMinutes())}${two(now.getSeconds())}-${String(now.getMilliseconds()).padStart(3, "0")}`;

/**
 * Copies the database with `VACUUM INTO`, which writes a consistent snapshot. Copying a WAL database
 * with `cp` is unsafe. SQLite leaves a half-written copy that opens as an empty database, so the copy
 * takes its name once it is whole. Until then it is in a folder only its owner can open, because the
 * SQLite of macOS refuses a file that is there already, also an empty one made to set who can read it.
 */
export const backup = Effect.fn("backup")(function* (source: AbsolutePath) {
  const sql = yield* SqlClient.SqlClient;
  const fs = yield* FileSystem.FileSystem;
  const { backupDir } = yield* Locations;
  yield* fs.makeDirectory(backupDir, { recursive: true });
  const file = path.join(backupDir, `statev2-${stamp(new Date())}.sqlite`);

  if (yield* fs.exists(file)) {
    return yield* new BackupFailed({
      message: `backup already exists: ${file}`,
    });
  }

  const partial = `${file}.partial`;
  const copy = path.join(partial, "copy.sqlite");

  yield* fs.makeDirectory(partial, { mode: 0o700 });

  const bytes = yield* Effect.gen(function* () {
    yield* sql`VACUUM INTO ${copy}`.pipe(
      Effect.mapError(
        (error) =>
          new BackupFailed({
            message: `backup to ${file} failed: ${sqliteReason(error)}`,
          })
      )
    );
    const written = Number((yield* fs.stat(copy)).size);

    if (written === 0) {
      return yield* new BackupFailed({
        message: `backup failed: ${file} is empty`,
      });
    }

    if (Number((yield* fs.stat(source)).size) > 0 && written < 4096) {
      return yield* new BackupFailed({
        message: `backup looks wrong: ${file} is ${formatBytes(written)}`,
      });
    }

    yield* fs.chmod(copy, 0o600);
    yield* fs.rename(copy, file);

    return written;
  }).pipe(
    Effect.ensuring(
      fs.remove(partial, { recursive: true, force: true }).pipe(Effect.ignore)
    )
  );

  return { path: absolutePath(file), bytes };
});

export const restoreHint = (backupPath: string, dbPath: string) => {
  const files = [backupPath, dbPath, `${dbPath}-wal`, `${dbPath}-shm`];
  const [from, to, ...stale] = files.map(shellQuote);

  return `restore with: cp ${from} ${to} && rm -f ${stale.join(" ")}`;
};

export const Project = Schema.Struct({
  projectId: Schema.String,
  title: Schema.String,
  workspaceRoot: Schema.String,
  deletedAt: Schema.NullOr(Schema.String),
});

export type Project = typeof Project.Type;

const projects = (where: (sql: SqlClient.SqlClient) => Statement.Fragment) =>
  Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient;

    const rows =
      yield* sql`SELECT project_id AS projectId, title, workspace_root AS workspaceRoot, deleted_at AS deletedAt
      FROM ${sql(Tables.projects)} ${where(sql)}`;

    return yield* Schema.decodeUnknownEffect(Schema.Array(Project))(rows);
  });

export const listProjects = projects((sql) =>
  sql.literal("ORDER BY deleted_at IS NOT NULL, title")
);

export const resolveProject = Effect.fn("resolveProject")(function* (
  ref: string
) {
  const sql = yield* SqlClient.SqlClient;
  const [byId] = yield* projects(() => sql`WHERE project_id = ${ref}`);

  if (byId) {
    return byId;
  }

  const byTitle = yield* projects(
    () => sql`WHERE title = ${ref} ORDER BY deleted_at IS NOT NULL`
  );

  const live = byTitle.filter((p) => p.deletedAt === null);
  const candidates = live.length > 0 ? live : byTitle;
  const [only, ...rest] = candidates;

  if (only === undefined) {
    return yield* new ProjectNotFound({ ref });
  }

  if (rest.length === 0) {
    return only;
  }

  return yield* new AmbiguousProject({ ref, candidates });
});
