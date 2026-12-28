import path from "node:path";

import { Effect, FileSystem, Option } from "effect";

/** What `owedFile` calls T3 Code's restart, whichever unit or process runs it. */
export const OWED_T3 = "t3";

/** What `owedFile` calls the setup that runs after T3 Code starts. */
export const OWED_SETUP = "setup";

/** What `owedFile` calls the dependencies of the devbox code a `devbox update` pulls. */
export const OWED_DEPENDENCIES = "dependencies";

const MOVE = "move to ";

/** What `owedFile` calls the rest of a move to another `--data`. */
export const owedMove = (data: string) => `${MOVE}${data}`;

/** The `--data` a move that did not finish was going to. */
export const moveOwed = (names: ReadonlySet<string>) =>
  Option.fromUndefinedOr(
    [...names].find((name) => name.startsWith(MOVE))?.slice(MOVE.length)
  );

/**
 * What a `devbox up` or a `devbox update` has begun and not finished, one name a line: a unit whose
 * file or program it changes and has yet to restart, `OWED_T3`, `OWED_SETUP`, `OWED_DEPENDENCIES`
 * and `owedMove`. It is written before the change and loses a name once that is done, so when a
 * run stops between the two, the next one, which finds the change in place, still finishes it.
 */
export const owedFile = (home: string) =>
  path.join(home, ".config", "devbox", "owed");

export const readOwed = (home: string) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;

    const text = yield* fs
      .readFileString(owedFile(home))
      .pipe(Effect.orElseSucceed(() => ""));

    return new Set(text.split("\n").filter((line) => line !== ""));
  });

/** Makes `names` all this machine is owed. */
export const writeOwed = (home: string, names: ReadonlySet<string>) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const file = owedFile(home);
    const now = yield* readOwed(home);

    if (now.size === names.size && now.isSubsetOf(names)) {
      return;
    }

    if (names.size === 0) {
      return yield* fs.remove(file, { force: true });
    }

    yield* fs.makeDirectory(path.dirname(file), { recursive: true });
    yield* fs.writeFileString(`${file}.tmp`, `${[...names].join("\n")}\n`);
    yield* fs.rename(`${file}.tmp`, file);
  });

export const owe = (home: string, name: string) =>
  Effect.flatMap(readOwed(home), (now) =>
    writeOwed(home, new Set([...now, name]))
  );

/** Notes that `name` is done. A note it cannot take away means the next run does it once more. */
export const settle = (home: string, name: string) =>
  Effect.flatMap(readOwed(home), (now) =>
    writeOwed(home, now.difference(new Set([name])))
  ).pipe(Effect.ignore);
