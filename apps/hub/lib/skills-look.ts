import { countText, listed } from "@/lib/count";
import { repoOf, skillOf } from "@/lib/skills";
import type { SkillRef } from "@/lib/skills";
import type { SkillsAnswer, SkillsList } from "@/lib/skills-list";

type Told = SkillsList["skills"][number];

/** One skill as a row of the page shows it. */
export interface LookSkill {
  /** What it says it is for, on one line, or null where it says nothing. */
  readonly about: string | null;
  /** The accounts that do not see it, by name. */
  readonly blind: readonly string[];
  /** Why no agent can read it, or null where one can. */
  readonly broken: string | null;
  /** How many copies here have a text of their own. */
  readonly copies: number;
  /** The other machines where it has a text that no copy here has. */
  readonly elsewhere: readonly string[];
  /** Its name on the machine, which is its key. */
  readonly name: string;
  /** The repo it came from, or null where none is known. */
  readonly repo: string | null;
  /** Its name as the page writes it. */
  readonly title: string;
  readonly words: string;
}

const UNSEEN = /[\p{Bidi_Control}\p{Default_Ignorable_Code_Point}]/gu;
const JOINS: ReadonlySet<string> = new Set(["\u200C", "\u200D", "\uFE0F"]);
const BREAKS = /[\p{Cc}\p{Zl}\p{Zp}\s]+/gu;

/**
 * Text by other people as one line of plain words: no control character, no line break, and nothing
 * that turns its direction or hides in it. What joins letters and emoji stays.
 */
export const plainLine = (text: string) =>
  text
    .replaceAll(BREAKS, " ")
    .replaceAll(UNSEEN, (each) => (JOINS.has(each) ? each : ""))
    .trim();

const NAMELESS = "A name that cannot be shown";

/** A skill's name as the page writes it, whatever a folder is called. */
export const titleOf = (name: string) => {
  const title = plainLine(name);

  return title.replaceAll(UNSEEN, "").trim() === "" ? NAMELESS : title;
};

const SCHEME = /^[a-z][a-z0-9+.-]*:\/\//u;

/** The repo of a skill as a page shows it, on one line, or null where it has none. */
export const repoFrom = (source: string | null) => {
  const repo = plainLine(source ?? "").replace(SCHEME, "");

  return repo === "" ? null : repo;
};

/** A repo in two parts, so that what tells it from others of one owner is the last to be cut. */
export const partsOf = (repo: string) => {
  const at = repo.lastIndexOf("/");

  return { own: repo.slice(at + 1), owner: repo.slice(0, Math.max(at, 0)) };
};

const foundAs = (text: string) => text.normalize("NFKC").toLowerCase();

const aboutOf = ({ description, isCut }: Told) => {
  const said = plainLine(description ?? "");

  if (said === "") {
    return null;
  }

  return isCut ? `${said}…` : said;
};

const textsOf = ({ others }: Pick<SkillsAnswer, "others">) =>
  others.flatMap(({ list, machine }) =>
    list === null
      ? []
      : [
          {
            machine,
            texts: new Map(list.skills.map((each) => [each.name, each.hashes])),
          },
        ]
  );

const ORDER = new Intl.Collator("en", { numeric: true });

const byTitle = (a: LookSkill, b: LookSkill) => ORDER.compare(a.title, b.title);

const has = {
  all: () => true,
  broken: ({ broken }: LookSkill) => broken !== null,
  differs: ({ copies, elsewhere }: LookSkill) =>
    copies > 1 || elsewhere.length > 0,
  loose: ({ broken, repo }: LookSkill) => broken === null && repo === null,
  unseen: ({ blind }: LookSkill) => blind.length > 0,
};

/** The ways to narrow the skills of a machine. */
export type SkillFilter = keyof typeof has;

const FILTERS = [
  { key: "all", label: "All" },
  { key: "loose", label: "No source" },
  { key: "unseen", label: "Not seen" },
  { key: "differs", label: "Differs" },
  { key: "broken", label: "Broken" },
] as const satisfies readonly { key: SkillFilter; label: string }[];

/** Some skills under one line, which opens to them. */
export interface SkillGroup {
  readonly key: string;
  readonly kind: "loose" | "repo" | "singles";
  readonly label: string;
  readonly skills: readonly LookSkill[];
}

const FEW = 12;
const WORDED = 3;

const firstWord = (title: string) =>
  title.split(/[-_.:\s]/u)[0]?.toLowerCase() ?? "";

const bySize = (a: SkillGroup, b: SkillGroup) =>
  b.skills.length - a.skills.length || ORDER.compare(a.label, b.label);

const repoGroups = (skills: readonly LookSkill[]) => {
  const repos = Map.groupBy(
    skills.filter(({ repo }) => repo !== null),
    ({ repo }) => repo ?? ""
  );

  const singles = [...repos.values()].filter(({ length }) => length === 1);
  const isOne = singles.length === 1;

  const own = [...repos].flatMap(([repo, each]) =>
    each.length > 1 || isOne
      ? [
          {
            key: `repo ${repo}`,
            kind: "repo",
            label: repo,
            skills: each,
          } satisfies SkillGroup,
        ]
      : []
  );

  return [
    ...own.toSorted(bySize),
    ...(singles.length > 1
      ? [
          {
            key: "singles",
            kind: "singles",
            label: "repos with one skill each",
            skills: singles.flat(),
          } satisfies SkillGroup,
        ]
      : []),
  ];
};

