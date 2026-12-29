import { constants, Database } from "bun:sqlite";
import { existsSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

import { Option, Schema } from "effect";

import { Tables } from "../migrate/database.ts";
import { isIn, orNull, realOf } from "./folder.ts";

/** A thread or a project of T3 Code, by the folder it works in. */
export interface Thread {
  readonly place: string;
  readonly title: string | null;
  readonly pull: number | null;
  readonly isOpen: boolean;
}

export interface T3Here {
  /** Null where the database is there and cannot be read, so nobody can say what is open. */
  readonly threads: readonly Thread[] | null;
  readonly projects: readonly string[];
  /** The folder of worktrees that T3 Code made, where its database is gone, so nobody knows their threads. */
  readonly orphans: string | null;
}

const Rows = Schema.Array(
  Schema.Struct({
    place: Schema.NullOr(Schema.String),
    title: Schema.NullOr(Schema.String),
    pull: Schema.NullOr(Schema.Number),
    open: Schema.Number,
    project: Schema.Number,
  })
);

const EVERY_PLACE = `
  SELECT coalesce(json_extract(t.payload_json, '$.worktreePath'), p.workspace_root) AS place,
    t.title AS title,
    (
      SELECT json_extract(pr.value, '$.number')
      FROM json_each(t.payload_json, '$.pullRequests') pr
      WHERE json_type(pr.value, '$.number') = 'integer'
      ORDER BY json_extract(pr.value, '$.linkedAt') DESC LIMIT 1
    ) AS pull,
    t.deleted_at IS NULL AND (
      (t.archived_at IS NULL AND json_extract(t.payload_json, '$.settledOverride') IS NOT 'settled')
      OR EXISTS (
        SELECT 1 FROM ${Tables.runs} r WHERE r.thread_id = t.thread_id
          AND r.status IN ('preparing', 'starting', 'running', 'queued')
      )
    ) AS open,
    0 AS project
  FROM ${Tables.threads} t LEFT JOIN ${Tables.projects} p ON p.project_id = t.project_id
  UNION ALL
  SELECT workspace_root, NULL, NULL, 1, 1 FROM ${Tables.projects} WHERE deleted_at IS NULL`;

const opened = (file: string) => {
  const hasLog = existsSync(`${file}-wal`);

  if (hasLog && !existsSync(`${file}-shm`)) {
    throw new Error("reading it now would write beside it");
  }

  return new Database(
    `${pathToFileURL(file).href}${hasLog ? "" : "?immutable=1"}`,
    constants.SQLITE_OPEN_READONLY + constants.SQLITE_OPEN_URI
  );
};

const rowsOf = (file: string) => {
  const db = opened(file);

  try {
    return Option.getOrNull(
      Schema.decodeUnknownOption(Rows)(db.query(EVERY_PLACE).all())
    );
  } finally {
    db.close();
  }
};

export const worktreesOf = (t3: string) => path.join(t3, "worktrees");

/**
 * T3 Code's threads and projects as its folder `t3` holds them. Opening a database that no T3 Code
 * has open leaves two files beside it, so such a one is read as a file that nobody writes.
 */
export const t3In = (t3: string) => {
  const file = path.join(t3, "userdata", "statev2.sqlite");

  if (!existsSync(file)) {
    return {
      threads: [],
      projects: [],
      orphans: realOf(worktreesOf(t3)),
    } satisfies T3Here;
  }

  const rows = orNull(() => rowsOf(file));

  if (rows === null) {
    return { threads: null, projects: [], orphans: null } satisfies T3Here;
  }

  const placed = rows.flatMap(({ open, place, project, pull, title }) =>
    place === null
      ? []
      : [
          {
            title,
            pull,
            place: realOf(place),
            isOpen: open === 1,
            isProject: project === 1,
          },
        ]
  );

  return {
    orphans: null,
    threads: placed,
    projects: placed.flatMap(({ isProject, place }) =>
      isProject ? [place] : []
    ),
  } satisfies T3Here;
};

export const threadsAt = (threads: readonly Thread[], dir: string) =>
  threads.filter(({ place }) => isIn(place, dir));
