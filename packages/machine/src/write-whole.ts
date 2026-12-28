import { randomBytes } from "node:crypto";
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

/**
 * Writes `text` to `file`, which its owner alone reads, all at once, where there is no such file, and
 * says whether it did. One that is there stays as it is, also when it came while this wrote.
 */
export const writeNew = (file: string, text: string) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const temp = `${file}.${randomBytes(9).toString("base64url")}`;

    yield* fs.makeDirectory(path.dirname(file), {
      recursive: true,
      mode: 0o700,
    });

    return yield* fs
      .writeFileString(temp, text, { flag: "wx", mode: 0o600 })
      .pipe(
        Effect.andThen(fs.link(temp, file)),
        Effect.as(true),
        Effect.catchIf(
          ({ reason }) => reason._tag === "AlreadyExists",
          () => Effect.succeed(false)
        ),
        Effect.ensuring(fs.remove(temp, { force: true }).pipe(Effect.ignore))
      );
  });
