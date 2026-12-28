import { Array as Arr } from "effect";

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

/** Asks a table that `made` makes when it is first used. `one` gives the first row of an answer. */
export const tableIn = <Row>(
  sql: Sql,
  made: string,
  rowsOf: (rows: readonly object[]) => readonly Row[]
) => {
  const ready = madeOnce(() => {
    sql(made);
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
