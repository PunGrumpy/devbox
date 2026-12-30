import { countText } from "@/lib/count";
import type { LinkTold } from "@/lib/link-ops";

const WHY_LEFT = new Map([
  ["there", "something else has the name there"],
  ["apart", "the skills folder of the account is a link to somewhere else"],
  ["replaced", "what is there now is not the link made here"],
  ["chosen", "devbox keeps one there, for what was chosen for the machine"],
  ["failed", "the files there could not be changed"],
]);

const UNKNOWN = "a newer devbox knows why";

const EXPECTED: ReadonlySet<string> = new Set([
  "broken",
  "not-linked",
  "own",
  "seen",
]);

const linksWere = (count: number) =>
  `${countText(count)} ${count === 1 ? "link was" : "links were"}`;

const leftWords = ({ act, left }: LinkTold) => {
  const done = act === "link" ? "made" : "taken back";

  return Object.entries(left).flatMap(([reason, count]) =>
    count === 0 || EXPECTED.has(reason)
      ? []
      : [`${linksWere(count)} not ${done}: ${WHY_LEFT.get(reason) ?? UNKNOWN}.`]
  );
};

/** What a press was for: one skill or each of them, and one account or each of them. */
export interface PressedFor {
  /** The id of an account, or null for each. */
  readonly account: string | null;
  /** The name of a skill, or null for each. */
  readonly skill: string | null;
}

const whoOf = (
  { accounts }: Pick<LinkTold, "accounts">,
  names: readonly string[]
) => {
  const [only] = accounts;

  return accounts.length === 1 && only !== undefined
    ? { isOne: true, who: names[only.at] ?? "1 account" }
    : { isOne: false, who: `${countText(accounts.length)} accounts` };
};

const linkedWords = (
  { account, skill }: PressedFor,
  told: LinkTold,
  names: readonly string[]
) => {
  const { isOne, who } = whoOf(told, names);
  const many = `${countText(told.skills)} ${told.skills === 1 ? "skill" : "skills"}`;
  const more = many.replace(" ", " more ");

  if (skill !== null) {
    return account === null ? `Linked it for ${who}.` : "Sees it now.";
  }

  if (account !== null) {
    return `Sees ${more}.`;
  }

  return isOne ? `${who} sees ${more}.` : `Linked ${many} for ${who}.`;
};

const backWords = (
  { account, skill }: PressedFor,
  told: LinkTold,
  names: readonly string[]
) => {
  const what =
    skill === null
      ? `${countText(told.skills)} ${told.skills === 1 ? "skill" : "skills"}`
      : "it";

  return account === null
    ? `Took ${what} back from ${whoOf(told, names).who}.`
    : `Took ${what} back.`;
};

/**
 * What the page says of a press once the machine has answered. One for a single account is read
 * beside its name. Claude Code sees a skill that comes while a session is open, so nobody has to
 * start one anew. `names` are those of the list's accounts, in their order.
 */
export const toldWords = (
  pressed: PressedFor,
  told: LinkTold,
  names: readonly string[]
) => {
  const left = leftWords(told);

  if (told.skills === 0) {
    return ["Nothing changed.", ...left].join(" ");
  }

  return (
    told.act === "unlink"
      ? [backWords(pressed, told, names), ...left]
      : [
          linkedWords(pressed, told, names),
          `Open sessions pick ${told.skills === 1 ? "it" : "them"} up too.`,
          ...left,
        ]
  ).join(" ");
};
