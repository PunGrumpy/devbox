import { describe, expect, test } from "bun:test";

import { nextAskMs } from "@/lib/skills-list";
import type { SkillsAnswer, SkillsList } from "@/lib/skills-list";
import {
  aboutWords,
  chosenIn,
  factsOf,
  filtersOf,
  lookOf,
  oddWords,
  partsOf,
  plainLine,
  skillsFound,
} from "@/lib/skills-look";
import { leftWords, standingWords } from "@/lib/skills-standing";

import { machine } from "./support/machine";
import { refOf } from "./support/skills";

type Told = SkillsList["skills"][number];

const told = (name: string, over: Partial<Told> = {}) =>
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

const listOf = (skills: Told[], over: Partial<SkillsList> = {}) =>
  ({
    skills,
    accounts: ["claudeAgent", "claudeAgent_2"],
    knowsSources: true,
    left: 0,
    readAt: "2026-12-28T10:00:00.000Z",
    rev: "a1b2c3d4e5f6",
    ...over,
  }) satisfies SkillsList;

const NAMES = ["Home", "Work"];

const look = (
  skills: Told[],
  over: Partial<SkillsList> = {},
  others: SkillsAnswer["others"] = []
) => lookOf(listOf(skills, over), others, NAMES);

const on = (name: string, skills: Told[] | null) => ({
  list: skills === null ? null : { skills },
  machine: name,
});

const many = (count: number, over: Partial<Told> = {}, start = "one") =>
  Array.from({ length: count }, (_, at) => told(`${start}-${at}`, over));

const sizesOf = ({ groups }: ReturnType<typeof look>) =>
  groups?.map(({ label, skills }) => [label, skills.length]) ?? null;

describe("the groups of the skills on a machine", () => {
  test("are not there for a dozen or fewer", () => {
    expect(look(many(12)).groups).toBeNull();
    expect(look(many(13)).groups).not.toBeNull();
  });

  test("are repos by size, the repos of one skill as one, words that three names begin with, then the rest", () => {
    const shown = look([
      ...many(2, { source: "marlowe/kit" }, "a"),
      ...many(5, { source: "fern/hill" }, "b"),
      told("solo", { source: "one/skill" }),
      told("lone", { source: "https://git.example.com/a/one" }),
      ...many(3, {}, "sheet"),
      ...many(2, {}, "pair"),
      told("x"),
      told("gone", { broken: "gone", hashes: [], source: "marlowe/kit" }),
    ]);

    expect(sizesOf(shown)).toEqual([
      ["fern/hill", 5],
      ["marlowe/kit", 2],
      ["repos with one skill each", 2],
      ["sheet-…", 3],
      ["Other names", 3],
      ["Folders no agent can read", 1],
    ]);
  });

  test("name a repo that alone has one skill, and say No source where no word comes back", () => {
    expect(
      sizesOf(
        look([
          ...many(11, { source: "fern/hill" }),
          told("solo", { source: "one/skill" }),
          told("x"),
        ])
      )
    ).toEqual([
      ["fern/hill", 11],
      ["one/skill", 1],
      ["No source", 1],
    ]);
  });

  test("never say that a source is missing where the machine cannot read its sources", () => {
    const shown = look(many(13), { knowsSources: false });

    expect(sizesOf(shown)).toEqual([["one-…", 13]]);
    expect(filtersOf(shown.counts, "all")).toEqual([]);
    expect(factsOf(shown)).toEqual([]);

    const words = ["ash", "birch", "cedar", "elm", "fir", "hazel", "larch"];

    const other = look(
      [...words, ...words.map((word) => `${word}wood`)].map((name) =>
        told(name)
      ),
      { knowsSources: false }
    );

    expect(sizesOf(other)).toEqual([["Every name", 14]]);
  });

  test("hold each skill once", () => {
    const skills = [
      ...many(20),
      ...many(9, { source: "a/b" }, "two"),
      told("-odd"),
      told("bad", { broken: "no-file" }),
    ];

    const grouped = look(skills).groups?.flatMap((group) =>
      group.skills.map(({ name }) => name)
    );

    expect(grouped?.toSorted()).toEqual(
      skills.map(({ name }) => name).toSorted()
    );
  });
});

const skillIn = (over: Partial<Told>, others: SkillsAnswer["others"] = []) => {
  const { accounts, skills } = look([told("knots", over)], {}, others);
  const [skill] = skills;

  return skill === undefined ? undefined : oddWords(skill, accounts.length);
};

const wordsFor = (over: Partial<Told>) =>
  look([told("knots", over)]).skills.map(aboutWords)[0];

