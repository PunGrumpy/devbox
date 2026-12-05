import path from "node:path";

import { Effect, FileSystem } from "effect";

import { Output } from "../output.ts";
import { AppFailed } from "./apps.ts";
import { Host } from "./host.ts";

export const HERDR_INSTALLER = "https://herdr.dev/install.sh";

const FIVE_MINUTES = 300_000;

/** Where herdr's installer puts it. */
export const herdrBin = (home: string) =>
  path.join(home, ".local", "bin", "herdr");

/** herdr is a terminal program with no server, so there is nothing to start. It updates itself with `herdr update`. */
export const ensureHerdr = (home: string) =>
  Effect.gen(function* () {
    const host = yield* Host;
    const fs = yield* FileSystem.FileSystem;
    const out = yield* Output;

    const present = Effect.gen(function* () {
      if (yield* host.which("herdr")) {
        return true;
      }

      return yield* fs
        .exists(herdrBin(home))
        .pipe(Effect.orElseSucceed(() => false));
    });

    if (yield* present) {
      return 0;
    }

    const script = yield* host.run(["curl", "-fsSL", HERDR_INSTALLER]);

    if (script.code !== 0) {
      return yield* new AppFailed({
        id: "herdr",
        message: `curl ${HERDR_INSTALLER} exited with ${script.code}`,
        hint: script.stderr.trim() || undefined,
      });
    }

    const ran = yield* host.run(["sh"], {
      stdin: script.stdout,
      timeoutMs: FIVE_MINUTES,
    });

    if (ran.code !== 0) {
      return yield* new AppFailed({
        id: "herdr",
        message: `herdr's installer exited with ${ran.code}`,
        hint: ran.stderr.trim() || undefined,
      });
    }

    if (!(yield* present)) {
      return yield* new AppFailed({
        id: "herdr",
        message: `herdr's installer ran, and there is no herdr on PATH or in ${herdrBin(home)}`,
      });
    }

    yield* out.check(
      true,
      `installed herdr in ${path.dirname(herdrBin(home))}`
    );

    return 1;
  });

/** Deletes the herdr its installer put in `~/.local/bin`. A herdr from elsewhere on PATH, and herdr's settings, stay. */
export const removeHerdr = (home: string) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const out = yield* Output;

    if (
      !(yield* fs
        .exists(herdrBin(home))
        .pipe(Effect.orElseSucceed(() => false)))
    ) {
      return 0;
    }

    yield* fs.remove(herdrBin(home));
    yield* out.check(
      true,
      `removed herdr from ${path.dirname(herdrBin(home))}`
    );

    return 1;
  }).pipe(
    Effect.catchTag("PlatformError", (error) =>
      Effect.fail(new AppFailed({ id: "herdr", message: error.message }))
    )
  );
