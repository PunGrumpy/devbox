import path from "node:path";

import { Effect, FileSystem, Option, Schema } from "effect";

import { runSystemctl } from "./systemd.ts";

const Own = Schema.fromJsonString(
  Schema.Record(Schema.String, Schema.Array(Schema.String))
);

/**
 * What of each app was on the machine before devbox first set the app up, by the app's id: a path
 * that was there, or a user unit that was enabled. It is the person's, so it stays when the app is
 * dropped. A machine set up before there was this file has none.
 */
export const ownFile = (data: string) =>
  path.join(data, ".config", "devbox", "own-apps.json");

export const readOwn = (data: string) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const text = yield* fs.readFileString(ownFile(data)).pipe(Effect.option);

    const own = Option.getOrElse(
      Option.flatMap(text, Schema.decodeUnknownOption(Own)),
      () => ({})
    );

    return new Map<string, readonly string[]>(Object.entries(own));
  });

const writeOwn = (data: string, own: ReadonlyMap<string, readonly string[]>) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const file = ownFile(data);

    const kept = [...own]
      .filter(([, parts]) => parts.length > 0)
      .toSorted(([a], [b]) => a.localeCompare(b));

    const text = `${JSON.stringify(Object.fromEntries(kept), null, 2)}\n`;
    const current = yield* fs.readFileString(file).pipe(Effect.option);

    if (kept.length === 0) {
      return yield* fs.remove(file, { force: true });
    }

    if (!Option.contains(current, text)) {
      yield* fs.makeDirectory(path.dirname(file), { recursive: true });
      yield* fs.writeFileString(`${file}.tmp`, text);
      yield* fs.rename(`${file}.tmp`, file);
    }
  });

const isUnit = (part: string) => !path.isAbsolute(part);

const enabledUnits = Effect.map(
  runSystemctl("user", [
    "list-unit-files",
    "--state=enabled",
    "--no-legend",
    "--plain",
  ]),
  ({ stdout }) =>
    new Set(stdout.split("\n").map((line) => line.trim().split(/\s+/u)[0]))
);

/**
 * Notes which of `parts` are the person's: each app about to be set up for the first time, with the
 * paths and the user units that taking it off would remove. It runs before anything of the app is
 * installed.
 */
export const recordOwn = (
  data: string,
  parts: ReadonlyMap<string, readonly string[]>
) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;

    const enabled = [...parts.values()].flat().some(isUnit)
      ? yield* enabledUnits
      : new Set<string | undefined>();

    const before = yield* readOwn(data);

    const found = yield* Effect.forEach(parts, ([id, names]) =>
      Effect.map(
        Effect.filter(names, (name) =>
          isUnit(name)
            ? Effect.succeed(enabled.has(name))
            : fs.exists(name).pipe(Effect.orElseSucceed(() => false))
        ),
        (there) => [id, there] as const
      )
    );

    yield* writeOwn(data, new Map([...before, ...found]));
  });

/** Forgets what the person had of each app not in `installed`, once taking it off has finished. */
export const forgetOwn = (data: string, installed: readonly string[]) =>
  Effect.flatMap(readOwn(data), (own) =>
    writeOwn(data, new Map([...own].filter(([id]) => installed.includes(id))))
  );
