import { countText } from "@/lib/count";
import { ago, lastSeen } from "@/lib/machines";
import type { Machine } from "@/lib/machines";
import type { SkillsAnswer, SkillsList } from "@/lib/skills-list";

type Told = SkillsList["skills"][number];

type Other = SkillsAnswer["others"][number];

type There = NonNullable<Other["list"]>["skills"][number];

/** An account of a machine, and whether it sees the skill. */
export interface Seer {
  /** Its id on the machine, since two can have one name. */
  readonly id: string;
  readonly name: string;
  readonly sees: boolean;
}

/** Another machine, and what the hub knows of the skill there. */
export interface Place {
  readonly name: string;
  readonly words: string;
}

/**
 * The accounts of a list and whether each sees a skill, those that do not first. `names` are those of
 * the list's accounts, in their order. None where no agent can read the skill.
 */
export const seersOf = (
  { broken, seenBy }: Pick<Told, "broken" | "seenBy">,
  { accounts }: Pick<SkillsList, "accounts">,
  names: readonly string[]
) => {
  const seers = new Set(seenBy);

  return broken === null
    ? accounts
        .map(
          (id, at) =>
            ({
              id,
              name: names[at] ?? id,
              sees: seers.has(at),
            }) satisfies Seer
        )
        .toSorted((a, b) => Number(a.sees) - Number(b.sees))
    : [];
};

/** How many of `seers` do not see a skill, or null where there is no account to say it of. */
export const seenWords = (seers: readonly Seer[]) => {
  const [only] = seers;
  const missing = seers.filter(({ sees }) => !sees).length;

  if (only === undefined) {
    return null;
  }

  if (seers.length === 1) {
    return only.sees
      ? "Its one account sees it."
      : "Its one account does not see it.";
  }

  if (missing === 0) {
    return `All ${countText(seers.length)} accounts see it.`;
  }

  return missing === seers.length
    ? `None of its ${countText(seers.length)} accounts sees it.`
    : `${countText(missing)} of ${countText(seers.length)} accounts ${missing === 1 ? "does" : "do"} not see it.`;
};

const textsWords = (here: ReadonlySet<string>, there: readonly string[]) => {
  const more = there.filter((hash) => !here.has(hash)).length;
  const many = countText(there.length);

  if (more === 0) {
    if (there.length < here.size) {
      return `${many} of the ${countText(here.size)} texts here`;
    }

    return there.length === 1 ? "the same text" : `the same ${many} texts`;
  }

  if (there.length === 1) {
    return "another text";
  }

  return more === there.length
    ? `${many} other texts`
    : `${many} texts, ${countText(more)} of them not here`;
};

const oddOf = (here: Told, there: There) => {
  if (there.broken !== null) {
    return "one that no agent can read";
  }

  if (here.broken !== null) {
    return "one that agents can read";
  }

  return there.hashes.length === 0 || here.hashes.length === 0
    ? "one whose text the hub cannot compare"
    : null;
};

const whatOf = (here: Told, there: There) => {
  const own = new Set(here.hashes);
  const odd = oddOf(here, there);

  return {
    isSame: odd === null && there.hashes.every((hash) => own.has(hash)),
    what: odd ?? textsWords(own, there.hashes),
  };
};

const ASKING = "The hub is asking it for its skills.";

const TOO_OLD = "Its devbox is too old to say.";

const NO_TRUST = "It does not trust this hub yet.";

const whyUntold = ({ skills, spoke }: Machine) => {
  if (skills !== undefined) {
    return ASKING;
  }

  if (spoke === null) {
    return "No devboxd there answers the hub.";
  }

  return spoke === "untrusted" ? NO_TRUST : TOO_OLD;
};

const whyUnsure = (state: Other["state"], machine: Machine) => {
  switch (state) {
    case "current": {
      return null;
    }

    case "asking": {
      return ASKING;
    }

    case "changing": {
      return "Its skills changed while the hub read them.";
    }

    case "no-answer": {
      return "It did not answer when the hub asked.";
    }

    case "unreadable": {
      return "The hub could not read the list it sent.";
    }

    case "not-allowed": {
      return "Its devboxd does not let the hub ask.";
    }

    case "old-devbox": {
      return TOO_OLD;
    }

    case "untrusted": {
      return NO_TRUST;
    }

    case "untold": {
      return whyUntold(machine);
    }

    default: {
      return state satisfies never;
    }
  }
};

const offWords = (machine: Machine, now: number) => {
  const seen = lastSeen(machine, now);

  return seen === null ? "It is off." : `It went off ${seen}.`;
};

const whenOf = (readAt: string, now: number) =>
  Number.isNaN(Date.parse(readAt))
    ? "when the hub read it last"
    : ago(readAt, now);

const isPast = (name: string, { left, skills }: NonNullable<Other["list"]>) =>
  left > 0 && name > (skills.at(-1)?.name ?? "");

const placeOf = (
  here: Told,
  machine: Machine,
  other: Other | undefined,
  now: number
) => {
  const { name } = machine;
  const { list = null, state = "asking" } = other ?? {};

  const why =
    machine.state === "offline"
      ? offWords(machine, now)
      : whyUnsure(state, machine);

  const said = (kind: string, words: string | null) => ({
    kind,
    name,
    words: [words, why].filter((each) => each !== null).join(" "),
  });

  if (list === null) {
    return said(
      "unsure",
      machine.state === "offline" ? "The hub has not read its skills." : null
    );
  }

  const there = list.skills.find((each) => each.name === here.name);
  const when = why === null ? "" : ` ${whenOf(list.readAt, now)}`;

  if (there !== undefined) {
    const { isSame, what } = whatOf(here, there);

    return said(
      isSame ? "same" : "differs",
      `${why === null ? "Has" : "Had"} ${what}${when}.`
    );
  }

  return isPast(here.name, list)
    ? said("unsure", "It has more skills than its list holds.")
    : said("without", `${why === null ? "Does" : "Did"} not have it${when}.`);
};

/**
 * Where else a skill is: the machines that have it, with another text first, those that cannot say and why, and those without
 * it. `machines` are the hub's, and `own` is the one the list is of.
 */
export const placesOf = (
  here: Told,
  others: SkillsAnswer["others"],
  machines: readonly Machine[],
  own: string,
  now: number
) => {
  const known = new Map(others.map((other) => [other.machine, other]));

  const places = Map.groupBy(
    machines.flatMap((machine) =>
      machine.name === own
        ? []
        : [placeOf(here, machine, known.get(machine.name), now)]
    ),
    ({ kind }) => kind
  );

  return {
    has: [...(places.get("differs") ?? []), ...(places.get("same") ?? [])],
    unsure: places.get("unsure") ?? [],
    without: places.get("without") ?? [],
  } satisfies Record<string, readonly Place[]>;
};

/** What a dialog that stays open says once its skill is not in the list any more. */
export const goneWords = (
  title: string,
  machine: string,
  { left }: Pick<SkillsList, "left">
) =>
  left === 0
    ? `${title} is not on ${machine} any more.`
    : `${title} is not in the list of ${machine} any more.`;

/** Of when the list is, where it is not the one the machine has now. */
export const heldWords = (
  { readAt }: Pick<SkillsList, "readAt">,
  now: number
) => `This is what it had ${whenOf(readAt, now)}.`;
