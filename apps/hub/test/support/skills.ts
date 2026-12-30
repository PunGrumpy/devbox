import { skillRefOf } from "@/lib/skills";
import type { SkillsList } from "@/lib/skills-list";

/** The ref `text` names, which has to be one. */
export const refOf = (text: string) => {
  const ref = skillRefOf(text);

  if (ref === null) {
    throw new Error(`${text} is no ref`);
  }

  return ref;
};

type Told = SkillsList["skills"][number];

/** A skill that two accounts see and that has no source, changed by `over`. */
export const told = (name: string, over: Partial<Told> = {}) =>
  ({
    name,
    broken: null,
    description: `Helps with ${name}.`,
    hashes: ["aaaaaaaa"],
    isCut: false,
    seenBy: [0, 1],
    source: null,
    ...over,
  }) satisfies Told;

/** The list of a machine with two accounts that has `skills`, changed by `over`. */
export const listOf = (skills: Told[], over: Partial<SkillsList> = {}) =>
  ({
    skills,
    accounts: ["claudeAgent", "claudeAgent_2"],
    knowsSources: true,
    left: 0,
    readAt: "2026-12-28T10:00:00.000Z",
    rev: "a1b2c3d4e5f6",
    ...over,
  }) satisfies SkillsList;
