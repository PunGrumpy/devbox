import { beforeAll, describe, expect, test } from "bun:test";
import path from "node:path";

import { Schema } from "effect";

import { readJson } from "./support/json.ts";

const ROOT = path.resolve(import.meta.dir, "../../..");

const loadedBy = (entry: string) => {
  const ran = Bun.spawnSync(
    [
      process.execPath,
      "--no-env-file",
      "--config=/dev/null",
      "-e",
      "await import(process.argv[1]); console.log(JSON.stringify(Object.keys(require.cache)));",
      path.join(ROOT, entry),
    ],
    { cwd: "/", stdin: "ignore" }
  );

  return readJson(Schema.Array(Schema.String), ran.stdout.toString());
};

const from = (modules: readonly string[], part: string) =>
  modules.filter((file) => file.includes(`/node_modules/${part}/`));

const ENTRIES = ["packages/cli/src/cli.ts", "packages/daemon/src/main.ts"];

describe.each(ENTRIES)("%s starts", (entry) => {
  let loaded: readonly string[] = [];

  beforeAll(() => {
    loaded = loadedBy(entry);
  });

  test("without what only signs people in", () => {
    expect(loaded).toContain(path.join(ROOT, entry));

    for (const part of ["better-auth", "@better-auth/core", "kysely", "zod"]) {
      expect(from(loaded, part)).toEqual([]);
    }
  });

  test("with none of the servers and workers Bun's platform also has", () => {
    const names = from(loaded, "@effect/platform-bun").map((file) =>
      path.basename(file, ".js")
    );

    expect(names).toContain("BunServices");
    expect(names).not.toContain("BunHttpServer");
    expect(names).not.toContain("BunRedis");
    expect(names).not.toContain("BunWorker");
  });
});
