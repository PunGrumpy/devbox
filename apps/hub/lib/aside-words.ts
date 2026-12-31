import type { AsideTold } from "@/lib/aside-ops";
import { countText } from "@/lib/count";
import type { Machine } from "@/lib/machines";
import { repoOf, skillOf } from "@/lib/skills";
import type { SkillRef } from "@/lib/skills";
import type { SkillsAnswer, SkillsList } from "@/lib/skills-list";
import { namedOf, repoFrom } from "@/lib/skills-look";

type Told = SkillsList["skills"][number];

/** A skill that was taken off, and that the machine still has. */
export type AsideRow = NonNullable<SkillsList["aside"]>[number];

const DAY_MS = 24 * 60 * 60 * 1000;

/** For how many days a machine keeps a skill that was taken off, as `ASIDE_DAYS` in packages/machine/src/skill-aside.ts has it. */
export const KEPT_DAYS = 30;

const FEW = 3;

const joined = (parts: readonly (string | null)[]) =>
  parts.filter((words) => words !== null).join(" ");

const whoWords = (who: readonly string[], all: number) =>
  who.length > FEW && who.length === all
    ? `all ${countText(all)} accounts`
    : namedOf(who, "accounts");

const goesFrom = (
  { broken, isLink = false, keptBy = [], ownOf, seenBy }: Told,
  names: readonly string[],
  machine: string
) => {
  if (broken !== null) {
    return `It goes from ${machine}. No agent can read it.`;
  }

  const nameOf = (at: number) => names[at] ?? "an account";
  const keeps = new Set(keptBy);
  const losing = seenBy.flatMap((at) => (keeps.has(at) ? [] : [nameOf(at)]));
  const lose = losing.length === 1 ? "loses" : "lose";
  const see = keptBy.length === 1 ? "sees" : "see";

  const from =
    ownOf === undefined
      ? machine
      : `${nameOf(ownOf)}’s own folder on ${machine}`;

  return joined([
    losing.length === 0
      ? `It goes from ${from}.`
      : `It goes from ${from}, and ${whoWords(losing, names.length)} ${lose} it.`,
    keptBy.length === 0
      ? null
      : `${namedOf(keptBy.map(nameOf), "accounts")} still ${see} one of that name.`,
    isLink
      ? "Only the link to it goes, and the folder it leads to stays."
      : null,
  ]);
};

type Other = SkillsAnswer["others"][number];

const placeOf = (
  { hashes, name }: Told,
  { state }: Machine,
  other: Other | undefined
) => {
  const list = other?.list ?? null;
  const there = list?.skills.find((each) => each.name === name);
  const isNow = state !== "offline" && other?.state === "current";

  if (there === undefined) {
    return isNow && list?.left === 0 ? "without" : "unsure";
  }

  if (!isNow) {
    return "had";
  }

  const own = new Set(hashes);

  return there.hashes.some((hash) => own.has(hash)) ? "same" : "differs";
};

const elsewhereWords = (
  told: Told,
  others: SkillsAnswer["others"],
  machines: readonly Machine[],
  own: string
) => {
  const known = new Map(others.map((other) => [other.machine, other]));

  const places = Map.groupBy(
    machines.filter(({ name }) => name !== own),
    (machine) => placeOf(told, machine, known.get(machine.name))
  );

  const namesOf = (place: ReturnType<typeof placeOf>) =>
    (places.get(place) ?? []).map(({ name }) => name);

  const same = namesOf("same");
  const differs = namesOf("differs");
  const had = namesOf("had");

  if (same.length + differs.length > 0) {
    return joined([
      same.length === 0
        ? null
        : `${namedOf(same, "machines")} ${same.length === 1 ? "has" : "have"} it too.`,
      differs.length === 0
        ? null
        : `${namedOf(differs, "machines")} ${differs.length === 1 ? "has" : "have"} one with another text.`,
    ]);
  }

  if (had.length > 0) {
    return `${namedOf(had, "machines")} had it too when the hub last read ${had.length === 1 ? "its" : "their"} skills.`;
  }

  return places.has("unsure")
    ? "No other machine that the hub can ask has it."
    : "No other machine has it.";
};

