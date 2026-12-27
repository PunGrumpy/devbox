import { Database } from "bun:sqlite";

import { recordIn } from "../../src/hub/record.ts";
import type { HubDatabase, Sql } from "../../src/hub/record.ts";

/** SQLite in memory, as a Durable Object and the hub on a machine each have one of their own. */
export const memorySql = () => {
  const database = new Database(":memory:");

  return ((statement, ...values) =>
    database
      .query<object, (string | number | null)[]>(statement)
      .all(...values)) satisfies Sql;
};

/** `sql` with writes that are kept together or not at all, also one inside another. */
export const databaseOver = (sql: Sql) =>
  ({
    sql,
    atomically: (write) => {
      sql("SAVEPOINT atomically");

      try {
        const made = write();
        sql("RELEASE atomically");

        return made;
      } catch (error) {
        sql("ROLLBACK TO atomically");
        sql("RELEASE atomically");

        throw error;
      }
    },
  }) satisfies HubDatabase;

const WRITES = /^(?:INSERT|UPDATE|DELETE)/u;

/** `memorySql` on a disk that can fill. While it is full it answers reads and refuses each write. */
export const fillingSql = () => {
  const inMemory = memorySql();
  let isFull = false;

  const sql: Sql = (statement, ...values) => {
    if (isFull && WRITES.test(statement)) {
      throw new Error("database or disk is full");
    }

    return inMemory(statement, ...values);
  };

  return {
    sql,
    fill: (full: boolean) => {
      isFull = full;
    },
  };
};

/** A record nobody has asked anything of yet. */
export const emptyRecord = () => recordIn(databaseOver(memorySql()));
