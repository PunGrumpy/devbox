import { describe, expect, test } from "bun:test";
import { rmSync } from "node:fs";
import path from "node:path";

import { inFrame } from "@devbox/daemon/fit.ts";
import {
  MOST_SKILLS,
  SKILLS_CHANGED,
  SKILLS_PAGE_BYTES,
  SKILLS_REFUSED,
  SkillsPage,
} from "@devbox/machine/skills-list.ts";
import { Effect, Option, Result, Schema } from "effect";

import { readSkills } from "../src/hub/skill-lists.ts";
import { newSkillsReader } from "../src/machine/skills-here.ts";
import {
  askedLog,
  makeCleanMachine,
  withCleanAgent,
} from "./support/clean-agent.ts";
import { write } from "./support/files.ts";
import { makeMachine } from "./support/host.ts";
import type { FakeMachine } from "./support/host.ts";
import { runWith } from "./support/run.ts";
import {
  linkTo,
  sharedSkills,
  withClaudeHomes,
  writeLock,
  writeSkill,
} from "./support/skill-homes.ts";
import { skillsFrom } from "./support/skill-lists.ts";
import { ask, running } from "./support/spoke.ts";

const range = (count: number) => Array.from({ length: count }, (_, i) => i);

const Page = Schema.fromJsonString(SkillsPage);

const pageIn = (body: string) => Schema.decodeUnknownSync(Page)(body);

const listOf = async (m: FakeMachine) => {
  const { answer, asked } = skillsFrom(m);

  const read = await Effect.runPromise(
    readSkills((fields) =>
      Effect.promise(async () => Option.some(await answer(fields)))
    )
  );

  return { asked, list: Result.getOrThrow(read) };
};

const longNames = (count: number) => {
  const m = makeMachine();

  for (const i of range(count)) {
    writeSkill(sharedSkills(m), `${i}-`.padEnd(64, "n"));
  }

  return m;
};

const PRIVATE = "zanzibar-harbour";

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

    const { list } = await listOf(m);

    expect(list).toMatchObject({
      accounts: ["claudeAgent", "claudeAgent_two"],
      knowsSources: true,
      left: 0,
      skills: [
        { name: "boil-tea", source: null, seenBy: [1], broken: null },
        { name: "gone", hashes: [], seenBy: [], broken: "gone" },
        { name: "no-file", hashes: [], seenBy: [], broken: "no-file" },
        { name: "no-head", hashes: [], seenBy: [], broken: "no-head" },
        {
          name: "whistle",
          source: "studio-kit/skills",
          seenBy: [0],
          broken: null,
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

    const { list } = await listOf(m);

    expect(list.rev).toBe(value.rev);
  });

  test("has 1,000 skills with names of 64 letters, in pages that fit", async () => {
    const m = longNames(MOST_SKILLS);
    const { asked, list } = await listOf(m);

    expect(new Set(list.skills.map(({ name }) => name)).size).toBe(MOST_SKILLS);
    expect(list.left).toBe(0);
    expect(asked.length).toBeLessThan(40);

    for (const { body } of asked) {
      expect(inFrame(body)).toBeLessThanOrEqual(SKILLS_PAGE_BYTES);
    }
  });

  test("leaves out the ones past 1,000 and says how many", async () => {
    const { list } = await listOf(longNames(MOST_SKILLS + 3));

    expect(list.skills).toHaveLength(MOST_SKILLS);
    expect(list.left).toBe(3);
  });

  test("holds names in any script, in an order the hub takes", async () => {
    const m = makeMachine();
    const names = ["ชงชา", "Tea", "tea", "émile", "🫖", "ﬁne", "a b", "a-b"];

    for (const name of names) {
      writeSkill(sharedSkills(m), name);
    }

    const { list } = await listOf(m);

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

    const { list } = await listOf(m);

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

    const { list } = await listOf(m);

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
  writeSkill(sharedSkills(m), PRIVATE);
  writeLock(m, { [PRIVATE]: `${PRIVATE}/skills` });
  linkTo(path.join(sharedSkills(m), `${PRIVATE}-gone`), m.base);
};

describe("a machine that is asked for its skills", () => {
  test("without devboxd answers, and logs no name", async () => {
    const m = makeMachine();
    withPrivate(m);
    const { base, spoke } = await running(m);

    try {
      const first = await ask(base, "skills", { from: "0" });
      const later = { from: "1", list: "0123456789ab" };

      expect(first.status).toBe(200);
      expect(pageIn(await first.text()).skills[0]?.name).toBe(PRIVATE);
      const changed = await ask(base, "skills", later);
      expect(changed.status).toBe(409);
      expect(spoke.err()).not.toContain(PRIVATE);
    } finally {
      await spoke.stop();
    }
  });

  for (const allowed of [true, false]) {
    test(`answers through a devboxd that lets the hub ${allowed ? "ask for anything" : "only read"}, and neither logs a name`, async () => {
      const machine = makeCleanMachine();
      withPrivate(machine.m);

      const page = await withCleanAgent(
        machine,
        async ({ ask: hub }) => await hub({ from: "0" }, "skills"),
        { allowed }
      );

      expect(page.status).toBe(200);
      expect(pageIn(page.body).skills[0]?.name).toBe(PRIVATE);
      expect(askedLog(machine)).not.toContain(PRIVATE);
    });
  }
});
