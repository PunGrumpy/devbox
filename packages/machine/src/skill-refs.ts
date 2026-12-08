import { Brand, Data, Option, Result } from "effect";

import { skillRefOf } from "./fields.ts";
import type { SkillRef } from "./fields.ts";
import { OLD_SKILL_IDS } from "./old-skill-ids.ts";
import type { OldSkillId } from "./old-skill-ids.ts";

export type { SkillRef } from "./fields.ts";

/** How a ref is written: `owner/name`, or `owner/name@skill`. */
export const refText = (ref: SkillRef) =>
  ref.skill === null ? ref.repo : `${ref.repo}@${ref.skill}`;

const repoKey = (repo: string) => repo.toLowerCase();

const sameRepo = (a: SkillRef, b: SkillRef) =>
  repoKey(a.repo) === repoKey(b.repo);

/** Whether two refs name the same skills: their repos match without case, as GitHub reads them, and their skills match exactly. */
export const sameRef = (a: SkillRef, b: SkillRef) =>
  sameRepo(a, b) && a.skill === b.skill;

/** Whether `refs` add the skill `ref` adds: they name it, or its whole repo. */
export const covers = (refs: readonly SkillRef[], ref: SkillRef) =>
  refs.some(
    (other) =>
      sameRepo(other, ref) &&
      (other.skill === null || other.skill === ref.skill)
  );

/** Each ref once, spelled and placed as first given. */
export const uniqueRefs = (refs: Iterable<SkillRef>) =>
  [...refs].filter(
    (ref, i, all) => all.findIndex((other) => sameRef(other, ref)) === i
  );

/**
 * Each ref once, none that a whole-repo ref beside it already covers, in the order given. Only
 * `normalizeRefs` builds one.
 */
export type SkillRefs = Brand.Branded<readonly SkillRef[], "SkillRefs">;

const SkillRefs = Brand.nominal<SkillRefs>();

export const normalizeRefs = (refs: Iterable<SkillRef>) => {
  const unique = uniqueRefs(refs);
  const whole = unique.filter((ref) => ref.skill === null);

  return SkillRefs(
    unique.filter((ref) => ref.skill === null || !covers(whole, ref))
  );
};

/** The refs of one repo, as one `npx skills` call takes them: the whole repo, or skills in it. */
export interface RepoRefs {
  readonly repo: string;
  readonly refs: readonly SkillRef[];
}

/** `refs` by repo, each repo where it was first named. */
export const byRepo = (refs: SkillRefs) => {
  const groups: { repo: string; refs: SkillRef[] }[] = [];

  for (const ref of refs) {
    const group = groups.find(
      ({ repo }) => repoKey(repo) === repoKey(ref.repo)
    );

    if (group === undefined) {
      groups.push({ repo: ref.repo, refs: [ref] });
    } else {
      group.refs.push(ref);
    }
  }

  return groups satisfies readonly RepoRefs[];
};

const OLD_REFS: ReadonlyMap<string, readonly SkillRef[]> = new Map(
  OLD_SKILL_IDS.map(({ id, repo, skills }) => [
    id,
    skills.map((skill) => ({ repo, skill })),
  ])
);

/** Whether `word` is an id `--skills` took before refs. */
export const isOldSkillId = (word: string): word is OldSkillId =>
  OLD_REFS.has(word);

/** The refs an id `--skills` took before refs meant: one per skill it listed. */
export const refsOfOldId = (id: OldSkillId) => OLD_REFS.get(id) ?? [];

/** What devbox put on every machine before `--skills` existed: every skill each old id meant. */
export const ALL_SKILLS = normalizeRefs(
  OLD_SKILL_IDS.flatMap(({ id }) => refsOfOldId(id))
);

/** The refs one word names: the ref it is, or the ones an old id meant. */
export const refsOfWord = (word: string) => {
  const old = OLD_REFS.get(word);

  if (old !== undefined) {
    return Result.succeed(old);
  }

  return Result.map(
    skillRefOf(word),
    (ref) => [ref] satisfies readonly SkillRef[]
  );
};

/**
 * The old ids `refs` are exactly, when they are, in the order of their refs: what a hub or a page
 * from before refs can read. None when one ref is no old id's, or an old id lacks one of its refs.
 */
export const oldIdsOf = (refs: SkillRefs) => {
  const ids = refs.map(
    (ref) =>
      OLD_SKILL_IDS.find(({ id }) =>
        refsOfOldId(id).some((old) => sameRef(old, ref))
      )?.id
  );

  const found = [...new Set(ids)].filter((id) => id !== undefined);

  const exact =
    !ids.includes(undefined) &&
    found.reduce((count, id) => count + refsOfOldId(id).length, 0) ===
      refs.length;

  return exact ? Option.some<readonly OldSkillId[]>(found) : Option.none();
};

/**
 * What `--skills` says for `refs`: `none`, the old ids they are exactly, so a hub, page or devbox
 * from before refs reads them, else the refs. Built only from parsed refs, it holds nothing a shell
 * reads.
 */
export const skillsFlagValue = (refs: SkillRefs) => {
  if (refs.length === 0) {
    return "none";
  }

  return Option.match(oldIdsOf(refs), {
    onNone: () => refs.map(refText).join(","),
    onSome: (ids) => ids.join(","),
  });
};

export type SkillsFlag = Data.TaggedEnum<{
  Pick: {};
  Set: { readonly refs: SkillRefs };
}>;

export const SkillsFlag = Data.taggedEnum<SkillsFlag>();

const EXPECTED =
  "Expected pick, none, or a comma list of owner/repo, for every skill in a repo, and owner/repo@skill, for one.";

/**
 * `--skills`: `pick`, `none`, or a comma list of refs and old ids. The failure starts with
 * "Expected", so Effect's CLI prints it after the flag and value as it is, and names the bad word
 * last.
 */
export const parseSkillsFlag = (text: string) => {
  if (text.trim() === "pick") {
    return Result.succeed<SkillsFlag>(SkillsFlag.Pick());
  }

  if (text.trim() === "none") {
    return Result.succeed<SkillsFlag>(
      SkillsFlag.Set({ refs: normalizeRefs([]) })
    );
  }

  const words = text.split(",").map((word) => word.trim());

  if (words.includes("")) {
    return Result.fail(`${EXPECTED} One skill is empty.`);
  }

  const parsed = Result.all(words.map(refsOfWord));

  if (Result.isFailure(parsed)) {
    return Result.fail(`${EXPECTED} ${parsed.failure}.`);
  }

  return Result.succeed<SkillsFlag>(
    SkillsFlag.Set({ refs: normalizeRefs(parsed.success.flat()) })
  );
};
