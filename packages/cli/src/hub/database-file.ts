import { Database } from "bun:sqlite";
import { chmodSync, mkdirSync } from "node:fs";
import path from "node:path";

import type { HubDatabase } from "./record.ts";

const OWNER_MODE = 0o600;

/** Where the hub on a machine keeps its record and the people who may use it. */
export const databaseFile = (home: string) =>
  path.join(home, ".local", "state", "devbox", "hub.sqlite");

const opened = (file: string) => {
  mkdirSync(path.dirname(file), { recursive: true });
  const database = new Database(file);

  try {
    chmodSync(file, OWNER_MODE);
    database.run("PRAGMA busy_timeout = 2000");

    return database;
  } catch (error) {
    database.close();
    throw error;
  }
};

/**
 * SQLite in `file`, which only its owner reads. It is opened at the first statement, so a hub whose
 * disk is full still starts and shows its machines, and opens it once there is room.
 */
export const databaseIn = (file: string) => {
  let database: Database | undefined;

  const open = () => {
    database ??= opened(file);

    return database;
  };

  return {
    sql: (statement, ...values) =>
      open()
        .query<object, (string | number | null)[]>(statement)
        .all(...values),
    atomically: (write) => open().transaction(write).immediate(),
  } satisfies HubDatabase;
};
