import { Array as Arr, Schema } from "effect";

import type { Sql } from "./record.ts";

/** Runs `make` at the first call, and again at the next one only when it threw. */
export const madeOnce = (make: () => void) => {
  let isMade = false;

  return () => {
    if (!isMade) {
      make();
      isMade = true;
    }
  };
};

const named = Schema.decodeUnknownSync(
  Schema.Array(Schema.Struct({ name: Schema.String }))
);

/** Columns a table did not have at first, each with its type and what an older row has there. */
export interface Later {
  readonly table: string;
  readonly columns: Readonly<Record<string, string>>;
}

/** Gives a table the columns it does not have yet. */
export const addLater = (sql: Sql, { columns, table }: Later) => {
  const has = new Set(
    named(sql(`PRAGMA table_info(${table})`)).map(({ name }) => name)
  );

  for (const [name, kind] of Object.entries(columns)) {
    if (!has.has(name)) {
      sql(`ALTER TABLE ${table} ADD COLUMN ${name} ${kind}`);
    }
  }
};

/**
 * Asks a table that `made` makes when it is first used, and that then gets the columns of `later` it
 * does not have yet. `one` gives the first row of an answer.
 */
export const tableIn = <Row>(
  sql: Sql,
  made: string,
  rowsOf: (rows: readonly object[]) => readonly Row[],
  later?: Later
) => {
  const ready = madeOnce(() => {
    sql(made);

    if (later !== undefined) {
      addLater(sql, later);
    }
  });

  const reading = (...asked: Parameters<Sql>) => {
    ready();

    return sql(...asked);
  };

  const asking = (...asked: Parameters<Sql>) => rowsOf(reading(...asked));

  return {
    reading,
    asking,
    one: (...asked: Parameters<Sql>) => Arr.head(asking(...asked)),
  };
};
