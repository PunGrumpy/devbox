import path from "node:path";

import { Effect, FileSystem, Option, Result, Schema } from "effect";

import { absolutePath } from "./paths.ts";
import { Backup, workedAt } from "./vitals.ts";

export const backupPaths = (home: string) => {
  const dir = path.join(home, ".config", "devbox", "backup");
  const state = path.join(home, ".local", "state", "devbox", "backup");

  return {
    dir,
    sources: path.join(dir, "sources"),
    excludes: path.join(dir, "excludes"),
    env: path.join(dir, "env"),
    state: absolutePath(state),
    stage: absolutePath(path.join(state, "sqlite")),
    generatedExcludes: path.join(state, "sqlite-excludes"),
    lock: path.join(state, "lock"),
    last: path.join(state, "last.json"),
  };
};

const EnvName = Schema.String.pipe(
  Schema.check(Schema.isPattern(/^[A-Za-z_]\w*$/u))
);

export interface ParsedEnv {
  readonly values: Readonly<Record<string, string>>;
  readonly invalid: readonly number[];
}

const unquote = (value: string) => {
  const quote = value.at(0);

  const quoted =
    value.length >= 2 &&
    (quote === '"' || quote === "'") &&
    value.endsWith(quote);

  return quoted ? value.slice(1, -1) : value;
};

export const parseEnv = (text: string) => {
  const values: Record<string, string> = {};
  const invalid: number[] = [];
  text.split("\n").forEach((raw, index) => {
    const line = raw.trim();

    if (line === "" || line.startsWith("#")) {
      return;
    }

    const at = line.indexOf("=");
    const name = at < 1 ? undefined : line.slice(0, at).trim();

    if (
      name === undefined ||
      Result.isFailure(Schema.decodeUnknownResult(EnvName)(name))
    ) {
      invalid.push(index + 1);

      return;
    }

    values[name] = unquote(line.slice(at + 1).trim());
  });

  return { values, invalid } satisfies ParsedEnv;
};

/** Whether the env file's values name a repository, which is what sets backups up on a machine. */
export const namesRepository = ({ values }: Pick<ParsedEnv, "values">) =>
  (values.RESTIC_REPOSITORY ?? "") !== "";

const Last = Schema.fromJsonString(Backup);

const NEVER: Backup = { last: "never" };

const lastBackup = (home: string) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;

    const text = yield* fs
      .readFileString(backupPaths(home).last)
      .pipe(Effect.option);

    return Option.getOrElse(
      Option.flatMap(text, Schema.decodeUnknownOption(Last)),
      () => NEVER
    );
  });

/**
 * How this machine's backups stand, or undefined where none are set up. An env file with a line that
 * cannot be read still counts as set up while it names a repository, and so does an env file this
 * user may not read, since the runs of both fail.
 */
export const backupHere = (home: string) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;

    const env = yield* fs
      .readFileString(backupPaths(home).env)
      .pipe(Effect.result);

    const setUp = Result.match(env, {
      onFailure: ({ reason }) => reason._tag !== "NotFound",
      onSuccess: (text) => namesRepository(parseEnv(text)),
    });

    return setUp ? yield* lastBackup(home) : undefined;
  });

/**
 * Records that a backup run ended at `at`. A run that failed keeps when the last one that worked
 * ended. The file is replaced whole, so a reader never sees half of it.
 */
export const recordBackup = (home: string, worked: boolean, at: string) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const { last: file, state } = backupPaths(home);

    const next: Backup = worked
      ? { last: "ok", at }
      : { at, last: "failed", workedAt: workedAt(yield* lastBackup(home)) };

    yield* fs.makeDirectory(state, { recursive: true });
    yield* fs.writeFileString(
      `${file}.tmp`,
      `${Schema.encodeSync(Last)(next)}\n`
    );
    yield* fs.rename(`${file}.tmp`, file);
  });
