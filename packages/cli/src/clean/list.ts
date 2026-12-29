import { inFrame, MAX_LOG_BYTES } from "@devbox/daemon/fit.ts";
import {
  CLEARED,
  CleanLine,
  LINES_A_PAGE,
  ListName,
  MAX_LINES,
  MERGED,
  NAME_LENGTH,
} from "@devbox/machine/storage.ts";
import type {
  CleanPage,
  Cleared,
  Kept,
  Reason,
  Storage,
} from "@devbox/machine/storage.ts";
import { Result, Schema } from "effect";

const Worktree = Schema.Struct({
  is: Schema.Literal("worktree"),
  path: Schema.String,
  common: Schema.String,
  gitdir: Schema.String,
  inode: Schema.Number,
  head: Schema.String,
  branch: Schema.NullOr(Schema.String),
});

/** What a line of the list stands for on this machine. It never leaves it. */
export const Target = Schema.Union([
  Worktree,
  Schema.Struct({
    is: Schema.Literal("packages"),
    dir: Schema.String,
    names: Schema.Array(Schema.String),
  }),
  Schema.Struct({ is: Schema.Literal("cache"), dir: Schema.String }),
]);

export type Target = typeof Target.Type;

export type WorktreeTarget = typeof Worktree.Type;

const Line = Schema.Struct({
  ...CleanLine.fields,
  kind: Schema.Literals(CLEARED),
  merged: Schema.NullOr(Schema.Literals(MERGED)),
  alone: Schema.NullOr(Schema.Number),
  target: Target,
});

export type Line = typeof Line.Type;

/**
 * The list a look made. `alone` is the bytes that come back with that line alone, or null where nobody
 * could say, and `shared` the bytes that come back only when all of its owners go.
 */
export const List = Schema.Struct({
  list: ListName,
  at: Schema.String,
  partial: Schema.Boolean,
  lines: Schema.Array(Line),
  shared: Schema.Array(
    Schema.Struct({
      owners: Schema.Array(Schema.Number),
      bytes: Schema.Number,
    })
  ),
});

export type List = typeof List.Type;

/** Something that stays, or `count` of them for one reason. */
export interface Stay {
  readonly kind: Kept;
  readonly name: string;
  readonly repo: string | null;
  readonly count: number;
  readonly size: number | null;
  readonly why: readonly Reason[];
}

type Goes = Pick<List, "lines" | "shared">;

/** The bytes that come back when `lines` go, and no others. */
export const freedBy = (
  { shared }: Goes,
  lines: readonly Pick<Line, "alone" | "line">[]
) => {
  const going = new Set(lines.map(({ line }) => line));

  return (
    lines.reduce((sum, { alone }) => sum + (alone ?? 0), 0) +
    shared.reduce(
      (sum, { bytes, owners }) =>
        sum + (owners.every((owner) => going.has(owner)) ? bytes : 0),
      0
    )
  );
};

/** What the whole loses when `lines` stay, or null where none of them has a size. */
export const lossOf = (
  goes: Goes,
  lines: readonly Pick<Line, "alone" | "line">[]
) => {
  const staying = new Set(lines.map(({ line }) => line));

  return lines.every(({ alone }) => alone === null)
    ? null
    : freedBy(goes, goes.lines) -
        freedBy(
          goes,
          goes.lines.filter(({ line }) => !staying.has(line))
        );
};

/** For each owner, the bytes that come back only if it goes too. */
export const sharesOf = (shared: Goes["shared"]) => {
  const shares = new Map<number, number>();

  for (const { bytes, owners } of shared) {
    for (const owner of owners) {
      shares.set(owner, (shares.get(owner) ?? 0) + bytes);
    }
  }

  return shares;
};

/** Says of each line what the whole loses without it. All owners of what is shared are among the lines. */
export const withBacks = ({ lines, shared }: Goes) => {
  const shares = sharesOf(shared);

  return lines.map((line) => ({
    ...line,
    back:
      line.alone === null ? null : line.alone + (shares.get(line.line) ?? 0),
  }));
};

const byKind = <A extends { readonly kind: string }>(things: readonly A[]) => {
  const kinds = new Map<A["kind"], A[]>();

  for (const thing of things) {
    kinds.set(thing.kind, [...(kinds.get(thing.kind) ?? []), thing]);
  }

  return [...kinds];
};

const mostCommon = (why: readonly Reason[]) => {
  const counts = new Map<Reason, number>();

  for (const each of why) {
    counts.set(each, (counts.get(each) ?? 0) + 1);
  }

  return [...counts]
    .map(([reason, count]) => ({ count, why: reason }))
    .toSorted((a, b) => b.count - a.count);
};

