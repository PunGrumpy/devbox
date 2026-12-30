import path from "node:path";

import { claudeHomesBeside } from "@devbox/daemon/agents/here.ts";
import { t3BaseDir } from "@devbox/daemon/t3-reader.ts";
import { lastSetUp } from "@devbox/machine/config.ts";
import { exists, expandHome } from "@devbox/machine/paths.ts";
import { Effect, FileSystem, Option } from "effect";

import { isFolder, realOf } from "../clean/folder.ts";
import { claudeHomes, defaultClaudeHome } from "./instructions.ts";
import { t3SettingsPath } from "./plan.ts";
import { t3Reader } from "./t3-reader.ts";

const USUAL = "claudeAgent";

/** A Claude home of this machine, and the account that uses it. */
export interface Home {
  /** The `id` of its account in T3 Code, else the name it goes by. */
  readonly account: string;
  readonly dir: string;
}

const once = (homes: readonly Home[], also: readonly Home[]) => {
  const all = [...homes];

  for (const home of also) {
    if (!all.some(({ dir }) => realOf(dir) === realOf(home.dir))) {
      all.push(home);
    }
  }

  return all;
};

/**
 * The Claude homes the hub lists the skills of: every one T3 Code has, the one Claude Code uses by
 * itself, and each that stands beside it as `~/.claude-<name>`. One that is no folder is left out.
 */
export const claudeHomesHere = (home: string) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const baseDir = yield* t3BaseDir(home);
    const setUp = yield* lastSetUp(home);

    const data = Option.match(setUp, {
      onNone: () => home,
      onSome: (each) => each.data,
    });

    const usual = defaultClaudeHome(data);

    const settings = yield* fs
      .readFileString(t3SettingsPath(baseDir))
      .pipe(Effect.option);

    const places = yield* t3Reader.places(baseDir);

    const inT3 = places.flatMap((place) =>
      place.driver !== "claudeAgent" ||
      (place.dir === null && place.home === "own")
        ? []
        : [
            {
              account: place.id,
              dir:
                place.dir === null
                  ? usual
                  : path.resolve(expandHome(place.dir, home)),
            },
          ]
    );

    const known = new Set(claudeHomes(settings, home, data).map(realOf));

    const beside = yield* Effect.filter(
      yield* claudeHomesBeside(home),
      ({ dir }) =>
        known.has(realOf(dir))
          ? Effect.succeed(false)
          : exists(path.join(dir, ".claude.json"))
    );

    return once(inT3, [{ account: USUAL, dir: usual }, ...beside]).filter(
      ({ dir }) => isFolder(realOf(dir))
    );
  });
