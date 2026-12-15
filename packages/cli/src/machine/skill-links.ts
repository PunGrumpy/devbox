import path from "node:path";

import type { SkillRef } from "@devbox/machine/skill-refs.ts";
import { Data, Option } from "effect";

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
  Linked: {};
  Link: {};
  Unlink: {};
  NotOurs: {};
}>;

export const SkillLink = Data.taggedEnum<SkillLink>();

/**
 * What one name in a home other than the default one gets. A link into the default home's skills is
 * devbox's: it is linked again when it points at the wrong skill, and taken off once the skill is no
 * longer added. A directory, a file, or a link somewhere else is the user's own and stays.
 */
export const skillLink = (
  now: {
    readonly target: Option.Option<string>;
    readonly there: boolean;
  },
  source: { readonly path: string; readonly dir: string },
  added: boolean
) =>
  Option.match(now.target, {
    onSome: (target) => {
      if (path.dirname(target) !== source.dir) {
        return SkillLink.NotOurs();
      }

      if (!added) {
        return SkillLink.Unlink();
      }

      return target === source.path ? SkillLink.Linked() : SkillLink.Link();
    },
    onNone: () => {
      if (now.there) {
        return SkillLink.NotOurs();
      }

      return added ? SkillLink.Link() : SkillLink.Linked();
    },
  });
