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

const refKey = (ref: SkillRef) => `${repoKey(ref)}${AT}${skillOf(ref) ?? ""}`;

/** Whether two refs name the same skills: their repos match without case, as GitHub reads them, and their skills match exactly. */
export const sameRef = (a: SkillRef, b: SkillRef) => refKey(a) === refKey(b);

/**
 * Says of a ref whether `refs` add what it adds: they name it, or its whole repo. It reads `refs` once,
 * so asking it about each skill of a long list stays fast.
 */
export const coveredBy = (refs: readonly SkillRef[]) => {
  const keys = new Set(refs.map(refKey));

  return (ref: SkillRef) =>
    keys.has(`${repoKey(ref)}${AT}`) || keys.has(refKey(ref));
};

/** `coveredBy` for one ref. */
export const covers = (refs: readonly SkillRef[], ref: SkillRef) =>
  coveredBy(refs)(ref);

/** Each ref once, none that a whole-repo ref beside it covers, in the order given. */
export const normalizeRefs = (refs: readonly SkillRef[]) => {
  const isInWhole = coveredBy(refs.filter((ref) => skillOf(ref) === null));
  const seen = new Set<string>();

  return refs.filter((ref) => {
    const key = refKey(ref);

    if (seen.has(key) || (skillOf(ref) !== null && isInWhole(ref))) {
      return false;
    }

    seen.add(key);

    return true;
  });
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
  const right = new Set(normalizeRefs(b).map(refKey));

  return (
    left.length === right.size && left.every((ref) => right.has(refKey(ref)))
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

/** How a ref reads in a sentence: `turborepo from vercel/turborepo`, or `every skill in vercel/turborepo`. */
export const refWords = (ref: SkillRef) => {
  const skill = skillOf(ref);

  return skill === null
    ? `every skill in ${repoOf(ref)}`
    : `${skill} from ${repoOf(ref)}`;
};
