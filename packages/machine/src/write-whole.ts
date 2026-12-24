import path from "node:path";

import { Effect, FileSystem, Option } from "effect";

/**
 * Writes `text` to `file` all at once or not at all, so a run that stops halfway, or a full disk,
 * leaves the file as it was. A link stays, and what it points at is written. A file that is there
 * keeps its mode, and a new one gets `mode`.
 */
export const writeWhole = (
  file: string,
  text: string,
  mode: Option.Option<number> = Option.none()
) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;

    const target = yield* fs
      .realPath(file)
      .pipe(Effect.orElseSucceed(() => file));

    const temp = `${target}.tmp`;
    const now = yield* fs.stat(target).pipe(Effect.option);
    const had = Option.map(now, (stat) => stat.mode % 0o1000);
    const wanted = Option.orElse(had, () => mode);

    yield* fs.makeDirectory(path.dirname(target), { recursive: true });
    yield* fs.remove(temp, { force: true });

    yield* fs
      .writeFileString(
        temp,
        text,
        Option.isSome(wanted) ? { mode: wanted.value } : {}
      )
      .pipe(
        Effect.andThen(
          Option.isSome(had) ? fs.chmod(temp, had.value) : Effect.void
        ),
        Effect.andThen(fs.rename(temp, target)),
        Effect.tapError(() =>
          fs.remove(temp, { force: true }).pipe(Effect.ignore)
        )
      );
  });
