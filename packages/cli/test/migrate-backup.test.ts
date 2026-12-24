import { beforeAll, describe, expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";

import { ALPHA, BETA, makeFixture } from "./support/fixture.ts";
import type { Fixture } from "./support/fixture.ts";

const CLI = path.join(import.meta.dir, "..", "src", "cli.ts");

const moveBeta = (f: Fixture) => [
  "migrate",
  "move-threads",
  "--db",
  f.db,
  "--to",
  ALPHA,
  "--from",
  BETA,
  "--apply",
  "--yes",
];

const onFullDisk = async (f: Fixture, args: readonly string[]) => {
  const child = Bun.spawn(
    [
      "sh",
      "-c",
      `trap '' XFSZ; ulimit -f 32; exec "$@"`,
      "sh",
      process.execPath,
      CLI,
      ...args,
    ],
    { env: f.env, stderr: "pipe", stdout: "ignore" }
  );

  const err = await new Response(child.stderr).text();

  return { err, code: await child.exited };
};

describe("a disk with no room for the backup", () => {
  let f: Fixture;
  let before: Buffer;
  let r: Awaited<ReturnType<typeof onFullDisk>>;

  beforeAll(async () => {
    f = makeFixture();
    before = readFileSync(f.db);
    r = await onFullDisk(f, moveBeta(f));
  }, 60_000);

  test("stops the write and leaves nothing that looks like a backup", () => {
    expect(r.code).toBe(1);
    expect(r.err).toContain("quick_check before");
    expect(readFileSync(f.db).equals(before)).toBe(true);
    expect(readdirSync(f.backups)).toEqual([]);
  });

  test("is named as the reason", () => {
    expect(r.err).toMatch(/Error: backup to .* failed: .*disk/u);
  });
});
