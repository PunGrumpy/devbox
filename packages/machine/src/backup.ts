import path from "node:path";

import { Result, Schema } from "effect";

import { absolutePath } from "./paths.ts";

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
