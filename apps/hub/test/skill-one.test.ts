import { describe, expect, test } from "bun:test";

import type { Machine } from "@/lib/machines";
import {
  goneWords,
  heldWords,
  placesOf,
  seenWords,
  seersOf,
} from "@/lib/skill-one";
import type { SkillsAnswer } from "@/lib/skills-list";

import { machine } from "./support/machine";
import { listOf, told } from "./support/skills";

type Other = SkillsAnswer["others"][number];

const NOW = Date.parse("2026-12-30T10:00:00Z");
const TWO_DAYS_AGO = "2026-12-28T10:00:00Z";

const HERE = told("knots");

const other = (
  name: string,
  over: Parameters<typeof told>[1] | null,
  state: Other["state"] = "current"
) =>
  ({
    list: listOf(over === null ? [told("tides")] : [told("knots", over)], {
      readAt: TWO_DAYS_AGO,
    }),
    machine: name,
    state,
  }) satisfies Other;

const none = (name: string, state: Other["state"]) =>
  ({ list: null, machine: name, state }) satisfies Other;

const on = (
  others: SkillsAnswer["others"],
  machines: readonly Machine[] = others.map(({ machine: name }) =>
    machine(name)
  ),
  here = HERE
) => placesOf(here, others, [machine("edge-7"), ...machines], "edge-7", NOW);

const wordsOn = (...args: Parameters<typeof on>) => {
  const { has, unsure, without } = on(...args);

  return [...has, ...unsure, ...without].map(({ words }) => words);
};

const short = (name: string) =>
  ({
    list: listOf([told(name)], { left: 4 }),
    machine: "desk",
    state: "current",
  }) satisfies Other;

describe("where else a skill is", () => {
  test("leaves out the machine it is asked of, and has another text first", () => {
    const { has, unsure, without } = on([
      other("desk", {}),
      other("shed", null),
      none("barn", "old-devbox"),
      other("laptop", { hashes: ["bbbbbbbb"] }),
    ]);

    expect(has).toMatchObject([
      { name: "laptop", words: "Has another text." },
      { name: "desk", words: "Has the same text." },
    ]);
    expect(unsure.map(({ name }) => name)).toEqual(["barn"]);
    expect(without).toMatchObject([
      { name: "shed", words: "Does not have it." },
    ]);
  });

  test("counts texts where one of the two has more", () => {
    const two = told("knots", { hashes: ["aaaaaaaa", "bbbbbbbb"] });
    const both = ["aaaaaaaa", "bbbbbbbb"];

    expect(wordsOn([other("a", {})], undefined, two)).toEqual([
      "Has 1 of the 2 texts here.",
    ]);
    expect(wordsOn([other("a", { hashes: both })], undefined, two)).toEqual([
      "Has the same 2 texts.",
    ]);
    expect(wordsOn([other("a", { hashes: both })])).toEqual([
      "Has 2 texts, 1 of them not here.",
    ]);
    expect(wordsOn([other("a", { hashes: ["cccccccc", "dddddddd"] })])).toEqual(
      ["Has 2 other texts."]
    );
  });

  test("says when one of them is broken, and compares no text of it", () => {
    const broken = { broken: "gone", hashes: [] };

    expect(wordsOn([other("a", broken)])).toEqual([
      "Has one that no agent can read.",
    ]);
    expect(wordsOn([other("a", {})], undefined, told("knots", broken))).toEqual(
      ["Has one that agents can read."]
    );
  });

  test("says of a machine that is off what it had, and when", () => {
    const off = machine("desk", {
      lastHeard: "2026-12-30T07:00:00Z",
      state: "offline",
    });

    expect(wordsOn([other("desk", {}, "untold")], [off])).toEqual([
      "Had the same text, 2d ago. It went off 3h ago.",
    ]);
    expect(wordsOn([other("desk", null, "untold")], [off])).toEqual([
      "Did not have it, 2d ago. It went off 3h ago.",
    ]);
    expect(wordsOn([none("desk", "untold")], [off])).toEqual([
      "The hub has not read its skills. It went off 3h ago.",
    ]);
  });

  test("does not take what a machine had before for what it has", () => {
    expect(wordsOn([other("desk", {}, "no-answer")])).toEqual([
      "Had the same text, 2d ago. It did not answer when the hub asked.",
    ]);
  });

  test("says why a machine cannot say", () => {
    expect(
      wordsOn(
        [
          none("a", "untold"),
          none("b", "untold"),
          none("c", "untold"),
          none("d", "not-allowed"),
        ],
        [
          machine("a"),
          machine("b", { spoke: null }),
          machine("c", { spoke: "untrusted" }),
          machine("d"),
          machine("e"),
        ]
      )
    ).toEqual([
      "Its devbox is too old to say.",
      "No devboxd there answers the hub.",
      "It does not trust this hub yet.",
      "Its devboxd does not let the hub ask.",
      "The hub is asking it for its skills.",
    ]);
  });

  test("does not say that a skill is missing where the list ended before its name", () => {
    expect(wordsOn([short("anchor")])).toEqual([
      "It has more skills than its list holds.",
    ]);
    expect(wordsOn([short("tides")])).toEqual(["Does not have it."]);
  });
});

describe("which accounts see a skill", () => {
  const names = ["Home", "Work", "Work"];

  const seen = (...seenBy: number[]) =>
    seersOf(
      told("knots", { seenBy }),
      listOf([], { accounts: ["a", "b", "c"] }),
      names
    );

  test("has those that do not first, and tells two of one name apart", () => {
    expect(seen(0, 2)).toEqual([
      { id: "b", name: "Work", sees: false },
      { id: "a", name: "Home", sees: true },
      { id: "c", name: "Work", sees: true },
    ]);
  });

  test("is said in words", () => {
    expect(seenWords(seen(0, 1, 2))).toBe("All 3 accounts see it.");
    expect(seenWords(seen(0, 1))).toBe("1 of 3 accounts does not see it.");
    expect(seenWords(seen(0))).toBe("2 of 3 accounts do not see it.");
    expect(seenWords(seen())).toBe("None of its 3 accounts sees it.");
    expect(seenWords(seen().slice(0, 1))).toBe(
      "Its one account does not see it."
    );
    expect(seenWords([])).toBe("It has no Claude account.");
  });
});

test("what is gone or old says so, and only of what the list can tell", () => {
  expect(goneWords("knots", "edge-7", { left: 0 })).toBe(
    "knots is not on edge-7 any more."
  );
  expect(goneWords("knots", "edge-7", { left: 9 })).toBe(
    "knots is not in the list of edge-7 any more."
  );
  expect(heldWords({ readAt: TWO_DAYS_AGO }, NOW)).toBe(
    "This is what it had 2d ago."
  );
  expect(heldWords({ readAt: "soon" }, NOW)).toBe(
    "This is what it had earlier."
  );
});
