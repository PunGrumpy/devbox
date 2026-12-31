import { describe, expect, test } from "bun:test";

import { notesOf, stayWords, unheardWords } from "@/lib/setups-folder";
import type { Note } from "@/lib/setups-folder";
import type { SetupMachine } from "@/lib/setups-lists";

import { folderOf, thing } from "../../../packages/cli/test/support/setups";
import { setUp } from "./support/copying";

const REVIEW = "acme-tools/agent-skills@review";
const KIT = "studio-kit/skills";

const HAS = { answer: "has", as: null, isOff: false } as const;

const told = (name: string, texts: Readonly<Record<string, string>>) =>
  setUp(
    name,
    {},
    {
      folder: folderOf([], {
        skills: Object.entries(texts).map(([ref, text]) => {
          const [source = "", skill = ""] = ref.split("@");

          return { broken: null, hashes: [text], name: skill, source };
        }),
      }),
    }
  );

const notes = (ref: string, machines: readonly SetupMachine[]) =>
  notesOf(
    thing("skill", ref),
    machines.map(({ folder, name }) => ({
      machine: name,
      stand: folder === null ? null : HAS,
    })),
    new Map(machines.map((each) => [each.name, each]))
  );

describe("what a machine has of a skill that the others have not", () => {
  test.each([
    ["nothing where the text is one", ["a", "a"], []],
    ["another text than most have", ["a", "a", "b"], ["m2"]],
    ["another text, on each of two", ["a", "b"], ["m0", "m1"]],
    [
      "another text, on all where it is a tie",
      ["a", "a", "b", "b"],
      ["m0", "m1", "m2", "m3"],
    ],
  ])("is %s", (_, texts, differ) => {
    const machines = texts.map((text, at) =>
      told(`m${at}`, { [REVIEW]: text })
    );

    expect([...notes(REVIEW, machines)]).toEqual(
      differ.map((name) => [name, { kind: "text" } satisfies Note])
    );
  });

  test("is fewer skills of a whole repo, which goes before a text", () => {
    expect([
      ...notes(KIT, [
        told("desk-1", { [`${KIT}@motion`]: "a", [`${KIT}@tidy`]: "a" }),
        told("laptop", { [`${KIT}@tidy`]: "b" }),
      ]),
    ]).toEqual([
      ["desk-1", { kind: "text" }],
      ["laptop", { has: 1, kind: "fewer", of: 2 }],
    ]);
  });

  test("is nothing where nobody can tell what a machine has", () => {
    const unheard = setUp("laptop", {}, { folder: null, notTold: "reading" });

    expect(
      notes(REVIEW, [told("desk-1", { [REVIEW]: "a" }), unheard]).size
    ).toBe(0);
  });
});

const withOwn = (
  name: string,
  count: number,
  over: Partial<SetupMachine> = {}
) =>
  setUp(
    name,
    {},
    {
      folder: folderOf([REVIEW], {
        skills: [
          ...folderOf([REVIEW]).skills,
          ...Array.from({ length: count }, (_, at) => ({
            broken: null,
            name: `own-${at}`,
            source: null,
          })),
          { broken: "no-file", name: "old-notes", source: null },
        ],
      }),
      ...over,
    }
  );

const mute = (name: string) =>
  setUp(name, {}, { folder: folderOf([], { knowsSources: false }) });

describe("the line about the skills that stay behind", () => {
  test.each([
    [[withOwn("desk-1", 0)], null],
    [
      [withOwn("desk-1", 63)],
      "63 skills on desk-1 have no source, so they stay there. No machine knows where to fetch them from.",
    ],
    [
      [withOwn("desk-1", 1), withOwn("laptop", 0)],
      "1 skill on desk-1 has no source, so it stays there. No machine knows where to fetch it from.",
    ],
    [
      [withOwn("desk-1", 8), withOwn("laptop", 2)],
      "8 skills on desk-1 and 2 on laptop have no source, so they stay where they are. No machine knows where to fetch them from.",
    ],
    [
      [withOwn("a", 1000), withOwn("b", 200), withOwn("c", 34)],
      "1,234 skills on 3 machines have no source, so they stay where they are. No machine knows where to fetch them from.",
    ],
    [
      [mute("mini")],
      "mini cannot say where any skill is from, so all of them stay there.",
    ],
  ] satisfies readonly (readonly [readonly SetupMachine[], string | null])[])(
    "of %#",
    (machines, words) => {
      expect(stayWords(machines)).toBe(words);
    }
  );

  test("counts by the summary while the hub holds no list", () => {
    const unheard = {
      ...withOwn("desk-1", 0),
      folder: null,
      notTold: "reading",
      skills: {
        broken: 0,
        count: 90,
        repos: 3,
        rev: "0a1b2c3d4e5f",
        unlisted: 0,
        unread: 0,
        unseen: {},
        unsourced: 63,
      },
    } satisfies SetupMachine;

    expect(stayWords([unheard])).toStartWith("63 skills on desk-1");
    expect(unheardWords([unheard])).toBe(
      "Nobody can tell now which skills desk-1 has, so none of them come from there."
    );
  });

  test("names no machine that said its skills", () => {
    expect(unheardWords([withOwn("desk-1", 2)])).toBeNull();
  });
});
