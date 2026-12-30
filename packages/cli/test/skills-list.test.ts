import { describe, expect, test } from "bun:test";
import { rmSync } from "node:fs";
import path from "node:path";

import { inFrame } from "@devbox/daemon/fit.ts";
import {
  MOST_DESCRIPTION_CHARS,
  MOST_SKILLS,
  SKILLS_CHANGED,
  SKILLS_PAGE_BYTES,
  SKILLS_REFUSED,
  SkillsPage,
} from "@devbox/machine/skills-list.ts";
import { Schema } from "effect";

import { newSkillsReader } from "../src/machine/skills-here.ts";
import {
  askedLog,
  makeCleanMachine,
  withCleanAgent,
} from "./support/clean-agent.ts";
import { write } from "./support/files.ts";
import { makeMachine } from "./support/host.ts";
import type { FakeMachine } from "./support/host.ts";
import { storedSize } from "./support/kv.ts";
import { runWith } from "./support/run.ts";
import {
  linkTo,
  sharedSkills,
  withClaudeHomes,
  writeLock,
  writeSkill,
} from "./support/skill-homes.ts";
import { listFrom, skillsFrom } from "./support/skill-lists.ts";
import { ask, running } from "./support/spoke.ts";

const CLOUDFLARE_ROW_BYTES = 2_000_000;

const range = (count: number) => Array.from({ length: count }, (_, i) => i);

const Page = Schema.fromJsonString(SkillsPage);

const pageIn = (body: string) => Schema.decodeUnknownSync(Page)(body);

const longNames = (count: number, says?: string) => {
  const m = makeMachine();

  for (const i of range(count)) {
    writeSkill(sharedSkills(m), `${i}-`.padEnd(64, "n"), says);
  }

  return m;
};

const PRIVATE = "zanzibar-harbour";
const PRIVATE_USE = "Moor the quillon ferry.";

