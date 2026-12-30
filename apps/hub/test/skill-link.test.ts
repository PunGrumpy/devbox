import { describe, expect, test } from "bun:test";

import { toldWords } from "@/lib/link-words";
import { linkable, linkWayOf, skillLinkable } from "@/lib/skill-link";
import { nextAskMs } from "@/lib/skills-list";
import type { SkillsAnswer, SkillsList } from "@/lib/skills-list";

import { allowing, machine } from "./support/machine";
import { listOf, told } from "./support/skills";

const ACCOUNTS = ["claudeAgent", "claudeAgent_2", "claudeAgent_3"];
const NAMES = ["Personal", "Work", "Client"];

const listed = (skills: SkillsList["skills"]) =>
  listOf(skills, { accounts: ACCOUNTS });

const missed = (name: string, seenBy: number[]) =>
  told(name, { canLink: true, seenBy });

describe("what a press can link", () => {
  const list = listed([
    missed("knots", [0]),
    missed("tides", [0, 1]),
    missed("sheets", [0, 1, 2]),
    told("notes", { canLink: false, seenBy: [2] }),
    told("old", { broken: "gone", canLink: false, seenBy: [] }),
  ]);

  test("is a line for each account that misses some, the most first", () => {
    const { count, lines } = linkable(list, NAMES);

    expect(count).toBe(2);
    expect(lines.map((line) => [line.name, line.count])).toEqual([
      ["Client", 2],
      ["Work", 1],
    ]);
  });

  test("says why the ones in an account's own folder are not among them", () => {
    expect(linkable(list, NAMES).why).toBe("1 is only in Client’s own folder.");
    expect(
      linkable(listed([told("notes", { canLink: false, seenBy: [2] })]), NAMES)
        .why
    ).toBe("It is only in Client’s own folder.");
    expect(linkable(listed([missed("knots", [0])]), NAMES).why).toBeNull();
  });

  test("keeps an account in its place once its skills are linked", () => {
    const linked = listed([
      told("knots", { canLink: true, linkedFor: [2], seenBy: [0, 2] }),
      told("tides", { canLink: true, linkedFor: [2], seenBy: [0, 1, 2] }),
    ]);

    const { count, lines, linked: many } = linkable(linked, NAMES);

    expect([count, many]).toEqual([1, 2]);
    expect(lines.map((line) => [line.name, line.count, line.linked])).toEqual([
      ["Client", 0, 2],
      ["Work", 1, 0],
    ]);
  });

  test("goes by account and not by name, since two can have one name", () => {
    const { lines } = linkable(list, ["Work", "Work", "Work"]);

    expect(lines.map(({ id }) => id)).toEqual([
      "claudeAgent_3",
      "claudeAgent_2",
    ]);
  });

  test("is nothing for a skill of a devbox that does not say", () => {
    expect(
      linkable(listed([told("knots", { seenBy: [0] })]), NAMES)
    ).toMatchObject({ count: 0, lines: [], why: null });
  });

  test("has the accounts of one skill in the order of the list", () => {
    const [skill = missed("", [])] = list.skills;

    expect(skillLinkable(skill, list, NAMES).map(({ name }) => name)).toEqual([
      "Work",
      "Client",
    ]);
  });
});

const old = (seenBy: number[]) =>
  linkWayOf(
    { list: listed([told("knots", { seenBy })]), state: "current" },
    machine("edge-7")
  );

