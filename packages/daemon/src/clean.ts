import { CLEAN_REFUSED, cleanAskOf } from "@devbox/machine/clean-ask.ts";
import type { CleanAsk } from "@devbox/machine/clean-ask.ts";
import type { Host } from "@devbox/machine/host.ts";
import type { Fields } from "@devbox/machine/signed.ts";
import { CLEARED } from "@devbox/machine/storage.ts";
import type { CleanPage, Storage } from "@devbox/machine/storage.ts";
import { Effect, Option, Result, Schedule, Schema } from "effect";
import type { FileSystem } from "effect";

/** What a machine knows of its storage now. */
export interface CleanNow {
  readonly storage: Storage;
  /** Whether a look or a clear was stopped before its end, and nothing goes on since. */
  readonly isCut: boolean;
}

/** Why the newest list of a machine does not take a clear. */
export type Unfit = "malformed" | "not-looked" | "old" | "no-such-line";

/** What a clear names: a list, and a comma list of kinds and of line numbers. */
export interface Named {
  readonly list: string;
  readonly lines: string;
}

/**
 * Reads what `devbox clean` keeps on this machine, and changes none of it. It is the command line's,
 * since that is what knows how to judge a machine. Each reads a file or two and walks no folder.
 */
export interface CleanReader {
  /** None where devbox cannot look, as on a Mac. */
  readonly now: (
    home: string
  ) => Effect.Effect<
    Option.Option<CleanNow>,
    never,
    FileSystem.FileSystem | Host
  >;
  /** The newest list from the line numbered `from`, or none before the first look. */
  readonly page: (
    home: string,
    from: number
  ) => Effect.Effect<Option.Option<CleanPage>, never, FileSystem.FileSystem>;
  /** None where the newest list has all that is named. */
  readonly unfit: (
    home: string,
    named: Named
  ) => Effect.Effect<Option.Option<Unfit>, never, FileSystem.FileSystem>;
}

/** How often a machine looks whether there is something new to tell of its storage. */
export const WATCH_MS = 2000;

const keyOf = Option.match({
  onNone: () => "",
  onSome: ({ storage: { last, list, state } }: CleanNow) =>
    [state, list, last?.run, last?.at].join(" "),
});

/**
 * Watches what a machine tells its hub of its storage. `told` is run as that is told, and `changed` waits
 * until there is something else to tell: `gapMs` at least, and then a look at a file every few seconds.
 */
export const storageWatch = (
  { now }: Pick<CleanReader, "now">,
  home: string,
  gapMs: number
) =>
  Effect.sync(() => {
    const key = Effect.map(now(home), keyOf);
    let last = "";

    const told = Effect.map(key, (is) => {
      last = is;
    });

    const changed = Effect.sleep(gapMs).pipe(
      Effect.andThen(
        Effect.repeat(key, {
          schedule: Schedule.spaced(WATCH_MS),
          until: (is) => is !== last,
        })
      ),
      Effect.asVoid
    );

    return { changed, told };
  });

/** A request to clear, once every field of it was read. */
export type ClearAsk = Extract<CleanAsk, { readonly act: "clear" }>;

/** What a request names, as `devbox clean` reads it. */
export const namedIn = ({ lines, list }: ClearAsk) =>
  ({ list, lines: lines.join(",") }) satisfies Named;

/** The input of `devbox clean listed`, which `readClear` reads: rebuilt from what was parsed. */
export const clearInput = (asked: ClearAsk) =>
  JSON.stringify({ act: "clear", ...namedIn(asked) } satisfies Fields);

const Input = Schema.fromJsonString(
  Schema.Struct({
    act: Schema.String,
    list: Schema.String,
    lines: Schema.String,
  })
);

/** What `clearInput` wrote, checked again. */
export const readClear = (text: string) =>
  Result.flatMap(
    Result.mapError(
      Schema.decodeUnknownResult(Input)(text),
      () => CLEAN_REFUSED
    ),
    (fields) =>
      Result.flatMap(cleanAskOf(fields), (asked) =>
        asked.act === "clear"
          ? Result.succeed(namedIn(asked))
          : Result.fail(CLEAN_REFUSED)
      )
  );

/** The most bytes of a report that say what can be cleared. */
export const STORAGE_BYTES = 1000;

const BRIEF_NAME = 24;

const letters = new Intl.Segmenter();

type Shorter = (storage: Storage) => Storage;

const briefName = (name: string) => {
  const all = Array.from(letters.segment(name), ({ segment }) => segment);

  return all.length > BRIEF_NAME
    ? `${all.slice(0, BRIEF_NAME - 1).join("")}…`
    : name;
};

const withBriefNames: Shorter = ({ last, ...storage }) => ({
  ...storage,
  last: last && {
    ...last,
    stayed: last.stayed.map((each) => ({
      ...each,
      name: briefName(each.name),
    })),
  },
});

const naming = (most: number) =>
  (({ last, ...storage }) => ({
    ...storage,
    last: last && { ...last, stayed: last.stayed.slice(0, most) },
  })) satisfies Shorter;

const reasoning = (most: number) =>
  (({ stays, ...storage }) => ({
    ...storage,
    stays: stays.map((each) => ({
      ...each,
      reasons: each.reasons.slice(0, most),
    })),
  })) satisfies Shorter;

const withoutNeverSized: Shorter = ({ stays, ...storage }) => ({
  ...storage,
  stays: stays.filter(
    ({ kind, size }) => size !== null || CLEARED.some((each) => each === kind)
  ),
});

const withoutSmallest: Shorter = ({ stays, ...storage }) => {
  const [smallest] = stays.toSorted((a, b) => (a.size ?? 0) - (b.size ?? 0));

  return { ...storage, stays: stays.filter((each) => each !== smallest) };
};

/**
 * What a machine can clear, in at most `most` bytes. What goes, and how much, is always whole. What it
 * leaves out, in this order: the ends of names, the rarer reasons to stay, what devbox neither clears
 * nor measures, the names of what stayed after the last clear, whose count is still there, and the
 * smallest of what stays.
 */
export const fitStorage = (
  storage: Storage,
  most: number,
  sizeOf: (json: string) => number
) => {
  const steps = [
    withBriefNames,
    reasoning(3),
    reasoning(2),
    withoutNeverSized,
    ...[4, 3, 2, 1, 0].map(naming),
    ...storage.stays.map(() => withoutSmallest),
  ];

  let fitted = storage;

  for (const shorter of steps) {
    if (sizeOf(JSON.stringify(fitted)) <= most) {
      break;
    }

    fitted = shorter(fitted);
  }

  return fitted;
};
