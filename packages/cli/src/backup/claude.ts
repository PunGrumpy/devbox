import { createHash } from "node:crypto";
import path from "node:path";

import type { Source } from "@devbox/machine/backup-plan.ts";
import { fsFailed } from "@devbox/machine/backup-run.ts";
import { MachineFile, machineFile } from "@devbox/machine/config.ts";
import { absolutePath, isUnderRoot } from "@devbox/machine/paths.ts";
import { Effect, FileSystem, Option, Schema } from "effect";

import {
  claudeHomes,
  defaultClaudeHome,
  isT3Settings,
} from "../machine/instructions.ts";
import { t3SettingsPath } from "../machine/plan.ts";

/** The folders the last `devbox up` set, or the defaults when its file cannot be read. */
export const foldersOf = (home: string) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;

    const text = yield* fs
      .readFileString(machineFile(home))
      .pipe(Effect.option);

    return Option.match(
      Option.flatMap(
        text,
        Schema.decodeUnknownOption(Schema.fromJsonString(MachineFile))
      ),
      {
        onNone: () => ({ data: home, baseDir: path.join(home, ".t3") }),
        onSome: ({ baseDir, data }) => ({ data, baseDir }),
      }
    );
  });

const nameOf = (dir: string) => {
  const word = path
    .basename(dir)
    .replace(/^[^A-Za-z0-9]+/u, "")
    .replaceAll(/[^\w.-]/gu, "-");

  const hash = createHash("sha256").update(dir).digest("hex").slice(0, 8);

  return `${word === "" ? "claude" : word}-${hash}`;
};

/**
 * The Claude homes in the T3 Code settings under `root`, except `$DATA/.claude` and any that holds
 * `home`. A name comes from the path alone, so it stays when another home is added. `unread` is the
 * settings file when devbox cannot parse it.
 */
export const claudeSources = (home: string, root = "/") =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const { baseDir, data } = yield* foldersOf(home);
    const file = path.join(root, t3SettingsPath(baseDir));

    const settings = yield* fs.readFileString(file).pipe(
      Effect.map(Option.some),
      Effect.catchIf(
        (error) => error.reason._tag === "NotFound",
        () => Effect.succeed(Option.none<string>())
      ),
      Effect.mapError(fsFailed)
    );

    const own = path.resolve(defaultClaudeHome(data));

    const homes = claudeHomes(settings, home, data)
      .filter((dir) => path.isAbsolute(dir))
      .map((dir) => absolutePath(dir))
      .filter((dir) => dir !== own && !isUnderRoot(home, dir))
      .map((dir) => ({ name: nameOf(dir), path: dir }) satisfies Source);

    return {
      homes,
      unread: Option.map(
        Option.filter(settings, (text) => !isT3Settings(text)),
        () => file
      ),
    };
  });

/** What Claude Code can download again. */
export const claudeCaches = (homes: readonly Source[]) =>
  homes.flatMap(({ path: dir }) => [
    path.join(dir, "plugins", "cache"),
    path.join(dir, "plugins", ".trash"),
  ]);
