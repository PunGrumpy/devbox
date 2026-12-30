import { countText, listed } from "@/lib/count";
import { countWords } from "@/lib/host";
import type { Machine, SkillsHere } from "@/lib/machines";

const NAMED = 3;

const fromWords = ({ broken, count, repos, unsourced }: SkillsHere) => {
  if (count === 0) {
    return broken === 0
      ? "No skills here."
      : `No skills here but ${countWords(broken, "broken one")}.`;
  }

  if (unsourced === null || repos === null) {
    return `Where ${count === 1 ? "it" : "they"} came from cannot be read.`;
  }

  if (unsourced === count) {
    return "Without a source.";
  }

  const from = `rom ${countWords(repos, "repo")}`;

  return unsourced === 0
    ? `F${from}.`
    : `${countText(count - unsourced)} f${from} and ${countText(unsourced)} without a source.`;
};

/** What a person calls an account of a machine, by the id the machine has for it. */
export const accountName = (
  { accounts = [], copying }: Pick<Machine, "accounts" | "copying">,
  id: string
) =>
  [...accounts, ...(copying?.rest ?? [])].find((each) => each.id === id)
    ?.name ?? (id === "claudeAgent" ? "Claude Code" : id);

const unseenWords = (machine: Machine, { unlisted, unseen }: SkillsHere) => {
  const missing = Object.entries(unseen).toSorted(([, a], [, b]) => b - a);
  const more = Math.max(0, missing.length - NAMED) + unlisted;

  const said = [
    ...missing
      .slice(0, NAMED)
      .map(
        ([id, count]) =>
          `${accountName(machine, id)} does not see ${countText(count)}`
      ),
    ...(more === 0
      ? []
      : [
          `${countWords(more, "more account")} ${more === 1 ? "does" : "do"} not see all`,
        ]),
  ];

  return said.length === 0 ? null : `${listed(said)}.`;
};

/**
 * Where the skills on a machine came from and which accounts do not see them all, beside how many
 * there are, or null where its devbox is too old to say.
 */
export const skillsHereWords = (machine: Machine) => {
  const { skills } = machine;

  if (skills === undefined) {
    return null;
  }

  const { broken, count, unread } = skills;

  return [
    fromWords(skills),
    broken === 0 || count === 0
      ? null
      : `${countText(broken)} more ${broken === 1 ? "is" : "are"} broken.`,
    unread === 0 ? null : `${countWords(unread, "folder")} cannot be read.`,
    unseenWords(machine, skills),
  ]
    .filter((words) => words !== null)
    .join(" ");
};