const sizeOf = (stays: readonly Stay[]) =>
  stays.every(({ size }) => size === null)
    ? null
    : stays.reduce((sum, { size }) => sum + (size ?? 0), 0);

/** What a list and what stays come to, as a hub gets it. No name and no path is in it. */
export const summaryOf = (
  list: List,
  stays: readonly Stay[],
  last: Storage["last"]
) =>
  ({
    last,
    at: list.at,
    list: list.list,
    state: "ready",
    back: freedBy(list, list.lines),
    partial: list.partial,
    goes: byKind(list.lines).map(([kind, lines]) => ({
      kind,
      count: lines.length,
      back: lossOf(list, lines),
    })),
    stays: byKind(stays).map(([kind, each]) => ({
      kind,
      count: each.reduce((sum, { count }) => sum + count, 0),
      size: sizeOf(each),
      reasons: mostCommon(
        each.flatMap(({ count, why }) =>
          Array.from({ length: count }, () => why).flat()
        )
      ),
    })),
  }) satisfies Storage;

const UNPRINTABLE = /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu;

const letters = new Intl.Segmenter();

/** A name another program gave, safe to print and no longer than `length` characters. */
export const cutTo = (name: string, length = NAME_LENGTH) => {
  const start = name.slice(0, 2 * length + 1).replaceAll(UNPRINTABLE, "?");
  const all = Array.from(letters.segment(start), ({ segment }) => segment);

  const kept = all.length > length ? [...all.slice(0, length - 1), "…"] : all;

  return kept.join("").slice(0, 2 * length);
};

const cutOrNull = (name: string | null) => (name === null ? null : cutTo(name));

/** A line as another machine or a program may see it: no path, and each name cut short. */
export const publicLine = ({
  back,
  kind,
  line,
  merged,
  name,
  pull,
  repo,
  thread,
}: Line) =>
  ({
    back,
    kind,
    line,
    merged,
    pull,
    name: cutTo(name),
    repo: cutOrNull(repo),
    thread: cutOrNull(thread),
  }) satisfies CleanLine;

/**
 * The lines of a list from the one numbered `from`, as many as fit in the frame that carries them to a
 * hub. The frame holds the page as a string, so a quote in a name costs more there than on the page.
 */
export const pageOf = ({ at, lines, list }: List, from: number) => {
  const left = lines.filter(({ line }) => line >= from);

  const bare = {
    at,
    list,
    total: lines.length,
    next: MAX_LINES,
    lines: [],
  } satisfies CleanPage;

  let bytes = inFrame(JSON.stringify(bare));

  const page = left
    .slice(0, LINES_A_PAGE)
    .map(publicLine)
    .filter((line) => {
      bytes += inFrame(JSON.stringify(line)) + 1;

      return bytes <= MAX_LOG_BYTES;
    });

  return {
    ...bare,
    next: left[page.length]?.line ?? null,
    lines: page,
  } satisfies CleanPage;
};

/** Why a request to clear was refused whole. */
export type Refused = "malformed" | "not-looked" | "old" | "no-such-line";

const NUMBER = /^[1-9]\d{0,2}$/u;

const isKind = (word: string): word is Cleared =>
  CLEARED.some((kind) => kind === word);

const isListName = Schema.is(ListName);

const refuse = (why: Refused) => Result.fail(why);

/**
 * The lines a request names, or why none of them goes. `asked.lines` is a comma list of kinds, each for
 * all of its lines, and of numbers. One word that is not exactly right, or that names what another
 * already did, refuses all of it, and so does a list that is not the newest. How old the list is does not
 * matter: it only says which thing is meant, and each is judged anew before it goes.
 */
export const linesAsked = (
  list: List | null,
  asked: { readonly list: string; readonly lines: string }
) => {
  const words = asked.lines.split(",");

  if (
    !isListName(asked.list) ||
    asked.lines.length > MAX_LINES * 4 ||
    words.some((word) => !(isKind(word) || NUMBER.test(word)))
  ) {
    return refuse("malformed");
  }

  if (list === null) {
    return refuse("not-looked");
  }

  if (list.list !== asked.list) {
    return refuse("old");
  }

  const named = words.map((word) =>
    list.lines.filter(({ kind, line }) =>
      isKind(word) ? kind === word : line === Number(word)
    )
  );

  if (named.some((lines) => lines.length === 0)) {
    return refuse("no-such-line");
  }

  const lines = named.flat();

  return new Set(lines).size === lines.length
    ? Result.succeed(lines)
    : refuse("malformed");
};
