import { Database } from "bun:sqlite";

import { recordIn } from "../../src/hub/record.ts";
import type { Sql } from "../../src/hub/record.ts";

/** SQLite in memory, as a Durable Object and the hub on a machine each have one of their own. */
export const memorySql = () => {
  const database = new Database(":memory:");

  return ((statement, ...values) =>
    database
      .query<object, (string | number | null)[]>(statement)
      .all(...values)) satisfies Sql;
};

/** A record nobody has asked anything of yet. */
export const emptyRecord = () => recordIn(memorySql());
