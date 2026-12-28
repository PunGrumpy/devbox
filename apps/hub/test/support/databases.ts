import type { Database } from "@/lib/machines";

import { machine } from "./live-page";

/** A database that runs, with one dump and no project, changed by `over`. */
export const database = (name: string, over: Partial<Database> = {}) =>
  ({
    backup: {
      dumps: [{ at: "2026-12-02T03:40:00Z", id: "a1b2c3d4e5f6" }],
      last: { at: "2026-12-02T03:40:00Z", last: "ok" },
      running: false,
    },
    engine: "postgresql",
    image: "sha256:0123",
    last: {
      askedAt: "2026-12-01T09:00:00Z",
      askedBy: "sam",
      endedAt: "2026-12-01T09:01:00Z",
      outcome: "settled",
      step: null,
      why: null,
    },
    name,
    projects: [],
    running: true,
    version: "18",
    volume: `devbox--db-${name}`,
    ...over,
  }) satisfies Database;

/** What was last asked of a database, as one that failed at `step` says it. */
export const failedAt = (step: string, why: string) =>
  ({
    step,
    why,
    askedAt: "2026-12-02T09:00:00Z",
    askedBy: "sam",
    endedAt: "2026-12-02T09:02:00Z",
    outcome: "failed",
  }) satisfies Database["last"];

/** What was last asked of a database, as one on its way at `step` says it. */
export const goingAt = (step: string) =>
  ({
    step,
    askedAt: "2026-12-02T09:00:00Z",
    askedBy: "sam",
    endedAt: null,
    outcome: "settling",
    why: null,
  }) satisfies Database["last"];

/** A machine that lets the hub do `ops` and reports `databases`, or none at all where they are null. */
export const databaseMachine = (
  name: string,
  databases: readonly Database[] | null,
  ops: readonly string[] = ["database", "backup-database", "remove-database"],
  receivedAt = "2026-12-02T10:00:00Z"
) => {
  const host = {
    receivedAt,
    disks: [],
    ops: [...ops],
    ports: [],
    processes: [],
    root: true,
    services: [],
    swap: null,
    updates: null,
  };

  return machine(name, {
    host: databases === null ? host : { ...host, databases: [...databases] },
  });
};

/** `database` as a devboxd that makes no backups reports it. */
export const withoutBackup = (one: Database) => {
  const older = { ...one };

  Reflect.deleteProperty(older, "backup");

  return older;
};
