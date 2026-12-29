import { Result, Schema } from "effect";

import type { Fields } from "./signed.ts";
import { CLEARED, ListName, MAX_LINES } from "./storage.ts";
import type { Cleared } from "./storage.ts";

/** What goes from a list: all of a kind, or the one thing with that number. */
export type CleanPick = Cleared | number;

/** A request about what a machine can clear, once every field of it was read. */
export type CleanAsk =
  | { readonly act: "look" }
  | { readonly act: "list"; readonly from: number }
  | {
      readonly act: "clear";
      readonly list: string;
      readonly lines: readonly CleanPick[];
    };

/** What a machine answers, with 400, to a request to clear that is not exactly one of `CLEAN_ACTS`. */
export const CLEAN_REFUSED =
  "a request to clear names look, a line to list from, or a list and what goes from it";

/** What a machine answers, with 409, to a clear that names a list it has looked again since. */
export const CLEAN_LIST_OLD = "this machine has made a newer list since";

/** What a machine answers, with 409, to a list or a clear before it has looked at all. */
export const CLEAN_NOT_LOOKED = "this machine has not looked yet";

/** What a machine answers, with 409, to a look or a clear while it looks or clears. */
export const CLEAN_BUSY = "this machine is looking or clearing already";

/** What a machine answers, with 409, to a clear that names a line its list does not have. */
export const CLEAN_NO_LINE = "that list has no such line";

const NUMBER = /^(?:0|[1-9]\d{0,2})$/u;

const isCleared = (word: string): word is Cleared =>
  CLEARED.some((kind) => kind === word);

const isListName = Schema.is(ListName);

const pickOf = (word: string) => {
  if (isCleared(word)) {
    return Result.succeed<CleanPick>(word);
  }

  return NUMBER.test(word) && Number(word) <= MAX_LINES
    ? Result.succeed<CleanPick>(Number(word))
    : Result.fail(CLEAN_REFUSED);
};

const picksOf = (lines: string) => {
  const words = lines.split(",");

  return new Set(words).size === words.length
    ? Result.all(words.map(pickOf))
    : Result.fail(CLEAN_REFUSED);
};

const TAKES: ReadonlyMap<string, readonly (keyof Fields)[]> = new Map([
  ["look", ["act"]],
  ["list", ["act", "from"]],
  ["clear", ["act", "list", "lines"]],
] as const);

/**
 * What `fields` ask, or why nothing is done. A field the act does not take, a kind devbox does not
 * clear, a number with a sign or a zero in front, and a kind or number named twice are each refused,
 * so a request that was changed on the way does nothing. Hub and machine both read it with this.
 */
export const cleanAskOf = (fields: Fields) => {
  const { act = "", from = "", lines = "", list = "" } = fields;
  const takes = TAKES.get(act);
  const sent = Object.entries(fields).filter(([, v]) => v !== undefined);

  if (
    takes === undefined ||
    sent.length !== takes.length ||
    !sent.every(([name]) => takes.some((each) => each === name))
  ) {
    return Result.fail(CLEAN_REFUSED);
  }

  if (act === "look") {
    return Result.succeed<CleanAsk>({ act });
  }

  if (act === "list") {
    return NUMBER.test(from) && Number(from) <= MAX_LINES
      ? Result.succeed<CleanAsk>({ act, from: Number(from) })
      : Result.fail(CLEAN_REFUSED);
  }

  return isListName(list)
    ? Result.map(picksOf(lines), (picks) => {
        const asked: CleanAsk = { act: "clear", lines: picks, list };

        return asked;
      })
    : Result.fail(CLEAN_REFUSED);
};