describe("whether a person can link", () => {
  const list = listed([missed("knots", [0])]);

  const way = (
    over: Parameters<typeof machine>[1] = {},
    state: SkillsAnswer["state"] = "current"
  ) => linkWayOf({ list, state }, machine("edge-7", over));

  test("is now where the machine takes it and the list is the one it has", () => {
    expect(way()).toEqual({ can: "now", said: null });
    expect(way({ role: "owner" }).can).toBe("now");
    expect(
      linkWayOf({ list, state: "current" }, allowing("edge-7", "workspace")).can
    ).toBe("now");
  });

  test("is soon while the hub reads the list again", () => {
    const skills = {
      broken: 0,
      count: 1,
      repos: 0,
      rev: "0f",
      unlisted: 0,
      unread: 0,
      unseen: {},
      unsourced: 1,
    };

    expect(way({ skills }, "asking").can).toBe("soon");
    expect(way({ skills }, "changing").can).toBe("soon");
  });

  test("is never for a member, a machine that is off or one that does not trust the hub", () => {
    for (const over of [
      { role: "member" },
      { role: "viewer" },
      { state: "offline" },
      { spoke: "untrusted" },
      { spoke: null },
    ] as const) {
      expect(way(over)).toEqual({ can: "no", said: null });
    }
  });

  test("is never by a list that may not be the one it has", () => {
    for (const state of [
      "no-answer",
      "not-allowed",
      "old-devbox",
      "unreadable",
      "untold",
      "untrusted",
    ] as const) {
      expect(way({}, state)).toEqual({ can: "no", said: null });
    }
  });

  test("says what to do where a hub may only read", () => {
    expect(
      linkWayOf({ list, state: "current" }, allowing("edge-7", "journal"))
    ).toEqual({
      can: "no",
      said: {
        mend: "let-hub-act",
        why: "edge-7 does not let the hub link skills.",
      },
    });
  });

  test("says to update an older devbox, where somebody misses a skill", () => {
    expect(old([0]).said?.mend).toBe("update-devbox");
    expect(old([0, 1, 2])).toEqual({ can: "no", said: null });
  });
});

const said = (
  pressed: Parameters<typeof toldWords>[0],
  over: Partial<Parameters<typeof toldWords>[1]> = {}
) =>
  toldWords(
    pressed,
    {
      accounts: [{ at: 1, count: 61 }],
      act: "link",
      left: { own: 2, seen: 102 },
      skills: 61,
      ...over,
    },
    NAMES
  );

describe("what came of a press", () => {
  const every = { account: null, skill: null };

  const two = [
    { at: 1, count: 61 },
    { at: 2, count: 8 },
  ];

  test("says who sees how many more, and that open sessions do", () => {
    expect(said(every)).toBe(
      "Work sees 61 more skills. Open sessions pick them up too."
    );
    expect(said(every, { accounts: two })).toBe(
      "Linked 61 skills for 2 accounts. Open sessions pick them up too."
    );
    expect(said({ account: "claudeAgent_2", skill: null }, { skills: 1 })).toBe(
      "Sees 1 more skill. Open sessions pick it up too."
    );
    expect(
      said({ account: "claudeAgent_2", skill: "knots" }, { skills: 1 })
    ).toBe("Sees it now. Open sessions pick it up too.");
    expect(
      said({ account: null, skill: "knots" }, { accounts: two, skills: 1 })
    ).toBe("Linked it for 2 accounts. Open sessions pick it up too.");
  });

  test("says what was taken back", () => {
    expect(said(every, { accounts: two, act: "unlink" })).toBe(
      "Took 61 skills back from 2 accounts."
    );
    expect(
      said({ account: "claudeAgent_2", skill: "knots" }, { act: "unlink" })
    ).toBe("Took it back.");
  });

  test("says what was left as it is, and why, also for a reason it does not know", () => {
    expect(said(every, { left: { there: 1 } })).toEndWith(
      "1 link was not made: something else has the name there."
    );
    expect(
      said(every, { accounts: [], left: { "from-later": 3 }, skills: 0 })
    ).toBe("Nothing changed. 3 links were not made: a newer devbox knows why.");
  });
});

test("a list that is newer than what the machine last said is not asked for each few seconds", () => {
  const list = listOf([], { rev: "0123456789ab" });
  const rows = { list, state: "current" } as const;
  const had = "a1b2c3d4e5f6";
  const soon = nextAskMs({ rows, past: [], why: null }, had) ?? 0;

  expect(nextAskMs({ rows, past: [had], why: null }, had)).toBeGreaterThan(
    soon
  );
  expect(nextAskMs({ rows, past: [had], why: null }, "0f")).toBe(soon);
});