describe("the list of a machine's skills", () => {
  test("says of each its name, its text, its repo, who sees it and what is broken", async () => {
    const m = makeMachine();
    const dir = sharedSkills(m);
    const [one, two] = ["one", "two"].map((name) => path.join(m.home, name));
    withClaudeHomes(m, { claudeAgent: one ?? "", claudeAgent_two: two ?? "" });
    writeSkill(dir, "boil-tea");
    writeSkill(dir, "whistle");
    write(path.join(dir, "no-head", "SKILL.md"), "Boil water.");
    write(path.join(dir, "no-file", "notes.md"), "Boil water.");
    linkTo(path.join(dir, "gone"), path.join(m.base, "nowhere"));
    linkTo(
      path.join(one ?? "", "skills", "whistle"),
      path.join(dir, "whistle")
    );
    writeSkill(path.join(two ?? "", "skills"), "boil-tea", "Boil milk.");
    writeLock(m, { whistle: "Studio-Kit/Skills" });

    const { list } = await listFrom(m);

    expect(list).toMatchObject({
      accounts: ["claudeAgent", "claudeAgent_two"],
      knowsSources: true,
      left: 0,
      skills: [
        { name: "boil-tea", source: null, seenBy: [1], broken: null },
        {
          name: "gone",
          hashes: [],
          seenBy: [],
          broken: "gone",
          description: null,
        },
        { name: "no-file", hashes: [], seenBy: [], broken: "no-file" },
        { name: "no-head", hashes: [], seenBy: [], broken: "no-head" },
        {
          name: "whistle",
          source: "studio-kit/skills",
          seenBy: [0],
          broken: null,
          description: "Boil water.",
          isCut: false,
        },
      ],
    });

    expect(list.skills.map(({ hashes }) => hashes.length)).toEqual([
      2, 0, 0, 0, 1,
    ]);
  });

  test("has the rev the summary has", async () => {
    const m = makeMachine();
    writeSkill(sharedSkills(m), "boil-tea");
    const { value } = await runWith(m, newSkillsReader().now(m.home));

    const { list } = await listFrom(m);

    expect(list.rev).toBe(value.rev);
  });

  test("has 1,000 skills with names of 64 letters, in pages that fit, and says how many are left out", async () => {
    const { asked, list } = await listFrom(longNames(MOST_SKILLS + 3));

    expect(new Set(list.skills.map(({ name }) => name)).size).toBe(MOST_SKILLS);
    expect(list.left).toBe(3);
    expect(asked.length).toBeLessThan(40);

    for (const { body } of asked) {
      expect(inFrame(body)).toBeLessThanOrEqual(SKILLS_PAGE_BYTES);
    }
  });

  test("has another rev when a skill says something else, also past its 1,000th letter", async () => {
    const texts = ["Tea.", "Milk.", "a".repeat(1001), "a".repeat(1002)];

    const revs = await Promise.all(
      texts.map(async (says) => {
        const m = makeMachine();
        writeSkill(sharedSkills(m), "boil-tea", says);
        const { list } = await listFrom(m);

        return list.rev;
      })
    );

    expect(new Set(revs).size).toBe(revs.length);
  });

  test("cuts 1,000 skills that each say 1,000 Thai letters to what 500 KB holds", async () => {
    const m = longNames(MOST_SKILLS, "ก".repeat(1000));
    const { body } = await skillsFrom(m).answer({ from: "0" });
    const { cutAt } = pageIn(body);
    const bytes = Buffer.byteLength("ก".repeat(cutAt)) * MOST_SKILLS;

    expect(cutAt).toBeGreaterThan(50);
    expect(bytes).toBeLessThan(500_000);
  });

  test("holds the longest names and the letters that take most room whole", async () => {
    const m = makeMachine();
    const says = `x${'"'.repeat(999)}`;

    for (const i of range(5)) {
      writeSkill(sharedSkills(m), `${i}`.padEnd(255, '"'), says);
    }

    const { list } = await listFrom(m);

    expect(list.cutAt).toBe(MOST_DESCRIPTION_CHARS);
    expect(list.skills.map(({ description }) => description)).toEqual(
      range(5).map(() => says)
    );
  });

  test("says the same of a skill whose copies differ, whichever came first", async () => {
    const both = ["Boil water.", "Boil milk."];

    const lists = await Promise.all(
      [both, both.toReversed()].map(async ([here = "", there = ""]) => {
        const m = makeMachine();
        writeSkill(sharedSkills(m), "boil-tea", here);
        writeSkill(path.join(m.home, ".claude", "skills"), "boil-tea", there);
        const { list } = await listFrom(m);

        return list.skills;
      })
    );

    expect(lists[0]?.[0]?.hashes).toHaveLength(2);
    expect(lists[0]?.[0]?.description).toBe(lists[1]?.[0]?.description);
  });

  const letters = { Thai: ["ก", 200], quotes: ['"', 200] } as const;

  for (const [what, [letter, count]] of Object.entries(letters)) {
    test(`has ${count} skills that each say 1,000 letters of ${what}: all alike are cut, and it says at how many`, async () => {
      const m = longNames(count, `x${letter.repeat(999)}`);
      const { asked, list } = await listFrom(m);
      const lengths = list.skills.map((skill) => skill.description?.length);

      expect(list.skills).toHaveLength(count);
      expect(list.cutAt).toBeGreaterThan(50);
      expect(list.cutAt).toBeLessThan(MOST_DESCRIPTION_CHARS);
      expect(Math.max(...lengths.map(Number))).toBeLessThanOrEqual(list.cutAt);
      expect(new Set(lengths).size).toBe(1);
      expect(list.skills.every(({ isCut }) => isCut)).toBe(true);
      expect(asked.length).toBeLessThanOrEqual(60);
      expect(storedSize("skills:edge-7", JSON.stringify(list))).toBeLessThan(
        CLOUDFLARE_ROW_BYTES
      );
    });
  }

  test("holds names in any script, in an order the hub takes", async () => {
    const m = makeMachine();
    const names = ["ชงชา", "Milk", "tea", "émile", "🫖", "ﬁne", "a b", "a-b"];

    for (const name of names) {
      writeSkill(sharedSkills(m), name);
    }

    const { list } = await listFrom(m);

    expect(new Set(list.skills.map(({ name }) => name))).toEqual(
      new Set(names)
    );
  });

  test("holds names with what a terminal obeys as they are, each once", async () => {
    const m = makeMachine();
    const names = ["a\u001B[31m", "a[31m", "a\n", "a", "\u202Ea"];

    for (const name of names) {
      writeSkill(sharedSkills(m), name);
    }

    const { list } = await listFrom(m);

    expect(list.skills.map(({ name }) => name)).toEqual(names.toSorted());
  });

  test("names no login that a source holds", async () => {
    const m = makeMachine();
    writeSkill(sharedSkills(m), "boil-tea");
    write(
      path.join(m.home, ".agents", ".skill-lock.json"),
      JSON.stringify({
        version: 3,
        skills: {
          "boil-tea": {
            source: `https://user:${PRIVATE}@git.example.com/a/b.git`,
            sourceType: "git",
          },
        },
      })
    );

    const { list } = await listFrom(m);

    expect(JSON.stringify(list)).not.toContain(PRIVATE);
    expect(list.skills[0]?.source).toContain("git.example.com/a/b");
  });
});

