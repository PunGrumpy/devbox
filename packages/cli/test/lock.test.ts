import { expect, test } from "bun:test";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { lockFile } from "@devbox/machine/lock.ts";
import { Effect } from "effect";

import "./support/tmp.ts";

const tempDir = () => mkdtempSync(path.join(tmpdir(), "made-up-"));

const whyNot = (file: string) => Effect.runSync(Effect.flip(lockFile(file)));

test("a second holder hears that the first one has it, until that lets go", () => {
  const file = path.join(tempDir(), "state", "lock");
  const lock = Effect.runSync(lockFile(file));

  expect(whyNot(file).held).toBe(true);
  lock.close();
  Effect.runSync(lockFile(file)).close();
});

test("a file that cannot be locked is not said to be held by another", () => {
  const file = path.join(tempDir(), "lock");

  writeFileSync(file, "made-up text, not an empty file ".repeat(8));

  expect(whyNot(file).held).toBe(false);
});