/**
 * What the page asks before it takes `told` off: from where it goes and who loses it, that it can come
 * back, and which other machine has it. `names` are those of the list's accounts, in their order.
 */
export const askWords = (
  told: Told,
  { others }: Pick<SkillsAnswer, "others">,
  names: readonly string[],
  machines: readonly Machine[],
  machine: string
) =>
  [
    goesFrom(told, names, machine),
    `You can put it back for ${KEPT_DAYS} days.`,
    elsewhereWords(told, others, machines, machine),
  ].join(" ");

const LONG_TITLE = 60;

const LETTERS = new Intl.Segmenter("en", { granularity: "grapheme" });

const shortened = (title: string) => {
  const letters = [...LETTERS.segment(title)].map(({ segment }) => segment);

  return letters.length > LONG_TITLE
    ? `${letters.slice(0, LONG_TITLE).join("")}…`
    : title;
};

/** What the page says once the machine took `title` off or put it back. `source` is the repo it came from. */
export const movedWords = (
  { act, left }: AsideTold,
  title: string,
  source: string | null
) => {
  if (act === "off") {
    return `Took ${shortened(title)} off.`;
  }

  return joined([
    `Put ${shortened(title)} back.`,
    left === 0
      ? null
      : `${countText(left)} ${left === 1 ? "link" : "links"} to it did not come back, since something else has ${left === 1 ? "its place" : "their places"}.`,
    source === null
      ? null
      : `Updates from ${source} may not reach it any more.`,
  ]);
};

interface Missing {
  readonly ref: SkillRef;
}

/**
 * Those of `missing` that are not there because a press took them off, which a machine may still say
 * it chose for up to a minute after. `gone` are the names of what was taken off.
 */
export const withoutGone = <Each extends Missing>(
  missing: readonly Each[],
  gone: ReadonlySet<string>,
  { aside = [] }: Pick<SkillsList, "aside">
) => {
  const from = new Set(
    aside.flatMap(({ name, source }) =>
      gone.has(name) ? [repoFrom(source)?.toLowerCase()] : []
    )
  );

  return missing.filter(({ ref }) => {
    const only = skillOf(ref);

    return only === null
      ? !from.has(repoOf(ref).toLowerCase())
      : !gone.has(only);
  });
};

const daysTo = (goes: string, now: number) =>
  Math.min(KEPT_DAYS, Math.ceil((Date.parse(goes) - now) / DAY_MS));

const whenWords = (days: number) => {
  if (Number.isNaN(days)) {
    return `${KEPT_DAYS} days after`;
  }

  if (days <= 0) {
    return "soon";
  }

  return `in ${countText(days)} ${days === 1 ? "day" : "days"}`;
};

/** For how long one can still be put back, in a word or three for its row. */
export const leftFor = ({ goes }: AsideRow, now: number) => {
  const days = daysTo(goes, now);

  if (Number.isNaN(days)) {
    return `${KEPT_DAYS} days at most`;
  }

  if (days <= 0) {
    return "goes soon";
  }

  return `${countText(days)} ${days === 1 ? "day" : "days"} left`;
};

const goesWords = ({ goes }: AsideRow, now: number) =>
  `goes for good ${whenWords(daysTo(goes, now))}`;

/** How many were taken off a machine and until when they can be put back, or null where none was. */
export const asideFact = (
  { aside = [], asideLeft = 0 }: SkillsList,
  now: number
) => {
  const count = aside.length + asideLeft;

  if (count === 0) {
    return null;
  }

  if (count === 1) {
    const [only] = aside;

    return only === undefined
      ? "1 skill was taken off."
      : `1 skill was taken off, and ${goesWords(only, now)}.`;
  }

  const were = `${countText(count)} skills were taken off, and`;
  const days = aside.map(({ goes }) => daysTo(goes, now));
  const first = Math.min(...days);

  if (asideLeft > 0) {
    return `${were} each goes for good ${KEPT_DAYS} days after.`;
  }

  return days.every((each) => each === first)
    ? `${were} go for good ${whenWords(first)}.`
    : `${were} the first goes for good ${whenWords(first)}.`;
};
