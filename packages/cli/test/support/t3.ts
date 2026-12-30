import { Database } from "bun:sqlite";
import { mkdirSync } from "node:fs";
import path from "node:path";

import { halfHere } from "@devbox/daemon/report.ts";
import { Option } from "effect";
import type { Schema } from "effect";

import { cleanReader } from "../../src/clean/reader.ts";
import { newSkillsReader } from "../../src/machine/skills-here.ts";
import { t3Reader } from "../../src/machine/t3-reader.ts";
import { write } from "./files.ts";
import type { FakeMachine } from "./host.ts";
import { runWith } from "./run.ts";

const SCHEMA_0_1_19_NIGHTLY_20261228 = `
CREATE TABLE projection_projects (
  project_id TEXT PRIMARY KEY, title TEXT NOT NULL, workspace_root TEXT NOT NULL, deleted_at TEXT);
CREATE TABLE orchestration_v2_projection_threads (
  thread_id TEXT PRIMARY KEY, project_id TEXT NOT NULL, title TEXT NOT NULL,
  active_provider_thread_id TEXT, updated_at TEXT NOT NULL, archived_at TEXT, deleted_at TEXT,
  payload_json TEXT NOT NULL, provider_instance_id TEXT);
CREATE TABLE orchestration_v2_projection_runs (
  run_id TEXT PRIMARY KEY, thread_id TEXT NOT NULL, ordinal INTEGER NOT NULL, status TEXT NOT NULL,
  requested_at TEXT NOT NULL, completed_at TEXT, payload_json TEXT NOT NULL);
CREATE TABLE orchestration_v2_projection_runtime_requests (
  runtime_request_id TEXT PRIMARY KEY, thread_id TEXT NOT NULL, status TEXT NOT NULL, payload_json TEXT NOT NULL);
CREATE TABLE orchestration_v2_projection_turn_items (
  turn_item_id TEXT PRIMARY KEY, thread_id TEXT NOT NULL, type TEXT NOT NULL, status TEXT NOT NULL,
  updated_at TEXT NOT NULL, payload_json TEXT NOT NULL);
CREATE TABLE orchestration_v2_projection_nodes (
  node_id TEXT PRIMARY KEY, thread_id TEXT NOT NULL, run_id TEXT, kind TEXT NOT NULL, status TEXT NOT NULL,
  payload_json TEXT NOT NULL);
CREATE TABLE orchestration_v2_projection_provider_threads (
  provider_thread_id TEXT PRIMARY KEY, thread_id TEXT NOT NULL, payload_json TEXT NOT NULL);
`;

type Payload = Readonly<Record<string, Schema.Json>>;

/** A thread as T3 Code's tables hold it. What is left out is what a new, idle thread has. */
export interface FakeThread {
  readonly id: string;
  readonly title?: string;
  readonly project?: string;
  readonly updatedAt?: string;
  readonly archived?: boolean;
  readonly deleted?: boolean;
  readonly payload?: Payload;
  /** Oldest first. */
  readonly runs?: readonly {
    readonly status: string;
    readonly requestedAt?: string;
    readonly payload?: Payload;
  }[];
  readonly requests?: readonly string[];
  readonly items?: readonly {
    readonly type: string;
    readonly status: string;
    readonly updatedAt?: string;
    readonly payload?: Payload;
  }[];
  readonly nodes?: readonly {
    readonly kind: string;
    readonly status: string;
    readonly run?: string;
  }[];
  /** What runs in the background of its open provider thread. */
  readonly tasks?: readonly Payload[];
}

export interface FakeProject {
  readonly title: string;
  readonly root?: string;
  readonly deleted?: boolean;
}

export interface FakeT3 {
  readonly projects?: Readonly<Record<string, FakeProject>>;
  readonly threads?: readonly FakeThread[];
  /** `settings.json`, or none to write no such file. */
  readonly settings?: Schema.Json;
  /** What T3 Code last heard from each provider instance, by its id. */
  readonly caches?: Payload;
  /** The process of its server: this one, which runs, unless given. Null for none recorded. */
  readonly pid?: number | null;
}

export const T3_AT = "2026-12-28T09:00:00.000Z";

const GONE = "2026-12-27T00:00:00.000Z";

/** Where T3 Code keeps its threads under its base directory. */
export const databaseFile = (baseDir: string) =>
  path.join(baseDir, "userdata", "statev2.sqlite");

type Row = Readonly<Record<string, string | number | null>>;

type Insert = (table: string, row: Row) => void;

const goneWhen = (gone = false) => (gone ? GONE : null);

const addThread = (insert: Insert, thread: FakeThread) => {
  const { id } = thread;
  const provider = `provider-of-${id}`;

  insert("orchestration_v2_projection_threads", {
    thread_id: id,
    project_id: thread.project ?? "p1",
    title: thread.title ?? id,
    active_provider_thread_id: provider,
    updated_at: thread.updatedAt ?? T3_AT,
    archived_at: goneWhen(thread.archived),
    deleted_at: goneWhen(thread.deleted),
    payload_json: JSON.stringify(thread.payload ?? {}),
    provider_instance_id: "claudeAgent",
  });

  insert("orchestration_v2_projection_provider_threads", {
    provider_thread_id: provider,
    thread_id: id,
    payload_json: JSON.stringify({
      pendingBackgroundTasks: thread.tasks ?? [],
    }),
  });
};

