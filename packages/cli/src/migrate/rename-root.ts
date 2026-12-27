import { UsageError } from "@devbox/machine/errors.ts";
import { Output, plural } from "@devbox/machine/output.ts";
import { absolutePath, isUnderRoot, rebase } from "@devbox/machine/paths.ts";
import type { AbsolutePath } from "@devbox/machine/paths.ts";
import { assertT3Closed } from "@devbox/machine/t3-process.ts";
import { Effect, FileSystem, Predicate, Schema } from "effect";
import { Command, Flag } from "effect/cli";
import { SqlClient } from "effect/sql";

import {
  ClaudeFiles,
  reportConflicts,
  TranscriptsParted,
} from "./claude-files.ts";
import { CLAUDE_DRIVER } from "./claude-homes.ts";
import { inMigrate, writeFlags } from "./command.ts";
import {
  assertEventsEmpty,
  assertSchema,
  BASE_SCHEMA,
  columnsOf,
  databaseLayer,
  dataVersion,
  resolveProject,
  Tables,
} from "./database.ts";
import { applyPlan, Change } from "./plan.ts";

const SCHEMA = {
  ...BASE_SCHEMA,
  [Tables.sessions]: ["provider_session_id", "payload_json", "driver"],
};

const Session = Schema.Struct({
  id: Schema.String,
  path: Schema.Unknown,
  driver: Schema.NullOr(Schema.String),
});

const Located = Schema.Struct({ id: Schema.String, path: Schema.Unknown });

interface PathColumn {
  readonly what: string;
  readonly table: string;
  readonly id: string;
  readonly key: string;
}

const WORKTREES: PathColumn = {
  what: "worktrees",
  table: Tables.threads,
  id: "thread_id",
  key: "$.worktreePath",
};

const CHECKPOINTS: readonly PathColumn[] = [
  {
    what: "checkpoints",
    table: Tables.checkpointScopes,
    id: "scope_id",
    key: "$.cwd",
  },
  {
    what: "repositories of checkpoints",
    table: Tables.checkpointScopes,
    id: "scope_id",
    key: "$.repositoryPath",
  },
];

const inside =
  (root: AbsolutePath) =>
  <Row extends { readonly path: unknown }>(rows: readonly Row[]) =>
    rows.flatMap((row) =>
      Predicate.isString(row.path) && isUnderRoot(row.path, root)
        ? [{ ...row, path: row.path }]
        : []
    );

const sessionsUnder = (root: AbsolutePath) =>
  Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient;

    return yield* sql`SELECT provider_session_id AS id, json_extract(payload_json, '$.cwd') AS path, driver
    FROM ${sql(Tables.sessions)}`.pipe(
      Effect.flatMap(Schema.decodeUnknownEffect(Schema.Array(Session))),
      Effect.map(inside(root))
    );
  });

const pathsUnder = (root: AbsolutePath, { table, id, key }: PathColumn) =>
  Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient;

    return yield* sql`SELECT ${sql(id)} AS id, json_extract(payload_json, ${key}) AS path
    FROM ${sql(table)}`.pipe(
      Effect.flatMap(Schema.decodeUnknownEffect(Schema.Array(Located))),
      Effect.map(inside(root))
    );
  });

const threadTitles = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;

  const rows = yield* sql<{
    session: string;
    title: string;
  }>`SELECT json_extract(provider.payload_json, '$.nativeThreadRef.nativeId') AS session, thread.title AS title
  FROM ${sql(Tables.providerThreads)} provider JOIN ${sql(Tables.threads)} thread ON thread.thread_id = provider.thread_id`.pipe(
    Effect.orElseSucceed(() => [])
  );

  return new Map(rows.map(({ session, title }) => [session, title]));
});

