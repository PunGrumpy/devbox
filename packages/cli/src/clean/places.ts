import { mkdirSync } from "node:fs";
import path from "node:path";

import { machineFile, pathsOf } from "@devbox/machine/config.ts";
import { Host } from "@devbox/machine/host.ts";
import { Locations } from "@devbox/machine/locations.ts";
import { Effect, FileSystem, Option, Schema } from "effect";

import { variablesOf } from "./quiet.ts";

/** Where things are on this machine, for the person devbox runs as. */
export interface Places {
  readonly home: string;
  readonly cache: string;
  readonly config: string;
  readonly data: string;
  /** devbox's own folder for clearing: the list, the summary, the record and the lock. */
  readonly own: string;
  /** The table of processes. */
  readonly proc: string;
  /** The folders T3 Code may keep its threads and worktrees in. */
  readonly t3: readonly string[];
}

const SetUp = Schema.fromJsonString(
  Schema.Struct({ data: Schema.String, baseDir: Schema.String })
);

const setUpIn = (home: string) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;

    const setUp = Option.flatMap(
      yield* fs.readFileString(machineFile(home)).pipe(Effect.option),
      Schema.decodeUnknownOption(SetUp)
    );

    const { baseDir, data } = Option.getOrElse(setUp, () => ({
      data: home,
      baseDir: null,
    }));

    return { baseDir, own: path.join(pathsOf(data).logs, "clean") };
  });

/** devbox's own folder for clearing on the machine of the person whose home it is. */
export const ownIn = (home: string) =>
  Effect.map(setUpIn(home), ({ own }) => ({ own }));

export const placesHere = Effect.gen(function* () {
  const { home, liveDb } = yield* Locations;
  const { rootDir } = yield* Host;
  const { baseDir, own } = yield* setUpIn(home);

  const set = yield* variablesOf([
    "XDG_CACHE_HOME",
    "XDG_CONFIG_HOME",
    "XDG_DATA_HOME",
  ]);

  return {
    home,
    own,
    cache: set.XDG_CACHE_HOME ?? path.join(home, ".cache"),
    config: set.XDG_CONFIG_HOME ?? path.join(home, ".config"),
    data: set.XDG_DATA_HOME ?? path.join(home, ".local", "share"),
    proc: path.join(rootDir, "proc"),
    t3: [
      ...new Set([
        path.dirname(path.dirname(liveDb)),
        ...(baseDir === null ? [] : [baseDir]),
      ]),
    ],
  } satisfies Places;
});

/** Makes devbox's own folder, which only this user can open. */
export const makeOwn = ({ own }: Places) =>
  Effect.sync(() => {
    mkdirSync(own, { recursive: true, mode: 0o700 });
  });
