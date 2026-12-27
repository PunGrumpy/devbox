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

/** A record nobody has asked anything of yet. */
export const emptyRecord = () => recordIn(memorySql());