describe("what stands out about a skill", () => {
  test("is who does not see it", () => {
    expect(skillIn({})).toBeNull();
    expect(skillIn({ seenBy: [0] })).toBe("not seen by Work");
    expect(skillIn({ seenBy: [] })).toBe("no account sees it");
  });

  test("is another text on another machine, but not the same one or a broken one there", () => {
    const others = [
      on("laptop", [told("knots", { hashes: ["bbbbbbbb"] })]),
      on("desk", [told("knots")]),
      on("shed", [told("knots", { broken: "gone", hashes: [] })]),
      on("barn", null),
    ];

    expect(skillIn({}, others)).toBe("another text on laptop");
    expect(skillIn({ broken: "gone", hashes: [] }, others)).toBe("broken");
    expect(skillIn({ hashes: ["aaaaaaaa", "bbbbbbbb"] }, others)).toBe(
      "2 texts here"
    );
  });

  test("says how it is broken, and that it does not say what it is for", () => {
    expect(wordsFor({ broken: "gone" })).toBe(
      "It is a link to a folder that is gone."
    );
    expect(wordsFor({ broken: "no-file" })).toBe("Its folder has no SKILL.md.");
    expect(wordsFor({ broken: "no-head" })).toBe(
      "Its SKILL.md lacks the head that agents read."
    );
    expect(wordsFor({ broken: "newer" })).toBe("No agent can read it.");
    expect(wordsFor({ description: null })).toBe(
      "It does not say what it is for."
    );
    expect(wordsFor({ description: "Ties", isCut: true })).toBe("Ties…");
  });
});

const factsIn = (skills: Told[], others: SkillsAnswer["others"] = []) =>
  factsOf(look(skills, {}, others)).map(({ filter, words }) => [filter, words]);

describe("the lines over the bar", () => {
  test("say who misses skills, what differs, what has no source and what is broken", () => {
    expect(
      factsIn(
        [
          told("a", { seenBy: [0], source: "a/b" }),
          told("b", { hashes: ["cccccccc", "dddddddd"], source: "a/b" }),
          told("c"),
          told("d", { broken: "gone" }),
          told("e", { source: "a/b" }),
        ],
        [on("laptop", [told("e", { hashes: ["bbbbbbbb"] })])]
      )
    ).toEqual([
      ["unseen", "Work does not see 1 skill."],
      [
        "differs",
        "1 skill has another text on laptop. 1 skill has copies here that are not the same.",
      ],
      [
        "loose",
        "1 skill has no source, so devbox cannot put it on another machine.",
      ],
      ["broken", "1 folder holds no skill that an agent can read."],
    ]);
  });

  test("give each account its own number, or one for all where it is the same", () => {
    expect(
      factsIn([
        told("a", { seenBy: [], source: "a/b" }),
        told("b", { seenBy: [0], source: "a/b" }),
      ])
    ).toEqual([["unseen", "Work does not see 2 skills and Home 1."]]);
    expect(factsIn([told("a", { seenBy: [], source: "a/b" })])).toEqual([
      ["unseen", "Home and Work do not see 1 skill."],
    ]);
  });
});

describe("the search and the filters", () => {
  const shown = look([
    told("knots", { source: "marlowe/kit" }),
    told("plain-thai", { description: "เขียนข้อความให้อ่านง่ายและทำซ้ำได้" }),
    told("sheet", { broken: "gone", description: null }),
  ]);

  const found = (
    query: string,
    filter: Parameters<typeof skillsFound>[1] = "all"
  ) => skillsFound(shown.skills, filter, query).map(({ name }) => name);

  test("look in names, repos and what a skill is for, each word anywhere and in any case", () => {
    expect(found("KNOT")).toEqual(["knots"]);
    expect(found("kit ties")).toEqual([]);
    expect(found("kit helps")).toEqual(["knots"]);
    expect(found("อ่านง่าย")).toEqual(["plain-thai"]);
    expect(found("ทํา")).toEqual(["plain-thai"]);
    expect(found("   ")).toHaveLength(3);
  });

  test("leave out a filter that holds nothing, unless a person stands on it", () => {
    const keys = [
      filtersOf(shown.counts, "all"),
      filtersOf(shown.counts, "differs"),
    ].map((each) => each.map(({ key }) => key));

    expect(keys).toEqual([
      ["all", "loose", "broken"],
      ["all", "loose", "differs", "broken"],
    ]);
    expect(found("", "broken")).toEqual(["sheet"]);
    expect(found("", "loose")).toEqual(["plain-thai"]);
  });
});

describe("text by other people", () => {
  test("is one line with nothing that hides or turns its direction", () => {
    expect(plainLine("a\u0000\u0007\r\n  b\u2028c\td")).toBe("a b c d");
    expect(plainLine("\u202Etxt.exe\u202C \u2066x\u2069\u200B\uFEFF")).toBe(
      "txt.exe x"
    );
    expect(plainLine("👩‍👧 مهارة")).toBe("👩‍👧 مهارة");
  });

  test("has a name to show even where the folder has none", () => {
    expect(look([told("\u200B\u202E")]).skills[0]?.title).toBe(
      "A name that cannot be shown"
    );
  });

  test("keeps the end of a repo apart from its owner", () => {
    expect(partsOf("git.example.com/a/one")).toEqual({
      own: "one",
      owner: "git.example.com/a/",
    });
    expect(
      look([told("a", { source: "https://git.example.com/a/one" })]).skills[0]
        ?.repo
    ).toBe("git.example.com/a/one");
  });
});