const addRuns = (insert: Insert, { id, runs = [] }: FakeThread) => {
  for (const [i, run] of runs.entries()) {
    insert("orchestration_v2_projection_runs", {
      run_id: `${id}-run-${i}`,
      thread_id: id,
      ordinal: i + 1,
      status: run.status,
      requested_at: run.requestedAt ?? T3_AT,
      payload_json: JSON.stringify(run.payload ?? { startedAt: T3_AT }),
    });
  }
};

const addSteps = (
  insert: Insert,
  { id, items = [], nodes = [], requests = [] }: FakeThread
) => {
  for (const [i, status] of requests.entries()) {
    insert("orchestration_v2_projection_runtime_requests", {
      status,
      runtime_request_id: `${id}-request-${i}`,
      thread_id: id,
      payload_json: "{}",
    });
  }

  for (const [i, item] of items.entries()) {
    insert("orchestration_v2_projection_turn_items", {
      turn_item_id: `${id}-item-${i}`,
      thread_id: id,
      type: item.type,
      status: item.status,
      updated_at: item.updatedAt ?? T3_AT,
      payload_json: JSON.stringify(item.payload ?? {}),
    });
  }

  for (const [i, node] of nodes.entries()) {
    insert("orchestration_v2_projection_nodes", {
      node_id: `${id}-node-${i}`,
      thread_id: id,
      run_id: node.run ?? null,
      kind: node.kind,
      status: node.status,
      payload_json: "{}",
    });
  }
};

const fill = (
  db: Database,
  { projects = { p1: { title: "devbox" } }, threads = [] }: FakeT3
) => {
  const insert = (table: string, row: Row) => {
    const names = Object.keys(row);

    db.query<Row, (string | number | null)[]>(
      `INSERT INTO ${table} (${names.join(", ")}) VALUES (${names.map(() => "?").join(", ")})`
    ).run(...Object.values(row));
  };

  for (const [id, { deleted, root, title }] of Object.entries(projects)) {
    insert("projection_projects", {
      title,
      project_id: id,
      workspace_root: root ?? `/srv/work/${id}`,
      deleted_at: goneWhen(deleted),
    });
  }

  for (const thread of threads) {
    addThread(insert, thread);
    addRuns(insert, thread);
    addSteps(insert, thread);
  }
};

/** Writes the files of a T3 Code whose base directory is `baseDir`, as its server leaves them. */
export const writeT3 = (baseDir: string, t3: FakeT3 = {}) => {
  mkdirSync(path.join(baseDir, "userdata"), { recursive: true });

  const db = new Database(databaseFile(baseDir), {
    create: true,
    strict: true,
  });

  db.run("PRAGMA journal_mode = WAL");
  db.run(SCHEMA_0_1_19_NIGHTLY_20261228);
  db.transaction(() => {
    fill(db, t3);
  })();
  db.close();

  if (t3.pid !== null) {
    write(
      path.join(baseDir, "userdata", "server-runtime.json"),
      JSON.stringify({ version: 1, pid: t3.pid ?? process.pid })
    );
  }

  if (t3.settings !== undefined) {
    write(
      path.join(baseDir, "userdata", "settings.json"),
      JSON.stringify(t3.settings)
    );
  }

  for (const [id, cache] of Object.entries(t3.caches ?? {})) {
    write(path.join(baseDir, "caches", `${id}.json`), JSON.stringify(cache));
  }
};

/** What T3 Code keeps of a provider instance that is signed in, with its login beside it. */
export const signedInCache = (driver: string, over: Payload = {}) => ({
  driver,
  enabled: true,
  installed: true,
  status: "ready",
  checkedAt: T3_AT,
  auth: {
    status: "authenticated",
    type: "Claude Max",
    label: "Claude Max Subscription",
    email: "someone@example.com",
    workspaceId: "org-0f1e2d3c",
  },
  usageLimits: {
    checkedAt: T3_AT,
    windows: [
      {
        id: "session",
        kind: "session",
        label: "Session",
        usedPercent: 12,
        resetsAt: "2026-12-28T12:00:00.000Z",
      },
      {
        id: "weekly",
        kind: "weekly",
        label: "Weekly",
        usedPercent: 96,
        resetsAt: "2027-01-01T00:00:00.000Z",
      },
    ],
  },
  ...over,
});

export const signedOutCache = (driver: string) => ({
  driver,
  enabled: true,
  installed: true,
  status: "warning",
  checkedAt: T3_AT,
  auth: { status: "unauthenticated" },
});

/** What the workspace agent and a spoke read `m` with. */
export const optionsFor = (m: FakeMachine) => ({
  devbox: { version: "0.1.0", commit: null },
  doctor: () => Option.none(),
  home: m.home,
  t3: Option.none(),
  t3Host: "127.0.0.1",
  t3Port: 3773,
  skillsReader: newSkillsReader(),
  cleanReader,
  t3Reader,
});

/** The line the workspace agent on `m` sends devboxd. */
export const halfLineOf = async (m: FakeMachine) => {
  const { value } = await runWith(m, halfHere(optionsFor(m)));

  return Option.getOrThrow(value);
};
