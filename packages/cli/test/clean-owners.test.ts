import { beforeAll, describe, expect, test } from "bun:test";
import { existsSync, realpathSync } from "node:fs";
import path from "node:path";

import { Effect } from "effect";

import { clearByOwner } from "../src/clean/caches.ts";
import { makeOwn, placesHere } from "../src/clean/places.ts";
import { canLook, inHome, makeHome } from "./support/clean.ts";
import { write } from "./support/files.ts";

const OWNERS = [
  ["npm", "_cacache/content-v2/sha512/aa/bb/x"],
  ["pnpm", "files/00/aa"],
  ["uv", "archive-v0/x/f"],
  ["pip", "http-v2/a/b/c/d/e/abcde"],
  ["go", "00/00aa-a"],
] as const;

const isHere = (name: string) => {
  const file = Bun.which(name);

  return file !== null && path.basename(realpathSync(file)) !== "mise";
};

const storeIn = (dir: string) =>
  Bun.spawnSync(["pnpm", "store", "path", "--store-dir", dir], {
    cwd: path.dirname(dir),
  })
    .stdout.toString()
    .trim();

const SETTINGS = (victim: string) => ({
  "package.json": "{}",
  ".npmrc": `cache=${victim}\nstore-dir=${victim}\n`,
  "uv.toml": `cache-dir = "${victim}"\n`,
  "pip.conf": `[global]\ncache-dir = ${victim}\n`,
});

const clearedBeside = async ([cache, file]: (typeof OWNERS)[number]) => {
  const of = makeHome();

  const [mine = "", victim = ""] = ["mine", "victim"].map((name) =>
    cache === "pnpm"
      ? storeIn(path.join(of.home, name))
      : path.join(of.home, name)
  );

  for (const dir of [mine, victim]) {
    write(path.join(dir, file), "x".repeat(9000));
    write(
      path.join(dir, "CACHEDIR.TAG"),
      "Signature: 8a477f597d28d172789f06886806bc55"
    );
  }

  Object.assign(of.env, {
    GOCACHE: victim,
    PIP_CACHE_DIR: victim,
    UV_CACHE_DIR: victim,
    npm_config_cache: victim,
    npm_config_store_dir: victim,
  });

  const config = path.join(of.home, ".config");
  write(path.join(config, "go", "env"), `GOCACHE=${victim}\n`);

  for (const dir of [
    of.home,
    path.join(config, "pip"),
    path.join(config, "uv"),
    path.join(of.home, ".devbox-logs"),
    path.join(of.home, ".devbox-logs", "clean"),
  ]) {
    for (const [name, text] of Object.entries(SETTINGS(victim))) {
      write(path.join(dir, name), text);
    }
  }

  const isDone = await inHome(
    of,
    Effect.gen(function* () {
      const places = yield* placesHere;
      yield* makeOwn(places);

      return yield* clearByOwner(cache, mine, places);
    })
  );

  return {
    isDone,
    isMineThere: existsSync(path.join(mine, file)),
    isVictimWhole: existsSync(path.join(victim, file)),
  };
};

describe.skipIf(!canLook)("the owner of a cache that is installed here", () => {
  const here = OWNERS.filter(([name]) => isHere(name));

  const cleared = new Map<string, Awaited<ReturnType<typeof clearedBeside>>>();

  beforeAll(async () => {
    const ran = await Promise.all(here.map(clearedBeside));

    for (const [i, [name]] of here.entries()) {
      const each = ran[i];

      if (each !== undefined) {
        cleared.set(name, each);
      }
    }
  }, 30_000);

  for (const [name] of OWNERS) {
    test.skipIf(!isHere(name))(
      `clears the folder it is given, and not the one that settings name: ${name}`,
      () => {
        expect(cleared.get(name)).toEqual({
          isDone: true,
          isMineThere: false,
          isVictimWhole: true,
        });
      }
    );
  }
});