const looseGroups = (skills: readonly LookSkill[], knowsSources: boolean) => {
  const words = Map.groupBy(skills.filter(has.loose), ({ title }) =>
    firstWord(title)
  );

  const isBig = (word: string, { length }: readonly LookSkill[]) =>
    word !== "" && length >= WORDED;

  const big = [...words].flatMap(([word, each]) =>
    isBig(word, each)
      ? [
          {
            key: `word ${word}`,
            kind: "loose",
            label: `${word}-…`,
            skills: each,
          } satisfies SkillGroup,
        ]
      : []
  );

  const rest = [...words].flatMap(([word, each]) =>
    isBig(word, each) ? [] : each
  );

  const alone = knowsSources ? "No source" : "Every name";

  return [
    ...big.toSorted(bySize),
    ...(rest.length === 0
      ? []
      : [
          {
            key: "rest",
            kind: "loose",
            label: big.length === 0 ? alone : "Other names",
            skills: rest.toSorted(byTitle),
          } satisfies SkillGroup,
        ]),
  ];
};

const sortedGroups = (skills: readonly LookSkill[], knowsSources: boolean) => {
  const broken = skills.filter(has.broken);

  return [
    ...repoGroups(skills.filter((skill) => !has.broken(skill))),
    ...looseGroups(skills, knowsSources),
    ...(broken.length === 0
      ? []
      : [
          {
            key: "broken",
            kind: "loose",
            label: "Folders no agent can read",
            skills: broken,
          } satisfies SkillGroup,
        ]),
  ];
};

/**
 * The skills of a machine as its page shows them: each with what stands out about it, in groups by
 * where they came from, and how many each filter holds. `names` are those of the list's accounts, in
 * their order.
 */
export const lookOf = (
  list: SkillsList,
  others: SkillsAnswer["others"],
  names: readonly string[]
) => {
  const { knowsSources } = list;
  const places = textsOf({ others });

  const elsewhereOf = ({ hashes, name }: Told) => {
    const own = new Set(hashes);

    return own.size === 0
      ? []
      : places.flatMap(({ machine, texts }) =>
          texts.get(name)?.some((hash) => !own.has(hash)) === true
            ? [machine]
            : []
        );
  };

  const skills = list.skills
    .map((told) => {
      const { broken, hashes, name, seenBy } = told;
      const about = aboutOf(told);
      const repo = repoFrom(told.source);
      const title = titleOf(name);
      const seers = new Set(seenBy);

      return {
        about,
        broken,
        name,
        repo,
        title,
        blind: broken === null ? names.filter((_, at) => !seers.has(at)) : [],
        copies: hashes.length,
        elsewhere: elsewhereOf(told),
        words: foundAs([title, repo ?? "", about ?? ""].join("\n")),
      } satisfies LookSkill;
    })
    .toSorted(byTitle);

  const counts = {
    all: skills.length,
    broken: skills.filter(has.broken).length,
    differs: skills.filter(has.differs).length,
    loose: knowsSources ? skills.filter(has.loose).length : 0,
    unseen: skills.filter(has.unseen).length,
  } satisfies Record<SkillFilter, number>;

  return {
    counts,
    knowsSources,
    skills,
    accounts: names,
    groups: skills.length > FEW ? sortedGroups(skills, knowsSources) : null,
    left: list.left,
  };
};

export type SkillsLook = ReturnType<typeof lookOf>;

interface Chosen {
  readonly ref: SkillRef;
}

/**
 * Which rows devbox put there, by the skill's name, and what was chosen and is in none of them. A
 * list that does not know its sources goes by names alone.
 */
export const chosenIn = <Each extends Chosen>(
  { knowsSources, skills }: SkillsLook,
  chosen: readonly Each[]
) => {
  const rows = new Map<string, Each>();
  const found = new Set<Each>();

  for (const each of chosen) {
    const repo = repoOf(each.ref).toLowerCase();
    const only = skillOf(each.ref);

    for (const { name, repo: from } of skills) {
      const isFrom = knowsSources ? from === repo : only !== null;

      if (isFrom && (only === null || only === name)) {
        found.add(each);
        rows.set(name, each);
      }
    }
  }

  return { rows, missing: chosen.filter((each) => !found.has(each)) };
};

/** The filters that hold something, and the chosen one, which stays while a person stands on it. */
export const filtersOf = (
  counts: SkillsLook["counts"],
  chosen: SkillFilter
) => {
  const shown = FILTERS.flatMap(({ key, label }) =>
    key === "all" || key === chosen || counts[key] > 0
      ? [{ count: counts[key], key, label }]
      : []
  );

  return shown.length > 1 ? shown : [];
};

