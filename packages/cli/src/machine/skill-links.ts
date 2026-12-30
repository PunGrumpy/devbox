import path from "node:path";

import type { SkillRef } from "@devbox/machine/skill-refs.ts";
import { Data } from "effect";

/** Where a Claude home keeps its skills, one directory each. */
export const skillsDir = (home: string) => path.join(home, "skills");

/**
 * Which skills of the default home devbox put there, by directory name: the ones its record names.
 * A ref for a whole repo records no skill names, because `npx skills` chose them, so it stands for
 * every skill the home holds.
 */
export const addedSkillNames = (
  added: readonly SkillRef[],
  held: readonly string[]
) =>
  added.some((ref) => ref.skill === null)
    ? held
    : held.filter((name) => added.some((ref) => ref.skill === name));

export type SkillLink = Data.TaggedEnum<{
  Leave: {};
  Link: {};
  Unlink: {};
  NotOurs: {};
}>;

export const SkillLink = Data.taggedEnum<SkillLink>();

/**
 * What one name in a home other than the default one gets. A link is devbox's when it says `own`, the
 * place of that skill in the default home: it goes once the skill is no longer chosen and no press
 * asked for it. What ends at the same folder is a link to the skill, whoever made it. All else is the
 * person's own, and stays.
 */
export const skillLink = (
  now: {
    /** What a link there says, or null for no link. */
    readonly says: string | null;
    readonly isThere: boolean;
    readonly isSame: boolean;
  },
  own: string,
  skill: { readonly isChosen: boolean; readonly isPressed: boolean }
) => {
  if (!skill.isChosen) {
    return now.says === own && !skill.isPressed
      ? SkillLink.Unlink()
      : SkillLink.Leave();
  }

  if (now.isSame) {
    return SkillLink.Leave();
  }

  return now.isThere ? SkillLink.NotOurs() : SkillLink.Link();
};
