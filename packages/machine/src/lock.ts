import { Database, SQLiteError } from "bun:sqlite";
import { closeSync, mkdirSync, openSync } from "node:fs";
import path from "node:path";

import { Effect, Schema } from "effect";

/** `held` says whether another process holds the lock. Otherwise the file cannot be locked at all. */
export class LockFailed extends Schema.TaggedError<LockFailed>()("LockFailed", {
  held: Schema.Boolean,
  message: Schema.String,
}) {}

/**
 * Locks `file`, which it makes when it is not there, until what it gives is closed, and fails at
 * once when another process holds it. The lock is SQLite's on an empty file, which the kernel lets
 * go of when the process that holds it dies, so a killed one holds up nothing.
 */
export const lockFile = (file: string) =>
  Effect.try({
    try: () => {
      mkdirSync(path.dirname(file), { recursive: true });
      closeSync(openSync(file, "a", 0o600));
      const lock = new Database(file);

      try {
        lock.run("BEGIN EXCLUSIVE");

        return lock;
      } catch (error) {
        lock.close();
        throw error;
      }
    },
    catch: (error) =>
      new LockFailed({
        held: error instanceof SQLiteError && error.code === "SQLITE_BUSY",
        message: error instanceof Error ? error.message : String(error),
      }),
  });
