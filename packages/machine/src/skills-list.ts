import { Result, Schema } from "effect";

import type { Fields } from "./signed.ts";

/** The most skills a machine lists. `left` in a page counts the ones after them. */
export const MOST_SKILLS = 1000;

/** The most bytes of a page, as they stand in the frame that carries it. */
export const SKILLS_PAGE_BYTES = 10_500;

/** The most letters of a repo a page names. */
export const MOST_SOURCE_CHARS = 200;

/** The most letters of what a skill says it is for. */
export const MOST_DESCRIPTION_CHARS = 1000;

/** The most copies of one skill a page tells apart. */
export const MOST_COPIES = 8;

const MOST_NAME_CHARS = 255;

const MOST_ACCOUNT_CHARS = 128;

/**
 * Why no agent can read a skill: its `SKILL.md` has no head an agent can read, its folder has no
 * `SKILL.md`, or it is a link to a folder that is gone.
 */
export type Broken = "no-head" | "no-file" | "gone";

const NonNegative = Schema.Int.check(Schema.isGreaterThanOrEqualTo(0));

const textOf = (most: number) => Schema.String.check(Schema.isMaxLength(most));

/** One skill of a machine. */
export const SkillRow = Schema.Struct({
  name: textOf(MOST_NAME_CHARS),
  /** A hash of each copy with another text, so more than one where they differ. None where it is broken. */
  hashes: Schema.Array(
    Schema.String.check(Schema.isPattern(/^[0-9a-f]{8}$/u))
  ).check(Schema.isMaxLength(MOST_COPIES)),
  /** The repo it came from, or null where none is known. */
  source: Schema.NullOr(textOf(MOST_SOURCE_CHARS)),
  /** The Claude accounts that see it, by their place in `accounts`. */
  seenBy: Schema.Array(NonNegative),
  /** A `Broken`, or one a newer devbox knows. Null where an agent can read it. */
  broken: Schema.NullOr(textOf(32)),
  /** What it says it is for, null where it says nothing. Where copies differ, that of the first hash. */
  description: Schema.NullOr(textOf(MOST_DESCRIPTION_CHARS)),
  /** Whether it says more than `description` holds. */
  isCut: Schema.Boolean,
  /** Whether a press can link it for an account that misses it. Left out by a devbox that links none. */
  canLink: Schema.optionalKey(Schema.Boolean),
  /** The accounts that see it by a link a press made, by their place in `accounts`. Left out for none. */
  linkedFor: Schema.optionalKey(Schema.Array(NonNegative)),
  /** The accounts that still see one of its name once it is taken off, by their place. Left out for none. */
  keptBy: Schema.optionalKey(Schema.Array(NonNegative)),
  /** The account whose own folder it would be taken out of, by its place. Left out where it is shared. */
  ownOf: Schema.optionalKey(NonNegative),
  /** True where only links would go, since its folder is somewhere devbox does not look. */
  isLink: Schema.optionalKey(Schema.Literal(true)),
});

export type SkillRow = typeof SkillRow.Type;

/** A skill that was taken off, and that the machine still has. */
export const AsideRow = Schema.Struct({
  name: textOf(MOST_NAME_CHARS),
  /** When it goes for good, as an ISO time. */
  goes: textOf(64),
  /** The repo it came from, or null where none was known. */
  source: Schema.NullOr(textOf(MOST_SOURCE_CHARS)),
});

export type AsideRow = typeof AsideRow.Type;

const Rev = Schema.String.check(Schema.isPattern(/^[0-9a-f]{12}$/u));

/** Every skill of a machine, up to `MOST_SKILLS`. */
export const SkillsList = Schema.Struct({
  /** The `rev` of `SkillsHere` that this is the list of. */
  rev: Rev,
  /** When the folders were read, as an ISO time. */
  readAt: textOf(64),
  /** False where the list of sources cannot be read, so that a null `source` says nothing. */
  knowsSources: Schema.Boolean,
  /** The Claude accounts, by the `id` of their `Account`, else by the name of their home. */
  accounts: Schema.Array(textOf(MOST_ACCOUNT_CHARS)),
  /** How many more skills the machine has than the list holds. */
  left: NonNegative,
  /** At how many letters every description was cut: 1,000, or fewer where all of them take too much room. */
  cutAt: NonNegative,
  /** By name, each name once. */
  skills: Schema.Array(SkillRow),
  /** What was taken off, the newest first. Left out by a devbox that takes none off. */
  aside: Schema.optionalKey(Schema.Array(AsideRow)),
  /** How many more were taken off than `aside` holds. */
  asideLeft: Schema.optionalKey(NonNegative),
});

export type SkillsList = typeof SkillsList.Type;

/** As many skills of the list as fit. `next` is the place to ask from, or null at the end. */
export const SkillsPage = Schema.Struct({
  ...SkillsList.fields,
  next: Schema.NullOr(NonNegative),
});

export type SkillsPage = typeof SkillsPage.Type;

/** A request for a page: the place it begins at, and the `rev` of the pages before it, null for the first. */
export interface SkillsAsk {
  readonly from: number;
  readonly rev: string | null;
}

/** What a machine answers, with 400, to a request for its skills that is not exactly a `SkillsAsk`. */
export const SKILLS_REFUSED =
  "a request for skills names the place to begin at, and after the first page the list it goes on with";

/** What a machine answers, with 409, when its skills are not those of the list a request goes on with. */
export const SKILLS_CHANGED = "the skills of this machine changed since";

const PLACE = /^(?:0|[1-9]\d{0,2})$/u;

const isRev = Schema.is(Rev);

/** The fields that ask for a page. They hold a place and a hash, since devboxd writes them in its log. */
export const skillsFields = ({ from, rev }: SkillsAsk) =>
  (rev === null
    ? { from: String(from) }
    : { from: String(from), list: rev }) satisfies Fields;

/** What `fields` ask, or why nothing is read. */
export const skillsAskOf = (fields: Fields) => {
  const { from = "", list, ...rest } = fields;
  const hasRest = Object.values(rest).some((value) => value !== undefined);

  if (hasRest || !PLACE.test(from) || (list === undefined) !== (from === "0")) {
    return Result.fail(SKILLS_REFUSED);
  }

  return list === undefined || isRev(list)
    ? Result.succeed<SkillsAsk>({ from: Number(from), rev: list ?? null })
    : Result.fail(SKILLS_REFUSED);
};
