import path from "node:path";

import { writeWhole } from "@devbox/machine/write-whole.ts";
import { Effect, FileSystem, Option, Schema } from "effect";

const Names = Schema.fromJsonString(
  Schema.Record(
    Schema.String,
    Schema.Struct({
      gone: Schema.Array(Schema.String),
      taken: Schema.Array(Schema.String),
    })
  )
);

/** The folders of a whole repo's skills that devbox did not add. */
export interface Left {
  /** Something else had their names. */
  readonly taken: readonly string[];
  /** The machine had them from the repo, which holds them no more. */
  readonly gone: readonly string[];
}

/** What devbox left out, by the repo in lower case. */
export type LeftOut = ReadonlyMap<string, Left>;

/**
 * Which skills of the whole repos it added devbox left out. `npx skills` cannot say what a repo holds
 * without fetching it, so this is how a later run knows what to try once a name is free, and what not to
 * look for.
 */
export const leftOutFile = (data: string) =>
  path.join(data, ".config", "devbox", "skills-left-out.json");

export const readLeftOut = (data: string) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;

    const text = yield* fs
      .readFileString(leftOutFile(data))
      .pipe(Effect.option);

    return new Map(
      Object.entries(
        Option.getOrElse(
          Option.flatMap(text, Schema.decodeUnknownOption(Names)),
          () => ({})
        )
      )
    ) satisfies LeftOut;
  });

export const writeLeftOut = (data: string, leftOut: LeftOut) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const file = leftOutFile(data);

    const some = [...leftOut].filter(
      ([, { gone, taken }]) => gone.length + taken.length > 0
    );

    if (some.length === 0) {
      return yield* fs.remove(file, { force: true });
    }

    const text = `${JSON.stringify(Object.fromEntries(some), null, 2)}\n`;
    const now = yield* fs.readFileString(file).pipe(Effect.option);

    if (!Option.contains(now, text)) {
      yield* writeWhole(file, text);
    }
  }).pipe(Effect.ignore);
