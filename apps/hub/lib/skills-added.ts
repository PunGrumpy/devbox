import { countText, listed } from "@/lib/count";
import type { Machine } from "@/lib/machines";
import { linkable } from "@/lib/skill-link";
import { repoOf, skillOf } from "@/lib/skills";
import type { SkillRef } from "@/lib/skills";
import type { SkillsList } from "@/lib/skills-list";
import { plainLine } from "@/lib/skills-look";

const NAMED = 3;

const isOf = (
  { name, source }: SkillsList["skills"][number],
  refs: readonly SkillRef[]
) => {
  const from = source?.toLowerCase();

  return refs.some((ref) => {
    const only = skillOf(ref);

    return from === repoOf(ref).toLowerCase() && (only ?? name) === name;
  });
};

const someOf = (names: readonly string[]) =>
  names.length > NAMED + 1
    ? listed([
        ...names.slice(0, NAMED),
        `${countText(names.length - NAMED)} more accounts`,
      ])
    : listed(names);

/**
 * The skills of `list` that `refs` put there and that not every account of `machine` sees, or that a
 * press linked. `names` are those of the list's accounts, in their order.
 */
export const addedSkills = (
  list: SkillsList,
  names: readonly string[],
  refs: readonly SkillRef[],
  { name: machine }: Pick<Machine, "name">
) =>
  list.skills.flatMap((skill) => {
    const { broken, name, seenBy } = skill;

    if (broken !== null || !isOf(skill, refs)) {
      return [];
    }

    const seers = new Set(seenBy);
    const blind = names.filter((_, at) => !seers.has(at));
    const { lines, why } = linkable({ ...list, skills: [skill] }, names);
    const linked = lines.filter((line) => line.linked > 0).length;

    return blind.length + linked === 0
      ? []
      : [
          {
            linked,
            name,
            why,
            count: lines.filter((line) => line.count > 0).length,
            words: [
              `${plainLine(name)} is on ${machine}.`,
              blind.length === 0
                ? null
                : `${someOf(blind)} ${blind.length === 1 ? "does" : "do"} not see it.`,
            ]
              .filter((words) => words !== null)
              .join(" "),
          },
        ];
  });
