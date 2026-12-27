import { expect, test } from "bun:test";
import {
  chmodSync,
  lstatSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { writeWhole } from "@devbox/machine/write-whole.ts";
import { BunServices } from "@effect/platform-bun";
import { Effect, Option } from "effect";

import "./support/tmp.ts";

const tempDir = () => mkdtempSync(path.join(tmpdir(), "made-up-"));

const modeOf = (file: string) => statSync(file).mode % 0o1000;

const write = async (file: string, mode?: number) => {
  await Effect.runPromise(
    writeWhole(file, "made-up-new", Option.fromUndefinedOr(mode)).pipe(
      Effect.provide(BunServices.layer)
    )
  );
};

test("a secret is its owner's alone, though a run that stopped half way left a file open to all", async () => {
  const dir = tempDir();
  const file = path.join(dir, "token");

  writeFileSync(`${file}.tmp`, "made-up-old");
  chmodSync(`${file}.tmp`, 0o644);
  await write(file, 0o600);

  expect(readFileSync(file, "utf-8")).toBe("made-up-new");
  expect(modeOf(file)).toBe(0o600);
  expect(readdirSync(dir)).toEqual(["token"]);
});

test("a file that is there keeps its mode, and a link to it stays a link", async () => {
  const dir = tempDir();
  const file = path.join(dir, "settings");
  const link = path.join(dir, "link");

  writeFileSync(file, "made-up-old");
  chmodSync(file, 0o640);
  symlinkSync(file, link);
  await write(link, 0o600);

  expect(readFileSync(file, "utf-8")).toBe("made-up-new");
  expect(modeOf(file)).toBe(0o640);
  expect(lstatSync(link).isSymbolicLink()).toBe(true);
});