describe("what devbox put there", () => {
  const here = [
    told("knots", { source: "marlowe/kit" }),
    told("tides", { source: "marlowe/kit" }),
    told("solo"),
  ];

  const chosen = [
    { ref: refOf("Marlowe/Kit@knots") },
    { ref: refOf("marlowe/kit@charts") },
    { ref: refOf("acme/all@solo") },
  ];

  test("is found by repo and name, and the rest is missing", () => {
    const { missing, rows } = chosenIn(look(here), chosen);

    expect([...rows.keys()]).toEqual(["knots"]);
    expect(missing.map(({ ref }) => ref)).toEqual([
      refOf("marlowe/kit@charts"),
      refOf("acme/all@solo"),
    ]);
  });

  test("is every skill of a repo that was chosen whole", () => {
    const { missing, rows } = chosenIn(look(here), [
      { ref: refOf("marlowe/kit") },
    ]);

    expect([...rows.keys()]).toEqual(["knots", "tides"]);
    expect(missing).toEqual([]);
  });

  test("is found by name alone where no source can be read", () => {
    const blind = look(
      here.map((each) => ({ ...each, source: null })),
      { knowsSources: false }
    );

    expect([...chosenIn(blind, chosen).rows.keys()]).toEqual(["knots", "solo"]);
  });
});

const NOW = Date.parse("2026-12-30T10:00:00.000Z");

const SKILLS = {
  broken: 0,
  count: 1,
  repos: 0,
  rev: "a1b2c3d4e5f6",
  unlisted: 0,
  unread: 0,
  unseen: {},
  unsourced: 1,
};

const online = machine("edge-7", { skills: SKILLS });

const mendOf = (state: SkillsAnswer["state"], at = online) =>
  standingWords({ list: null, state }, at, NOW)?.mend;

describe("why a list is not the one of now", () => {
  const list = listOf([told("a")]);

  const words = (
    state: SkillsAnswer["state"],
    held: SkillsList | null = list,
    at = online
  ) => {
    const said = standingWords({ list: held, state }, at, NOW);

    return said === null ? null : `${said.why} ${said.rest}`;
  };

  test("is nothing for the list of now, or while the next one comes", () => {
    expect(words("current")).toBeNull();
    expect(words("asking")).toBeNull();
    expect(words("changing")).toBeNull();
  });

  test("names the age of the list it shows in its place", () => {
    expect(words("no-answer")).toBe(
      "edge-7 did not answer when the hub asked for its skills. The hub asks again by itself. These are the ones it had 2d ago."
    );
    expect(words("no-answer", { ...list, readAt: "soon" })).toEndWith(
      "These are the ones the hub read last."
    );
    expect(words("untold", list, machine("edge-7", { state: "offline" }))).toBe(
      "edge-7 is off. These are the ones it had 2d ago."
    );
  });

  test("never says that there are none", () => {
    const states = [
      "asking",
      "changing",
      "no-answer",
      "not-allowed",
      "old-devbox",
      "unreadable",
      "untold",
      "untrusted",
    ] as const;

    for (const state of states) {
      for (const at of [online, machine("edge-7")]) {
        expect(words(state, null, at)).toEndWith(
          "Until then the page cannot name them."
        );
      }
    }

    expect(words("untold", null, machine("edge-7", { state: "offline" }))).toBe(
      "edge-7 is off. The hub has not read its skills, so the page cannot name them."
    );
  });

  test("says what to update", () => {
    expect(mendOf("not-allowed")).toBe("update-devboxd");
    expect(mendOf("old-devbox")).toBe("update-devbox");
    expect(mendOf("untold", machine("edge-7"))).toBe("update-devbox");
    expect(mendOf("untold")).toBeNull();
  });

  test("counts the skills that the list leaves out", () => {
    expect(leftWords("edge-7", list)).toBeNull();
    expect(leftWords("edge-7", { ...list, left: 1 })).toBe(
      "edge-7 has 2 skills, and the list holds 1. The last one by name is not here."
    );
  });
});

describe("when an open list asks again", () => {
  const list = listOf([]);
  const why = null;

  test("is not while the list is the one of now, or the machine says nothing", () => {
    expect(
      nextAskMs({ why, rows: { list, state: "current" } }, list.rev)
    ).toBeNull();
    expect(
      nextAskMs({ why, rows: { list, state: "untold" } }, null)
    ).toBeNull();
    expect(nextAskMs({ why, rows: null }, list.rev)).toBeNull();
  });

  test("is soon where a new list is on its way, and later where the hub waits itself", () => {
    const soon = nextAskMs({ why, rows: { list, state: "current" } }, "0f");
    const later = nextAskMs({ why, rows: { list, state: "no-answer" } }, "0f");

    expect(
      nextAskMs({ why, rows: { list: null, state: "asking" } }, "0f")
    ).toBe(soon);
    expect(soon ?? 0).toBeGreaterThan(1000);
    expect(later ?? 0).toBeGreaterThan(soon ?? 0);
    expect(nextAskMs({ rows: null, why: "No." }, null)).toBe(later);
  });
});
