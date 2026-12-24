import { Aborted } from "@devbox/machine/errors.ts";
import { formatBytes, Output, plural } from "@devbox/machine/output.ts";
import { assertT3Closed } from "@devbox/machine/t3-process.ts";
import type { Scope } from "effect";
import { Data, Effect, Schema } from "effect";
import { SqlClient } from "effect/sql";
import type { SqlError } from "effect/sql";

import { backup, quickCheck, restoreHint, sqliteReason } from "./database.ts";
import type { DbTarget } from "./database.ts";

export type Change = Data.TaggedEnum<{
  MoveThreads: { readonly threads: number; readonly into: string };
  RenameRoot: { readonly project: string; readonly to: string };
}>;

export const Change = Data.taggedEnum<Change>();

const sentence = Change.$match({
  MoveThreads: ({ threads, into }) =>
    `move ${plural(threads, "thread")} into ${into}`,
  RenameRoot: ({ project, to }) => `rename the root of ${project} to ${to}`,
});

const question = Change.$match({
  MoveThreads: ({ threads, into }) =>
    `Move ${plural(threads, "thread")} into ${into}?`,
  RenameRoot: ({ project, to }) => `Rename the root of ${project} to ${to}?`,
});

type Value = number | string;

export interface Expectation {
  readonly what: string;
  readonly expected: Value;
  readonly actual: Effect.Effect<
    Value,
    SqlError.SqlError | Schema.SchemaError,
    SqlClient.SqlClient
  >;
}

interface Mismatch {
  readonly what: string;
  readonly expected: Value;
  readonly actual: Value;
}

export class WriteFailed extends Schema.TaggedError<WriteFailed>()(
  "WriteFailed",
  {
    reason: Schema.String,
    restore: Schema.String,
  }
) {
  override get message() {
    return `write failed: ${this.reason}`;
  }
  get hint() {
    return this.restore;
  }
}

export class VerificationFailed extends Schema.TaggedError<VerificationFailed>()(
  "VerificationFailed",
  {
    mismatches: Schema.Array(
      Schema.Struct({
        what: Schema.String,
        expected: Schema.Union([Schema.Number, Schema.String]),
        actual: Schema.Union([Schema.Number, Schema.String]),
      })
    ),
    restore: Schema.String,
  }
) {
  override get message() {
    const lines = this.mismatches.map(
      (m) =>
        `${m.what} is ${JSON.stringify(m.actual)}, expected ${JSON.stringify(m.expected)}`
    );

    return `verification failed: ${lines.join("; ")}`;
  }
  get hint() {
    return this.restore;
  }
}

export class ChangedMeanwhile extends Schema.TaggedError<ChangedMeanwhile>()(
  "ChangedMeanwhile",
  {}
) {
  override get message() {
    return "the database changed after this command read it, so it was not written";
  }
  get hint() {
    return "run the command again";
  }
}

const dataVersion = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  const [row] = yield* sql<{ data_version: number }>`PRAGMA data_version`;

  return row?.data_version;
});

export interface Plan<E, R> {
  readonly change: Change;
  readonly prepare: Effect.Effect<void, E, R | Scope.Scope>;
  readonly write: Effect.Effect<void, SqlError.SqlError, SqlClient.SqlClient>;
  readonly verify: readonly Expectation[];
}

export interface Mode {
  readonly apply: boolean;
  readonly yes: boolean;
}

export const applyPlan = <E, R>(
  target: DbTarget,
  mode: Mode,
  plan: Plan<E, R>
) =>
  Effect.scoped(
    Effect.gen(function* () {
      const out = yield* Output;

      if (!mode.apply) {
        return yield* out.note(
          `dry run. Re-run with ${out.paint("dim", "--apply")} to ${sentence(plan.change)}.`
        );
      }

      const planned = yield* dataVersion;

      const assertUntouched = Effect.gen(function* () {
        if (target._tag === "Live") {
          yield* assertT3Closed;
        }

        if ((yield* dataVersion) !== planned) {
          return yield* new ChangedMeanwhile();
        }
      });

      if (!mode.yes && !(yield* out.confirm(question(plan.change)))) {
        return yield* new Aborted();
      }

      yield* assertUntouched;
      yield* plan.prepare;
      const sql = yield* SqlClient.SqlClient;

      const [elapsed] = yield* Effect.timed(
        Effect.gen(function* () {
          const before = yield* out.step("quick_check before", quickCheck);

          if (before !== "ok") {
            yield* out.warn(
              `quick_check before the change is not clean: ${before}`
            );
          }

          const saved = yield* out.step("backup", backup(target.path));
          const size = out.paint("dim", `(${formatBytes(saved.bytes)})`);
          yield* out.log(`backup ${saved.path} ${size}`);
          const restore = restoreHint(saved.path, target.path);
          yield* assertUntouched;
          yield* sql
            .withTransaction(plan.write)
            .pipe(
              Effect.mapError(
                (error) =>
                  new WriteFailed({ restore, reason: sqliteReason(error) })
              )
            );

          const checks = [
            ...plan.verify,
            { what: "quick_check", expected: before, actual: quickCheck },
          ];

          const mismatches: Mismatch[] = [];

          for (const check of checks) {
            const actual = yield* check.actual;

            if (actual !== check.expected) {
              mismatches.push({
                what: check.what,
                expected: check.expected,
                actual,
              });
            }
          }

          if (mismatches.length > 0) {
            return yield* new VerificationFailed({ mismatches, restore });
          }
        })
      );

      yield* out.success(
        `${sentence(plan.change)}. Relaunch T3 Code to see the change.`,
        elapsed
      );
    })
  );
