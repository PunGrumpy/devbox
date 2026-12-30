import { Option, Result, Schema } from "effect";

import type { Fields } from "./signed.ts";
import { SkillsList } from "./skills-list.ts";

/** What a press does with skills and accounts: link them, or take such links back. */
export const LINK_ACTS = ["link", "unlink"] as const;

export type LinkAct = (typeof LINK_ACTS)[number];

/** Which of a list: every one, or the ones at these places. */
export type Places = "all" | readonly number[];

/**
 * A request to link skills into the folders of accounts, or to take such links back. It names both by
 * their place in the list with that `rev`, and never by name, since devboxd writes it in its log.
 */
export interface LinkAsk {
  readonly act: LinkAct;
  readonly rev: string;
  readonly skills: Places;
  readonly accounts: Places;
}

/** The most letters of both comma lists of places together, so that the signed request fits what a machine reads. */
export const MOST_PLACES_CHARS = 3600;

/** What a machine answers, with 400, to a request to link that is not exactly a `LinkAsk` for its list. */
export const LINK_REFUSED =
  "a request to link names link or unlink, a list, and places in it";

/** What a machine answers, with 409, when it cannot read which links a press made. */
export const LINKS_UNREADABLE =
  "this machine cannot read which skills a person linked, so it changed nothing";

/** What a machine answers, with 500, when it cannot write which links a press made. */
export const LINKS_UNWRITTEN =
  "this machine could not write down which skills a person linked";

/**
 * Why a skill was left as it is for an account. `seen`: the account sees it already. `broken`: no
 * agent can read it. `own`: it is only in the own folder of another account. `there`: something else has its name there. `apart`: the
 * folder of the account's skills is a link to somewhere else. `not-linked`: no press linked it.
 * `replaced`: what is there now is not the link a press made. `chosen`: devbox links it too, since it
 * was chosen for the machine. `failed`: the file system said no.
 */
export const LEFT = [
  "seen",
  "broken",
  "own",
  "there",
  "apart",
  "not-linked",
  "replaced",
  "chosen",
  "failed",
] as const;

export type Left = (typeof LEFT)[number];

const Count = Schema.Int.check(Schema.isGreaterThanOrEqualTo(0));

/** What came of a request to link: counts, and the places of accounts, but no name. */
export const LinkTold = Schema.Struct({
  act: Schema.Literals(LINK_ACTS),
  /** How many different skills were linked or taken back. */
  skills: Count,
  /** How many of them for each account that got or lost one, by its place in the list. */
  accounts: Schema.Array(Schema.Struct({ at: Count, count: Count })),
  /** How many were left as they are, each skill once for each account, by a `Left` or one a newer devbox knows. */
  left: Schema.Record(Schema.String, Count),
});

export type LinkTold = typeof LinkTold.Type;

const ALL = "all";

const PLACE = /^(?:0|[1-9]\d{0,2})$/u;

const isAct = Schema.is(Schema.Literals(LINK_ACTS));

const isRev = Schema.is(SkillsList.fields.rev);

const placesOf = (text: string) => {
  if (text === ALL) {
    return Option.some<Places>(ALL);
  }

  const words = text.split(",");

  return new Set(words).size === words.length &&
    words.every((word) => PLACE.test(word))
    ? Option.some<Places>(words.map(Number))
    : Option.none();
};

const wordOf = (places: Places) => (places === ALL ? ALL : places.join(","));

/** The fields that ask it. */
export const linkFields = ({ accounts, act, rev, skills }: LinkAsk) =>
  ({
    act,
    list: rev,
    lines: wordOf(skills),
    accounts: wordOf(accounts),
  }) satisfies Fields;

/**
 * What `fields` ask, or why nothing is done. A place named twice, one with a zero in front, a list of
 * them that is too long and a field of something else are each refused, so a request that was changed
 * on the way does nothing. Hub and machine both read it with this.
 */
export const linkAskOf = (fields: Fields) => {
  const { accounts = "", act, lines = "", list, ...rest } = fields;
  const hasRest = Object.values(rest).some((value) => value !== undefined);
  const places = Option.all([placesOf(lines), placesOf(accounts)]);

  if (
    hasRest ||
    Option.isNone(places) ||
    lines.length + accounts.length > MOST_PLACES_CHARS
  ) {
    return Result.fail(LINK_REFUSED);
  }

  return isAct(act) && isRev(list)
    ? Result.succeed<LinkAsk>({
        act,
        rev: list,
        skills: places.value[0],
        accounts: places.value[1],
      })
    : Result.fail(LINK_REFUSED);
};