/** The skills that pass a filter and hold every word a person typed, in any order. */
export const skillsFound = (
  skills: readonly LookSkill[],
  filter: SkillFilter,
  query: string
) => {
  const words = foundAs(query)
    .split(/\s+/u)
    .filter((word) => word !== "");

  return skills.filter(
    (skill) =>
      has[filter](skill) && words.every((word) => skill.words.includes(word))
  );
};

/** What the act is called that takes off a skill devbox put there, which may be its whole repo. */
export const offWords = (ref: SkillRef | null) =>
  ref !== null && skillOf(ref) === null
    ? `Take every skill in ${repoOf(ref)} off…`
    : "Take it off…";

const NAMED = 3;

/** Some names as running words, and how many more there are. */
export const namedOf = (names: readonly string[], more: string) =>
  names.length > NAMED + 1
    ? listed([
        ...names.slice(0, NAMED),
        `${countText(names.length - NAMED)} more ${more}`,
      ])
    : listed(names);

const manySkills = (count: number) =>
  `${countText(count)} ${count === 1 ? "skill" : "skills"}`;

const unseenFact = ({ accounts, skills }: SkillsLook) => {
  const missing = accounts
    .flatMap((name) => {
      const count = skills.filter(({ blind }) => blind.includes(name)).length;

      return count === 0 ? [] : [{ count, name }];
    })
    .toSorted((a, b) => b.count - a.count);

  const [most] = missing;

  if (most === undefined) {
    return null;
  }

  const who = missing.map(({ name }) => name);

  if (missing.every(({ count }) => count === most.count)) {
    return `${namedOf(who, "accounts")} ${who.length === 1 ? "does" : "do"} not see ${manySkills(most.count)}.`;
  }

  const said = missing
    .slice(0, NAMED)
    .map(({ count, name }, at) =>
      at === 0
        ? `${name} does not see ${manySkills(count)}`
        : `${name} ${countText(count)}`
    );

  const more = missing.length - NAMED;

  return `${listed(
    more > 0 ? [...said, `${countText(more)} more accounts miss some`] : said
  )}.`;
};

const differsFact = ({ skills }: SkillsLook) => {
  const away = skills.filter(({ elsewhere }) => elsewhere.length > 0);
  const twice = skills.filter(({ copies }) => copies > 1).length;
  const where = [...new Set(away.flatMap(({ elsewhere }) => elsewhere))];

  return [
    away.length === 0
      ? null
      : `${manySkills(away.length)} ${away.length === 1 ? "has" : "have"} another text on ${namedOf(where, "machines")}.`,
    twice === 0
      ? null
      : `${manySkills(twice)} ${twice === 1 ? "has" : "have"} copies here that are not the same.`,
  ]
    .filter((words) => words !== null)
    .join(" ");
};

const looseFact = ({ counts: { loose } }: SkillsLook) =>
  loose === 1
    ? "1 skill has no source, so devbox cannot put it on another machine."
    : `${manySkills(loose)} have no source, so devbox cannot put them on another machine.`;

const brokenFact = ({ counts: { broken } }: SkillsLook) =>
  broken === 1
    ? "1 folder holds no skill that an agent can read."
    : `${countText(broken)} folders hold no skill that an agent can read.`;

const FACTS = [
  "unseen",
  "differs",
  "loose",
  "broken",
] as const satisfies readonly SkillFilter[];

/** What there is to know of the skills of a machine, each with the filter that shows which. */
export const factsOf = (look: SkillsLook) => {
  const { counts } = look;

  const said = {
    unseen: unseenFact(look),
    differs: counts.differs === 0 ? null : differsFact(look),
    loose: counts.loose === 0 ? null : looseFact(look),
    broken: counts.broken === 0 ? null : brokenFact(look),
  };

  return FACTS.flatMap((filter) =>
    said[filter] === null
      ? []
      : [{ filter, count: counts[filter], words: said[filter] }]
  );
};

/** What stands out about one skill, as its row says it, or null where nothing does. */
export const oddWords = (
  { blind, broken, copies, elsewhere }: LookSkill,
  accounts: number
) => {
  if (broken !== null) {
    return "broken";
  }

  const unseen =
    blind.length === accounts
      ? "no account sees it"
      : `not seen by ${namedOf(blind, "accounts")}`;

  const said = [
    blind.length === 0 ? null : unseen,
    elsewhere.length === 0
      ? null
      : `another text on ${namedOf(elsewhere, "machines")}`,
    copies > 1 ? `${countText(copies)} texts here` : null,
  ].filter((words) => words !== null);

  return said.length === 0 ? null : said.join(", ");
};

const BROKEN = new Map([
  ["gone", "It is a link to a folder that is gone."],
  ["no-file", "Its folder has no SKILL.md."],
  ["no-head", "Its SKILL.md lacks the head that agents read."],
]);

/** What a skill is for, or why nobody can say. */
export const aboutWords = ({ about, broken }: LookSkill) =>
  broken === null
    ? (about ?? "It does not say what it is for.")
    : (BROKEN.get(broken) ?? "No agent can read it.");