export const renameRoot = Command.make(
  "rename-root",
  {
    project: Flag.String("project").pipe(
      Flag.withDescription("project to point elsewhere, by id or title")
    ),
    to: Flag.String("to").pipe(Flag.withDescription("the new workspace root")),
    ...writeFlags,
  },
  ({ project: ref, to: toFlag, apply, yes }) =>
    inMigrate((target) =>
      Effect.gen(function* () {
        const out = yield* Output;
        const sql = yield* SqlClient.SqlClient;
        const fs = yield* FileSystem.FileSystem;
        const claudeFiles = yield* ClaudeFiles;

        if (toFlag === "") {
          return yield* new UsageError({ message: "--to is empty" });
        }

        const to = absolutePath(toFlag);

        if (apply && target._tag === "Live") {
          yield* assertT3Closed;
        }

        const readAt = yield* dataVersion;

        const hasCheckpoints =
          (yield* columnsOf(Tables.checkpointScopes)).length > 0;

        yield* assertSchema(
          hasCheckpoints
            ? {
                ...SCHEMA,
                [Tables.checkpointScopes]: ["scope_id", "payload_json"],
              }
            : SCHEMA
        );
        yield* assertEventsEmpty;
        const project = yield* resolveProject(ref);
        const from = absolutePath(project.workspaceRoot);

        if (from === to) {
          return yield* new UsageError({
            message: `"${project.title}" already has workspace root ${to}`,
          });
        }

        if (isUnderRoot(to, from) || isUnderRoot(from, to)) {
          return yield* new UsageError({
            message: `${to} and ${from} are one inside the other, so some paths would be rewritten twice`,
            hint: "move the folder out first, or rename in two steps through a sibling path",
          });
        }

        if (!(yield* fs.exists(to).pipe(Effect.orElseSucceed(() => false)))) {
          yield* out.warn(`${to} does not exist on this machine`);
        }

        const moving = yield* sessionsUnder(from);
        const alreadyThere = (yield* sessionsUnder(to)).length;

        const columns = [WORKTREES, ...(hasCheckpoints ? CHECKPOINTS : [])];

        const located = (yield* Effect.forEach(columns, (column) =>
          Effect.map(pathsUnder(from, column), (rows) =>
            rows.map((row) => ({ ...row, column }))
          )
        )).flat();

        const worktrees = located.filter(({ column }) => column === WORKTREES);
        const projectId = out.paint("dim", `(${project.projectId})`);
        yield* out.log(`project ${project.title} ${projectId}`);
        yield* out.line();

        const alreadyNote =
          alreadyThere > 0 ? `, ${alreadyThere} already under the new one` : "";

        yield* out.pairs([
          ["from", from],
          ["to", to],
          [
            "sessions",
            `${plural(moving.length, "session")} with cwd under the old root${alreadyNote}`,
          ],
          ...(worktrees.length === 0
            ? []
            : [
                [
                  "worktrees",
                  `${plural(worktrees.length, "thread")} with a worktree under the old root`,
                ] as const,
              ]),
        ]);
        yield* out.line();

        const cwds = [
          ...new Set(
            moving.filter((s) => s.driver === CLAUDE_DRIVER).map((s) => s.path)
          ),
        ];

        const copy = yield* claudeFiles.plan({ from, to, cwds });
        yield* claudeFiles.show(copy);
        yield* out.line();

        yield* applyPlan(
          target,
          { apply, yes },
          {
            readAt,
            change: Change.RenameRoot({ project: project.title, to }),
            prepare: Effect.gen(function* () {
              const result = yield* claudeFiles.apply(copy);
              yield* Effect.addFinalizer(() =>
                reportConflicts(result).pipe(Effect.provideService(Output, out))
              );

              if (result.parted.length > 0) {
                const titles = yield* threadTitles;

                return yield* new TranscriptsParted({
                  threads: result.parted.map(({ session, src, dest }) => ({
                    name: titles.get(session) ?? `session ${session}`,
                    src,
                    dest,
                  })),
                });
              }
            }),
            write: Effect.gen(function* () {
              yield* sql`UPDATE ${sql(Tables.projects)} SET workspace_root = ${to} WHERE project_id = ${project.projectId}`;

              for (const session of moving) {
                yield* sql`UPDATE ${sql(Tables.sessions)}
                SET payload_json = json_set(payload_json, '$.cwd', ${rebase(session.path, from, to)})
                WHERE provider_session_id = ${session.id}`;
              }

              for (const { column, id, path } of located) {
                yield* sql`UPDATE ${sql(column.table)}
                SET payload_json = json_set(payload_json, ${column.key}, ${rebase(path, from, to)})
                WHERE ${sql(column.id)} = ${id}`;
              }
            }),
            verify: [
              {
                what: "workspace_root",
                expected: to,
                actual: sql<{
                  root: string;
                }>`SELECT workspace_root AS root FROM ${sql(Tables.projects)} WHERE project_id = ${project.projectId}`.pipe(
                  Effect.map((rows) => rows[0]?.root ?? "")
                ),
              },
              {
                what: "sessions under the old root",
                expected: 0,
                actual: Effect.map(sessionsUnder(from), (s) => s.length),
              },
              ...columns.map((column) => ({
                what: `${column.what} under the old root`,
                expected: 0,
                actual: Effect.map(pathsUnder(from, column), (p) => p.length),
              })),
              {
                what: "sessions under the new root",
                expected: moving.length + alreadyThere,
                actual: Effect.map(sessionsUnder(to), (s) => s.length),
              },
            ],
          }
        );
      }).pipe(
        Effect.provide(databaseLayer(target.path, apply ? "write" : "read"))
      )
    )
).pipe(
  Command.withDescription(
    "Point a project at a new workspace root and fix session cwd paths"
  )
);
