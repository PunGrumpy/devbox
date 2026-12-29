import { beforeAll, describe, expect, test } from "bun:test";
import { mkdtempSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { BunServices } from "@effect/platform-bun";
import { Effect, Schema } from "effect";

import { hubSecrets, keyFile } from "../src/hub/secrets.ts";
import { readJson } from "./support/json.ts";

const RACER = path.join(import.meta.dir, "support/key-race.ts");
const HUBS = 8;
const HOMES = 150;
const START_MS = 1500;

const Keys = Schema.Array(Schema.String);

describe("many hubs that start at once on a new machine", () => {
  const base = mkdtempSync(path.join(tmpdir(), "hub-key-"));

  const homes = Array.from({ length: HOMES }, (_, i) =>
    path.join(base, `home-${i}`)
  );

  let said: readonly (readonly string[])[] = [];

  beforeAll(async () => {
    const at = String(Date.now() + START_MS);

    said = await Promise.all(
      Array.from({ length: HUBS }, async () => {
        const hub = Bun.spawn([process.execPath, RACER, at, ...homes], {
          stderr: "inherit",
          stdout: "pipe",
        });

        return readJson(Keys, await new Response(hub.stdout).text());
      })
    );
  }, 30_000);

  test("all have the one key, and none reads a part of it", () => {
    const [first = [], ...others] = said;

    expect(first.filter((key) => !/^[\w-]{43,}$/u.test(key))).toEqual([]);
    expect(others).toEqual(others.map(() => first));
    expect(new Set(first).size).toBe(HOMES);
  });

  test("leave the key's file alone in its folder, for its owner to read", () => {
    for (const home of homes) {
      expect(readdirSync(path.dirname(keyFile(home)))).toEqual(["hub-key"]);
      expect(statSync(keyFile(home)).mode % 0o1000).toBe(0o600);
    }
  });
});

test("a hub that cannot write its key says which file that is", async () => {
  const home = path.join(mkdtempSync(path.join(tmpdir(), "hub-key-")), "home");

  writeFileSync(home, "not a folder");

  const { message } = await Effect.runPromise(
    hubSecrets(home).pipe(Effect.flip, Effect.provide(BunServices.layer))
  );

  expect(message).toBe(`cannot read or create ${keyFile(home)}`);
});
