import { Result, Schema } from "effect";

import type { Fields } from "./signed.ts";
import { SkillsList } from "./skills-list.ts";

/** What a press does with one skill: take it off the machine, or put back one that was taken off. */
export const ASIDE_ACTS = ["off", "back"] as const;

export type AsideAct = (typeof ASIDE_ACTS)[number];

/** For how many days a machine keeps a skill that was taken off. */
export const ASIDE_DAYS = 30;

/**
 * A request to take one skill off, or to put one back. It names it by its place in the list with that
 * `rev`, among the `skills` to take off and in `aside` to put back, and never by name, since devboxd
 * writes the request in its log.
 */
export interface AsideAsk {
  readonly act: AsideAct;
  readonly rev: string;
  readonly at: number;
}

/** What a machine answers, with 400, to such a request that is not exactly an `AsideAsk` for its list. */
export const ASIDE_REFUSED =
  "a request to take a skill off or put it back names off or back, a list, and one place in it";

/** What a machine answers, with 409, when something stands where the skill was. */
export const ASIDE_TAKEN =
  "something else has its name there now, so this machine put nothing back";

/** What a machine answers, with 500, when its disk did not let it move a skill. */
export const ASIDE_FAILED =
  "this machine could not move the skill, so it changed nothing";

/** What a machine answers, with 500, when its disk stopped it halfway and it has yet to undo what it did. */
export const ASIDE_HALFWAY =
  "this machine was stopped halfway, and finishes or undoes that by itself";

const Count = Schema.Int.check(Schema.isGreaterThanOrEqualTo(0));

/** What came of it: counts, but no name. */
export const AsideTold = Schema.Struct({
  act: Schema.Literals(ASIDE_ACTS),
  /** How many links to the skill went with it, or came back. */
  links: Count,
  /** How many links did not come back, since something else has their name there now. */
  left: Count,
});

export type AsideTold = typeof AsideTold.Type;

const PLACE = /^(?:0|[1-9]\d{0,2})$/u;

const isAct = Schema.is(Schema.Literals(ASIDE_ACTS));

const isRev = Schema.is(SkillsList.fields.rev);

/** The fields that ask it. */
export const asideFields = ({ act, at, rev }: AsideAsk) =>
  ({ act, list: rev, lines: String(at) }) satisfies Fields;

/**
 * What `fields` ask, or why nothing is done. More than one place and a field of something else are
 * refused. Hub and machine both read it with this.
 */
export const asideAskOf = (fields: Fields) => {
  const { act, lines = "", list, ...rest } = fields;
  const hasRest = Object.values(rest).some((value) => value !== undefined);

  if (hasRest || !PLACE.test(lines)) {
    return Result.fail(ASIDE_REFUSED);
  }

  return isAct(act) && isRev(list)
    ? Result.succeed<AsideAsk>({ act, rev: list, at: Number(lines) })
    : Result.fail(ASIDE_REFUSED);
};
