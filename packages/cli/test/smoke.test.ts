import { afterAll, beforeAll, expect, test } from "bun:test";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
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

const source = path.join(import.meta.dir, "../src/cli.ts");

const inShell = (script: string) => {
  const ran = Bun.spawnSync(["sh", "-c", script, binary, source], {
    env: { HOME: buildDir, PATH: process.env.PATH ?? "", NO_COLOR: "1" },
    cwd: buildDir,
    stdin: "ignore",
  });

  return { code: ran.exitCode, err: ran.stderr.toString() };
};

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
let folderGone: ReturnType<typeof inShell>;
let diskFull: ReturnType<typeof inShell>;
let readerGone: ReturnType<typeof inShell>;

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
  folderGone = inShell(
    'mkdir gone && cd gone && rmdir ../gone && bun "$1" --help'
  );
  diskFull = inShell('"$0" --help >/dev/full');
  readerGone = inShell('"$0" --help | true');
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

test("a folder that is gone is said in words, with what to do", () => {
  expect(folderGone).toEqual({
    code: 1,
    err: "Error: the folder this shell is in is gone\n> run `cd`, then this command again\n",
  });
});

test.skipIf(!existsSync("/dev/full"))(
  "a full disk under the output is one line and a failure",
  () => {
    expect(diskFull.code).toBe(1);
    expect(diskFull.err).toMatch(
      /^Error: the output could not be written: .*\n$/u
    );
  }
);

test("a reader that stops early, such as head, hears nothing", () => {
  expect(readerGone).toEqual({ code: 0, err: "" });
});
