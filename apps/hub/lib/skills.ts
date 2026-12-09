// WARNING: the CLI's tests import this file where only the CLI's packages are installed, as on a machine, so it imports no package.
// WARNING: this pattern keeps shell words out of `--skills`; it is SKILL_REF in packages/machine/src/fields.ts, and the CLI's test page-recipe.test.ts keeps the two refusing the same words.
const SKILL_REF =
  /^(?<owner>[A-Za-z0-9][A-Za-z0-9-]{0,38})\/(?<name>[A-Za-z0-9._][A-Za-z0-9._-]{0,99})(?:@(?<skill>[a-z0-9][a-z0-9-]{0,63}))?$/u;

declare const refBrand: unique symbol;

/**
 * `owner/repo`, every skill in the repo, or `owner/repo@skill`, one. Only `skillRefOf` makes one,
 * so a ref holds nothing a shell reads.
 */
export type SkillRef = string & { readonly [refBrand]: true };

const isRef = (text: string): text is SkillRef => {
  const name = SKILL_REF.exec(text)?.groups?.name;

  return (
    name !== undefined &&
    name !== "." &&
    name !== ".." &&
    !name.endsWith(".git")
  );
};

/** The ref `text` is, or null when it is none. */
export const skillRefOf = (text: string) => (isRef(text) ? text : null);

const AT = "@";

/** The repo a ref names, as `owner/repo`. */
export const repoOf = (ref: SkillRef) => ref.split(AT)[0] ?? ref;

/** The GitHub login that owns the ref's repo. */
export const ownerOf = (ref: SkillRef) => repoOf(ref).split("/")[0] ?? ref;

/** The one skill a ref names, or null for every skill in its repo. */
export const skillOf = (ref: SkillRef) => ref.split(AT)[1] ?? null;

const repoKey = (ref: SkillRef) => repoOf(ref).toLowerCase();

/** Whether two refs name the same skills: their repos match without case, as GitHub reads them, and their skills match exactly. */
export const sameRef = (a: SkillRef, b: SkillRef) =>
  repoKey(a) === repoKey(b) && skillOf(a) === skillOf(b);

/** Whether `refs` add what `ref` adds: they name it, or its whole repo. */
export const covers = (refs: readonly SkillRef[], ref: SkillRef) =>
  refs.some(
    (other) =>
      repoKey(other) === repoKey(ref) &&
      (skillOf(other) === null || skillOf(other) === skillOf(ref))
  );

const uniqueRefs = (refs: readonly SkillRef[]) =>
  refs.filter((ref, i) => refs.findIndex((other) => sameRef(other, ref)) === i);

/** Each ref once, none that a whole-repo ref beside it covers, in the order given. */
export const normalizeRefs = (refs: readonly SkillRef[]) => {
  const unique = uniqueRefs(refs);
  const whole = unique.filter((ref) => skillOf(ref) === null);

  return unique.filter((ref) => skillOf(ref) === null || !covers(whole, ref));
};

/** The refs among `texts`, normalized. Text that is no ref is dropped. */
export const refsOf = (texts: readonly string[]) =>
  normalizeRefs(
    texts.flatMap((text) => {
      const ref = skillRefOf(text);

      return ref === null ? [] : [ref];
    })
  );

/** Whether two lists tick the same skills, in any order. */
export const sameRefs = (a: readonly SkillRef[], b: readonly SkillRef[]) => {
  const left = normalizeRefs(a);
  const right = normalizeRefs(b);

  return (
    left.length === right.length &&
    left.every((ref) => right.some((other) => sameRef(other, ref)))
  );
};

/**
 * `refs` with `ref` ticked, at the end, or unticked when it is there. A skill its whole repo
 * already covers stays as it is, and ticking a whole repo takes its single skills off the list.
 */
export const toggledRef = (refs: readonly SkillRef[], ref: SkillRef) => {
  if (refs.some((other) => sameRef(other, ref))) {
    return refs.filter((other) => !sameRef(other, ref));
  }

  return covers(refs, ref) ? refs : normalizeRefs([...refs, ref]);
};

/** The refs of one repo, the whole-repo ref first when there is one. */
export interface SkillGroup {
  readonly repo: string;
  readonly owner: string;
  readonly refs: readonly SkillRef[];
}

/**
 * One group per repo for the Skills section, from the refs the form started with, then those the
 * fleet's machines report, then those found in this visit. Each ref once, each repo where it first
 * appears, and within a repo the refs in the order they first appear after its whole-repo ref.
 */
export const skillGroups = (
  started: readonly SkillRef[],
  fleet: readonly SkillRef[],
  found: readonly SkillRef[]
) => {
  const groups: { repo: string; owner: string; refs: SkillRef[] }[] = [];

  for (const ref of uniqueRefs([...started, ...fleet, ...found])) {
    const group = groups.find(
      ({ repo }) => repo.toLowerCase() === repoKey(ref)
    );

    if (group === undefined) {
      groups.push({ owner: ownerOf(ref), refs: [ref], repo: repoOf(ref) });
    } else if (skillOf(ref) === null) {
      group.refs.unshift(ref);
    } else {
      group.refs.push(ref);
    }
  }

  return groups satisfies readonly SkillGroup[];
};

/** How a ref reads in a sentence: `turborepo from vercel/turborepo`, or `every skill in vercel/turborepo`. */
export const refWords = (ref: SkillRef) => {
  const skill = skillOf(ref);

  return skill === null
    ? `every skill in ${repoOf(ref)}`
    : `${skill} from ${repoOf(ref)}`;
};
