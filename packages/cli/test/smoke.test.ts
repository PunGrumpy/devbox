import { afterAll, beforeAll, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { Schema } from "effect";

import { makeFixture } from "./support/fixture.ts";
import { readJson } from "./support/json.ts";

const DoctorSchema = Schema.Struct({
  schema: Schema.Struct({
    ok: Schema.Boolean,
    missing: Schema.Array(Schema.String),
  }),
});

const buildDir = mkdtempSync(path.join(tmpdir(), "devbox-build-"));
const binary = path.join(buildDir, "devbox");

const runBinary = (env: Record<string, string>, ...args: readonly string[]) => {
  const ran = Bun.spawnSync([binary, ...args], { env, stdin: "ignore" });

  return {
    code: ran.exitCode,
    out: ran.stdout.toString(),
    err: ran.stderr.toString(),
  };
};

let doctor: ReturnType<typeof runBinary>;
let bogus: ReturnType<typeof runBinary>;

beforeAll(() => {
  const build = Bun.spawnSync([
    "bun",
    "build",
    "src/cli.ts",
    "--compile",
    "--outfile",
    binary,
  ]);

  expect(build.exitCode).toBe(0);

  const f = makeFixture();
  const env = { ...f.env, PATH: process.env.PATH ?? "", NO_COLOR: "1" };
  doctor = runBinary(env, "migrate", "doctor", "--db", f.db, "--json");
  bogus = runBinary(env, "migrate", "bogus");
}, 60_000);

afterAll(() => {
  rmSync(buildDir, { recursive: true, force: true });
});

test("the compiled binary runs a command, prints JSON on stdout and exits with the usage code", () => {
  expect(doctor.code).toBe(0);
  expect(readJson(DoctorSchema, doctor.out).schema).toEqual({
    ok: true,
    missing: [],
  });
  expect(doctor.err).toContain("devbox 0.1.0");

  expect(bogus.code).toBe(2);
  expect(bogus.out).toBe("");
  expect(bogus.err).toContain('Error: Unknown subcommand "bogus"');
});
