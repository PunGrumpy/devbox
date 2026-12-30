import { describe, expect, test } from "bun:test";

import type { Machine, SkillsHere } from "@/lib/machines";
import { skillsHereWords } from "@/lib/skills-here";

import { machine } from "./support/machine";

const NONE: SkillsHere = {
  broken: 0,
  count: 0,
  repos: 0,
  unlisted: 0,
  unread: 0,
  unseen: {},
  unsourced: 0,
};

const said = (some: Partial<SkillsHere>, over: Partial<Machine> = {}) =>
  skillsHereWords(machine("edge-7", { ...over, skills: { ...NONE, ...some } }));

const account = (id: string, name: string) => ({
  checkedAt: null,
  color: undefined,
  driver: "claudeAgent",
  id,
  limits: [],
  name,
  plan: null,
  signedIn: true,
});

describe("what the page says of the skills a machine has", () => {
  test("is nothing where devbox is too old to say", () => {
    expect(skillsHereWords(machine("edge-7"))).toBeNull();
  });

  test.each([
    [{}, "No skills here."],
    [{ broken: 1 }, "No skills here but 1 broken one."],
    [{ broken: 2 }, "No skills here but 2 broken ones."],
    [{ unread: 1 }, "No skills here. 1 folder cannot be read."],
    [{ count: 1, repos: 1 }, "1 skill from 1 repo."],
    [{ count: 32, repos: 13 }, "32 skills from 13 repos."],
    [{ count: 1, unsourced: 1 }, "1 skill without a source."],
    [{ count: 1284, unsourced: 1284 }, "1,284 skills without a source."],
    [
      { count: 124, repos: 9, unsourced: 78 },
      "124 skills, 46 from 9 repos and 78 without a source.",
    ],
    [
      { broken: 1, count: 2, repos: 1, unread: 2, unsourced: 1 },
      "2 skills, 1 from 1 repo and 1 without a source. 1 more is broken. 2 folders cannot be read.",
    ],
    [
      { broken: 3, count: 2, repos: 1 },
      "2 skills from 1 repo. 3 more are broken.",
    ],
  ])("reads right for %j", (some, words) => {
    expect(said(some)).toBe(words);
  });

  test.each([
    [1, "1 skill. Where it came from cannot be read."],
    [124, "124 skills. Where they came from cannot be read."],
  ])(
    "never says that %i without a list of sources have none",
    (count, words) => {
      expect(said({ count, repos: null, unsourced: null })).toBe(words);
    }
  );
});

describe("the accounts that do not see every skill", () => {
  const some = { count: 9, repos: 2 };

  test("go by the names T3 Code has for them, the one that misses most first", () => {
    const over = {
      accounts: [account("claudeAgent_team", "Team A")],
      copying: {
        off: [],
        rest: [
          {
            driver: "claudeAgent",
            id: "claudeAgent_new",
            name: "New one",
            signedIn: true,
          },
        ],
        signsIn: true,
        unlisted: 0,
      },
    };

    const unseen = { claudeAgent_new: 2, claudeAgent_team: 7 };

    expect(said({ ...some, unseen }, over)).toBe(
      "9 skills from 2 repos. Team A does not see 7 and New one does not see 2."
    );
  });

  test("go by their home where T3 Code does not have them", () => {
    expect(said({ ...some, unseen: { claudeAgent: 3, side: 1 } })).toBe(
      "9 skills from 2 repos. Claude Code does not see 3 and side does not see 1."
    );
  });

  test("past the third are counted, with the ones the machine did not name", () => {
    const unseen = { a: 4, b: 3, c: 2, d: 1 };
    const three = "a does not see 4, b does not see 3, c does not see 2";

    expect(said({ ...some, unseen })).toBe(
      `9 skills from 2 repos. ${three} and 1 more account does not see all.`
    );

    expect(said({ ...some, unlisted: 5, unseen })).toBe(
      `9 skills from 2 repos. ${three} and 6 more accounts do not see all.`
    );
  });
});
