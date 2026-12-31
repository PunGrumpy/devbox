import path from "node:path";

import {
  Array as Arr,
  Effect,
  FileSystem,
  Option,
  Result,
  Schema,
} from "effect";

import { UsageError } from "./errors.ts";
import { Output } from "./output.ts";
import { writeWhole } from "./write-whole.ts";

/** A list a person picks from, such as the agent CLIs or the apps, saved as `{"<noun>s": [...]}`. */
export interface Registry<Id extends string> {
  /** What one entry is called: `agent` names the flag `--agents` and the key `agents`. */
  readonly noun: string;
  /** Every id, in display order. */
  readonly ids: readonly Id[];
  readonly nameOf: (id: Id) => string;
  /** A list to suggest when there is no terminal to pick on, such as `claude,codex`. */
  readonly example: string;
  /**
   * For a registry that takes more than `ids`: the id a word names, or why it names none, as the end
   * of a sentence that starts with the word.
   */
  readonly read?: (word: string) => Result.Result<Id, string>;
}

const readWord = <Id extends string>(registry: Registry<Id>, word: string) => {
  const known = registry.ids.find((id) => id === word);

  if (known !== undefined) {
    return Result.succeed(known);
  }

  return registry.read === undefined || word === ""
    ? Result.fail<string | null>(null)
    : Result.mapError(registry.read(word), (why): string | null => why);
};

/** Each id once: the registry's own in display order, then any others by the alphabet. */
export const inOrder = <Id extends string>(
  registry: Registry<Id>,
  ids: Iterable<Id>
) => {
  const wanted = new Set(ids);
  const own = registry.ids.filter((id) => wanted.has(id));

  return [
    ...own,
    ...[...wanted].filter((id) => !registry.ids.includes(id)).toSorted(),
  ];
};

/**
 * `pick`, `none`, or a comma list of ids. The failure starts with "Expected", so Effect's CLI prints
 * it after the flag and value as it is, and names the bad word last.
 */
export const parseIdsFlag = <Id extends string>(
  registry: Registry<Id>,
  text: string
) => {
  if (text.trim() === "pick") {
    return Result.succeed<"pick" | readonly Id[]>("pick");
  }

  if (text.trim() === "none") {
    return Result.succeed<"pick" | readonly Id[]>([]);
  }

  const others =
    registry.read === undefined ? "" : ", or another name mise has";
  const expected = `Expected pick, none, or a comma list of ${registry.ids.join(", ")}${others}.`;
  const ids: Id[] = [];

  for (const word of text.split(",").map((each) => each.trim())) {
    const read = readWord(registry, word);

    if (Result.isFailure(read)) {
      if (word === "") {
        return Result.fail(`${expected} One ${registry.noun} name is empty.`);
      }

      return Result.fail(
        read.failure === null
          ? `${expected} devbox has no ${registry.noun} "${word}".`
          : `${expected} "${word}" ${read.failure}.`
      );
    }

    ids.push(read.success);
  }

  return Result.succeed<"pick" | readonly Id[]>(ids);
};

const keyOf = <Id extends string>(registry: Registry<Id>) =>
  `${registry.noun}s`;

export const idsJson = <Id extends string>(
  registry: Registry<Id>,
  ids: readonly Id[]
) => `${JSON.stringify({ [keyOf(registry)]: ids }, null, 2)}\n`;

const SavedFile = Schema.fromJsonString(
  Schema.Record(Schema.String, Schema.Unknown)
);

const Words = Schema.Array(Schema.String);

/** Ids the registry no longer lists are dropped with a warning, and a file that does not decode counts as absent. */
export const readSavedIds = <Id extends string>(
  registry: Registry<Id>,
  file: string
) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const out = yield* Output;
    const key = keyOf(registry);
    const text = yield* fs.readFileString(file).pipe(Effect.option);

    if (Option.isNone(text)) {
      return Option.none<readonly Id[]>();
    }

    const words = Option.flatMap(
      Schema.decodeUnknownOption(SavedFile)(text.value),
      (saved) => Schema.decodeUnknownOption(Words)(saved[key])
    );

    if (Option.isNone(words)) {
      yield* out.warn(`${file} is not {"${key}": [...]}, ignoring it`);

      return Option.none<readonly Id[]>();
    }

    const read = words.value.map((word) => readWord(registry, word));
    const unknown = words.value.filter((_, i) => read[i]?._tag === "Failure");

    if (unknown.length > 0) {
      yield* out.warn(
        `${file} names ${key} this devbox does not know, ignoring ${unknown.join(", ")}`
      );
    }

    return Option.some<readonly Id[]>(
      read.flatMap((one) => (Result.isSuccess(one) ? [one.success] : []))
    );
  });

