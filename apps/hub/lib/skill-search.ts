import { z } from "zod";

import { refWords, skillRefOf } from "@/lib/skills";
import type { SkillRef } from "@/lib/skills";

/** A skill skills.sh found, as the hub passes it on. */
export interface FoundSkill {
  readonly ref: SkillRef;
  readonly installs: number;
}

const HTTP_UNAUTHORIZED = 401;

/** The fewest and most characters of trimmed text the hub searches skills.sh for. */
export const SEARCH_CHARS = { min: 2, max: 64 } as const;

/** How long typing must pause before the field asks the hub. */
export const SEARCH_PAUSE_MS = 250;

const foundSchema = z.object({
  skills: z.array(
    z.object({
      installs: z.number().int().nonnegative().catch(0),
      ref: z.string(),
    })
  ),
});

/** Why a search found nothing to show: the session ended, or skills.sh or the hub did not answer. */
export class SearchFailedError extends Error {
  readonly signedOut: boolean;

  constructor(signedOut: boolean) {
    super(signedOut ? "signed out" : "skills.sh is not answering");
    this.name = "SearchFailedError";
    this.signedOut = signedOut;
  }
}

/**
 * What the hub finds on skills.sh for `text`: each result that is a ref, once. Text the hub would
 * refuse finds nothing without asking. Throws `SearchFailedError` when there is no answer to show.
 */
export const searchSkills = async (text: string, signal: AbortSignal) => {
  const q = text.trim();

  if (q.length < SEARCH_CHARS.min || q.length > SEARCH_CHARS.max) {
    return [];
  }

  const response = await fetch(
    `/api/skills?${new URLSearchParams({ q }).toString()}`,
    { cache: "no-store", signal }
  );

  if (response.status === HTTP_UNAUTHORIZED) {
    throw new SearchFailedError(true);
  }

  const parsed = foundSchema.safeParse(await response.json().catch(() => null));

  if (!response.ok || !parsed.success) {
    throw new SearchFailedError(false);
  }

  return parsed.data.skills.flatMap(({ installs, ref }) => {
    const found = skillRefOf(ref);

    return found === null
      ? []
      : [{ installs, ref: found } satisfies FoundSkill];
  });
};

const COMPACT = new Intl.NumberFormat("en", { notation: "compact" });

/** How many times a skill was installed, in a few characters: `96k installs`, `1 install`. */
export const installsWords = (installs: number) =>
  `${COMPACT.format(installs).toLowerCase()} ${installs === 1 ? "install" : "installs"}`;

/** The ref typed text names, so it can be added without a search, or null. */
export const typedRef = (text: string) => skillRefOf(text.trim());

/** What the row that adds a typed ref says: `Add turborepo from vercel/turborepo`. */
export const addWords = (ref: SkillRef) => `Add ${refWords(ref)}`;

/** What the field says once a ref is added. */
export const addedWords = (ref: SkillRef) => `Added ${refWords(ref)}`;

export const SEARCHING = "Searching skills.sh…";

export const NOT_ANSWERING =
  "skills.sh is not answering. Name a skill as owner/repo or owner/repo@skill.";

/** What the field says when skills.sh finds nothing for `text`. */
export const noMatchWords = (text: string) =>
  `No skill matches "${text.trim()}". Name one as owner/repo or owner/repo@skill.`;
