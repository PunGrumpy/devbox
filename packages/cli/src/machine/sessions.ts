import path from "node:path";

import { plural } from "@devbox/machine/output.ts";
import { absolutePath } from "@devbox/machine/paths.ts";
import { Effect, FileSystem, Option } from "effect";
import { SqlClient } from "effect/sql";

import { count, databaseLayer, Tables } from "../migrate/database.ts";

/**
 * How many agent sessions the T3 Code on `baseDir` has open, from T3's own database: 0 where it has
 * none yet, and none where the database does not say, as when a new T3 Code keeps them elsewhere.
 */
export const openSessions = (baseDir: string) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;

    const file = absolutePath(path.join(baseDir, "userdata", "statev2.sqlite"));

    if (!(yield* fs.exists(file).pipe(Effect.orElseSucceed(() => false)))) {
      return Option.some(0);
    }

    return yield* Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;

      return yield* count(
        sql`SELECT count(*) AS n FROM ${sql(Tables.sessions)} WHERE status <> 'stopped'`
      );
    }).pipe(Effect.provide(databaseLayer(file, "read")), Effect.option);
  });

/** Those sessions in words, such as "the 3 agent sessions open there". */
export const sessionsInWords = (open: Option.Option<number>) =>
  Option.match(open, {
    onNone: () => "every agent session open there",
    onSome: (n) =>
      n === 1
        ? "the agent session open there"
        : `the ${plural(n, "agent session")} open there`,
  });