export const pickIds = <Id extends string>(
  registry: Registry<Id>,
  question: string,
  ticked: readonly Id[]
) =>
  Effect.gen(function* () {
    const out = yield* Output;

    return yield* out.pick(
      question,
      inOrder(registry, [...registry.ids, ...ticked]).map((id) => ({
        title: registry.nameOf(id),
        value: id,
        selected: ticked.includes(id),
      }))
    );
  }).pipe(
    Effect.catchTag("NotATerminal", () =>
      Effect.fail(
        new UsageError({
          message: `--${registry.noun}s pick needs a terminal`,
          hint: `name them instead, for example --${registry.noun}s ${registry.example}`,
        })
      )
    )
  );

/**
 * What devbox may have put on the machine from a registry and not taken off yet, as
 * `{"<noun>s": [...]}`. It is not the saved choice: that changes before anything is removed, and
 * this list loses an id only once its removal finished.
 */
export const installedFile = <Id extends string>(
  registry: Registry<Id>,
  data: string
) => path.join(data, ".config", "devbox", `installed-${keyOf(registry)}.json`);

/**
 * What a machine chose before this run. `kept` is one whose choice was never saved, or cannot be read,
 * so that what it has counts as its choice. `default` is one nobody chose for, which has nothing.
 */
export interface Had<Chosen> {
  readonly ids: Chosen;
  readonly from: "saved" | "kept" | "default";
}

const recordInstalled = <Id extends string>(
  registry: Registry<Id>,
  data: string,
  kept: readonly Id[]
) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const file = installedFile(registry, data);

    const content = idsJson(registry, inOrder(registry, kept));

    const current = yield* fs.readFileString(file).pipe(Effect.option);

    if (!Option.contains(current, content)) {
      yield* writeWhole(file, content);
    }
  });

interface Ids<Id extends string> {
  readonly chosen: readonly Id[];
  readonly before: readonly Id[];
}

/** What the machine has from a registry: the list in `installedFile`, else `before`. */
export const readInstalled = <Id extends string>(
  registry: Registry<Id>,
  data: string,
  before: readonly Id[]
) =>
  Effect.map(
    readSavedIds(registry, installedFile(registry, data)),
    Option.getOrElse(() => before)
  );

/**
 * What `installedFile` says under `from`, the `--data` this machine leaves, becomes what it says
 * under `to`. It is for what lives in the home, which a move leaves where it is. What `to` said was
 * true when the machine last ran there, and may name what is the person's own by now.
 */
export const bringInstalled = <Id extends string>(
  registry: Registry<Id>,
  from: string,
  to: string
) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const file = installedFile(registry, to);

    const text = yield* fs
      .readFileString(installedFile(registry, from))
      .pipe(Effect.option);

    yield* Option.match(text, {
      onNone: () => fs.remove(file, { force: true }),
      onSome: (installed) => writeWhole(file, installed),
    });
  });

/**
 * Adds the chosen ids to what the machine has from a registry, before anything installs them, and
 * returns what it had. "Has" is the list in `installedFile`, else `before`, the choice a machine made
 * before that file existed. An id in `present`, which is on the machine already, is the person's own
 * unless the machine had it, so it is not added and never taken off.
 */
export const recordChosen = <Id extends string>(
  registry: Registry<Id>,
  data: string,
  ids: Ids<Id>,
  present: readonly Id[] = []
) =>
  Effect.gen(function* () {
    const had = yield* readInstalled(registry, data, ids.before);

    yield* recordInstalled(registry, data, [
      ...had,
      ...ids.chosen.filter((id) => !present.includes(id)),
    ]);

    return had;
  });

/**
 * Takes off what the machine has from a registry and no longer chooses, and keeps count of what is
 * on it. The file names everything chosen before anything is removed (`recordChosen`), and drops an
 * id only after `remove` for it succeeded, so a run that stops halfway leaves the next run the same
 * work. A removal that fails runs `failed` and the rest go on. Returns how many things changed.
 */
export const removeUnchosen = <Id extends string, E, R>(
  registry: Registry<Id>,
  data: string,
  ids: Ids<Id>,
  remove: (id: Id) => Effect.Effect<number, E, R>,
  failed: (id: Id, error: E) => Effect.Effect<void, never, Output>
) =>
  Effect.gen(function* () {
    const had = yield* readInstalled(registry, data, ids.before);
    let changes = 0;
    const stuck: Id[] = [];

    for (const id of had.filter((was) => !ids.chosen.includes(was))) {
      changes += yield* remove(id).pipe(
        Effect.catch((error) =>
          Effect.as(
            Effect.andThen(
              Effect.sync(() => stuck.push(id)),
              failed(id, error)
            ),
            0
          )
        )
      );
    }

    yield* recordInstalled(registry, data, [
      ...had.filter((id) => ids.chosen.includes(id)),
      ...stuck,
    ]);

    return changes;
  });