describe("a request for a page", () => {
  test("is told when the skills changed since the page before", async () => {
    const m = longNames(200);
    const { answer } = skillsFrom(m);
    const first = await answer({ from: "0" });
    const { next, rev } = pageIn(first.body);
    const more = { from: String(next), list: rev };

    const second = await answer(more);
    expect(second.status).toBe(200);
    rmSync(path.join(sharedSkills(m), "7-".padEnd(64, "n")), {
      recursive: true,
    });

    expect(await answer(more)).toEqual({
      status: 409,
      body: JSON.stringify({ error: SKILLS_CHANGED }),
    });
  });

  const refused = {
    "no place": {},
    "a place that is no number": { from: "a" },
    "a place below the first": { from: "-1" },
    "a place past the last": { from: "1000", list: "0123456789ab" },
    "a place that goes on with no list": { from: "3" },
    "a list for the first page": { from: "0", list: "0123456789ab" },
    "a list that is no hash": { from: "3", list: "../../etc" },
    "a field it does not know": { from: "0", name: PRIVATE },
  };

  for (const [what, fields] of Object.entries(refused)) {
    test(`is refused with ${what}`, async () => {
      const { answer } = skillsFrom(longNames(2));

      expect(await answer(fields)).toEqual({
        status: 400,
        body: JSON.stringify({ error: SKILLS_REFUSED }),
      });
    });
  }
});

const withPrivate = (m: FakeMachine) => {
  writeSkill(sharedSkills(m), PRIVATE, PRIVATE_USE);
  writeLock(m, { [PRIVATE]: `${PRIVATE}/skills` });
  linkTo(path.join(sharedSkills(m), `${PRIVATE}-gone`), m.base);
};

describe("a machine that is asked for its skills", () => {
  test("without devboxd answers, and logs no name and no description", async () => {
    const m = makeMachine();
    withPrivate(m);
    const { base, spoke } = await running(m);

    try {
      const first = await ask(base, "skills", { from: "0" });
      const later = { from: "1", list: "0123456789ab" };

      expect(first.status).toBe(200);
      expect(pageIn(await first.text()).skills[0]).toMatchObject({
        name: PRIVATE,
        description: PRIVATE_USE,
      });
      const changed = await ask(base, "skills", later);
      expect(changed.status).toBe(409);
      expect(spoke.err()).not.toContain(PRIVATE);
      expect(spoke.err()).not.toContain(PRIVATE_USE);
    } finally {
      await spoke.stop();
    }
  });

  for (const allowed of [true, false]) {
    test(`answers through a devboxd that lets the hub ${allowed ? "ask for anything" : "only read"}, and neither logs a name or a description`, async () => {
      const machine = makeCleanMachine();
      withPrivate(machine.m);

      const page = await withCleanAgent(
        machine,
        async ({ ask: hub }) => await hub({ from: "0" }, "skills"),
        { allowed }
      );

      expect(page.status).toBe(200);
      expect(pageIn(page.body).skills[0]).toMatchObject({
        name: PRIVATE,
        description: PRIVATE_USE,
      });
      expect(askedLog(machine)).not.toContain(PRIVATE);
      expect(askedLog(machine)).not.toContain(PRIVATE_USE);
    });
  }
});
