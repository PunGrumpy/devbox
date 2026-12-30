import { describe, expect, test } from "bun:test";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  readlinkSync,
  rmSync,
  symlinkSync,
} from "node:fs";
import path from "node:path";

import { beginRun } from "@devbox/daemon/runs.ts";
import { lockFile } from "@devbox/machine/lock.ts";
import { setupMarker } from "@devbox/machine/setting-up.ts";
import { ALREADY_RUNNING, WORKSPACE_READS } from "@devbox/machine/signed.ts";
import type { Fields } from "@devbox/machine/signed.ts";
import {
  LINK_REFUSED,
  linkAskOf,
  linkFields,
  LINKS_UNREADABLE,
  LINKS_UNWRITTEN,
} from "@devbox/machine/skill-link.ts";
import { MOST_SKILLS, SKILLS_CHANGED } from "@devbox/machine/skills-list.ts";
import { skillLinksFile } from "@devbox/machine/skills.ts";
import { Effect, Result } from "effect";

import { foundBy, seedsFrom } from "./search/search.ts";
import { skillPresses } from "./search/skill-presses.ts";
import { write } from "./support/files.ts";
import { makeMachine } from "./support/host.ts";
import type { FakeMachine } from "./support/host.ts";
import { linkedByOldDevbox } from "./support/old-skill-links.ts";
import { runWith } from "./support/run.ts";
import {
  linkTo,
  sharedSkills,
  withClaudeHomes,
  writeSkill,
} from "./support/skill-homes.ts";
import { listFrom } from "./support/skill-lists.ts";
import { askedToLink, press, pressAsk } from "./support/skill-presses.ts";

const isRoot = process.getuid?.() === 0;

const REV = "0123456789ab";

const inHome = (m: FakeMachine, home: string, name = "") =>
  path.join(m.home, home, "skills", name);

const machine = () => {
  const m = makeMachine();

  withClaudeHomes(m, {
    claudeAgent: path.join(m.home, ".claude"),
    claudeAgent_client: path.join(m.home, ".claude-client"),
    claudeAgent_work: path.join(m.home, ".claude-work"),
  });

  writeSkill(sharedSkills(m), "boil-tea");
  writeSkill(sharedSkills(m), "whistle");
  writeSkill(inHome(m, ".claude"), "pour");
  writeSkill(inHome(m, ".claude-client"), "harbour");

  return m;
};

const linksIn = (m: FakeMachine) =>
  [".claude", ".claude-client", ".claude-work"].flatMap((home) =>
    readdirSync(inHome(m, home), { withFileTypes: true }).flatMap((entry) => {
      const file = inHome(m, home, entry.name);

      return entry.isSymbolicLink() ? [`${file} ${readlinkSync(file)}`] : [];
    })
  );

const refusalOf = async (m: FakeMachine, fields: Fields) => {
  const { body, status } = await askedToLink(m, fields);

  return { status, body };
};

const saying = (status: number, error: string) => ({
  status,
  body: JSON.stringify({ error }),
});

const GOOD = {
  accounts: "all",
  act: "link",
  lines: "0,2",
  list: REV,
} as const;

describe("a request to link", () => {
  test("holds an act, the list and places, and comes back as it was asked", () => {
    const asked = {
      accounts: [1, 31],
      act: "unlink",
      rev: REV,
      skills: "all",
    } as const;

    expect(linkFields(asked)).toEqual({
      accounts: "1,31",
      act: "unlink",
      lines: "all",
      list: REV,
    });

    expect(Result.getOrThrow(linkAskOf(linkFields(asked)))).toEqual(asked);
  });

  test("is refused when it is not exactly one", () => {
    const wrong: readonly Fields[] = [
      {},
      { ...GOOD, act: "remove" },
      { ...GOOD, list: "0123" },
      { ...GOOD, lines: "" },
      { ...GOOD, lines: "0,0" },
      { ...GOOD, lines: "01" },
      { ...GOOD, lines: "1," },
      { ...GOOD, lines: "1000" },
      { ...GOOD, accounts: "boil-tea" },
      { ...GOOD, accounts: "-1" },
      { ...GOOD, name: "boil-tea" },
      {
        ...GOOD,
        lines: Array.from({ length: MOST_SKILLS }, (_, i) => i).join(","),
      },
    ];

    for (const fields of wrong) {
      expect(linkAskOf(fields)).toEqual(Result.fail(LINK_REFUSED));
    }

    expect(Result.isSuccess(linkAskOf(GOOD))).toBe(true);
  });

  test("is no read, since it makes and removes links, so devboxd forwards it only where a machine allows more than reads", () => {
    expect(WORKSPACE_READS.some((read: string) => read === "link")).toBe(false);
  });
});

describe("a press that links", () => {
  test("shows every account the skills it misses, but for one in an account's own folder", async () => {
    const m = machine();

    expect(await press(m, "link")).toEqual({
      act: "link",
      accounts: [
        { at: 0, count: 2 },
        { at: 1, count: 3 },
        { at: 2, count: 3 },
      ],
      left: { own: 2, seen: 2 },
      skills: 3,
    });

    expect(readlinkSync(inHome(m, ".claude", "boil-tea"))).toBe(
      path.join(sharedSkills(m), "boil-tea")
    );

    expect(
      readFileSync(inHome(m, ".claude-work", "pour/SKILL.md"), "utf-8")
    ).toContain("name: pour");

    expect(existsSync(inHome(m, ".claude-work", "harbour"))).toBe(false);
  });

  test("the list says which can be linked, and for whom a press linked it", async () => {
    const m = machine();
    const before = await listFrom(m);

    await press(m, "link", {
      accounts: ["claudeAgent_work"],
      skills: ["whistle", "pour"],
    });

    const { list } = await listFrom(m);

    expect(before.list.rev).not.toBe(list.rev);

    expect(
      list.skills.map(({ canLink, linkedFor = [], name, seenBy }) => ({
        canLink,
        linkedFor,
        name,
        seenBy,
      }))
    ).toEqual([
      { canLink: true, linkedFor: [], name: "boil-tea", seenBy: [] },
      { canLink: false, linkedFor: [], name: "harbour", seenBy: [1] },
      { canLink: true, linkedFor: [2], name: "pour", seenBy: [0, 2] },
      { canLink: true, linkedFor: [2], name: "whistle", seenBy: [2] },
    ]);
  });

  test("leaves what has the name of a skill, a link to nothing too, and an account whose skills are elsewhere", async () => {
    const m = machine();
    const elsewhere = path.join(m.base, "elsewhere");
    mkdirSync(elsewhere);
    symlinkSync(elsewhere, path.join(m.home, ".claude-work", "skills"));
    write(inHome(m, ".claude-client", "whistle"), "a note");
    linkTo(inHome(m, ".claude", "boil-tea"), path.join(m.base, "nowhere"));

    const { left } = await press(m, "link", {
      skills: ["boil-tea", "pour", "whistle"],
    });

    expect(left).toEqual({ apart: 3, seen: 1, there: 2 });
    expect(readdirSync(elsewhere)).toEqual([]);
    expect(readFileSync(inHome(m, ".claude-client", "whistle"), "utf-8")).toBe(
      "a note"
    );
    expect(readlinkSync(inHome(m, ".claude", "boil-tea"))).toBe(
      path.join(m.base, "nowhere")
    );
  });

  test("leaves a skill no agent can read", async () => {
    const m = machine();
    write(path.join(sharedSkills(m), "no-head", "SKILL.md"), "Boil water.");

    const told = await press(m, "link", { skills: ["no-head"] });

    expect(told).toMatchObject({ left: { broken: 3 }, skills: 0 });
    expect(existsSync(skillLinksFile(m.home))).toBe(false);
  });

  test.skipIf(isRoot)(
    "that cannot write in a folder says so, and writes no link down for it",
    async () => {
      const m = machine();
      mkdirSync(inHome(m, ".claude-work"));
      chmodSync(inHome(m, ".claude-work"), 0o500);

      const told = await press(m, "link", {
        accounts: ["claudeAgent_work"],
        skills: ["pour"],
      });

      expect(told).toMatchObject({ left: { failed: 1 }, skills: 0 });
      expect(readFileSync(skillLinksFile(m.home), "utf-8")).not.toContain(
        "pour"
      );
    }
  );

  test("does nothing for another list than the newest, or for places that are not in it", async () => {
    const m = machine();
    const { list } = await listFrom(m);
    const asked = linkFields(pressAsk(list, "link"));

    expect(await refusalOf(m, { ...asked, list: REV })).toEqual(
      saying(409, SKILLS_CHANGED)
    );

    const past = [
      await refusalOf(m, { ...asked, lines: "0,4" }),
      await refusalOf(m, { ...asked, accounts: "3" }),
    ];

    expect(past).toEqual([
      saying(400, LINK_REFUSED),
      saying(400, LINK_REFUSED),
    ]);

    expect(await askedToLink(m, asked, true)).toEqual(
      saying(400, LINK_REFUSED)
    );

    expect(existsSync(inHome(m, ".claude-work"))).toBe(false);
  });

  test("waits for nobody: while another run changes the machine or links, it is busy", async () => {
    const m = machine();
    const { list } = await listFrom(m);
    const asked = linkFields(pressAsk(list, "link"));

    const lock = await Effect.runPromise(
      lockFile(`${skillLinksFile(m.home)}.lock`)
    );

    expect(await refusalOf(m, asked)).toEqual(saying(409, ALREADY_RUNNING));
    lock.close();

    const setup = { argv: ["bun", "devbox", "up"], pid: 4242 };
    m.processes.push(setup);
    write(setupMarker(m.home), JSON.stringify(setup));
    expect(await refusalOf(m, asked)).toEqual(saying(409, ALREADY_RUNNING));
    m.processes.length = 0;

    const { value: run } = await runWith(m, beginRun(m.home, "update"));
    m.processes.push({ argv: ["sh", "-c", `true; ${run.exit}`], pid: 4343 });
    expect(await refusalOf(m, asked)).toEqual(saying(409, ALREADY_RUNNING));
    m.processes.length = 0;

    const { status } = await askedToLink(m, asked);
    expect(status).toBe(200);
  });

  test.each([
    "{",
    '{"homes":[{"home":"/a","links":[{"name":"../b","to":"/c"}]}]}',
    '{"homes":[{"home":"a","links":[]}]}',
  ])(
    "does nothing by a file it cannot read, and leaves it as it is: %s",
    async (text) => {
      const m = machine();
      const file = skillLinksFile(m.home);
      write(file, text);
      const { list } = await listFrom(m);

      const refused = [
        await refusalOf(m, linkFields(pressAsk(list, "link"))),
        await refusalOf(m, linkFields(pressAsk(list, "unlink"))),
      ];

      expect(refused).toEqual([
        saying(409, LINKS_UNREADABLE),
        saying(409, LINKS_UNREADABLE),
      ]);

      expect(readFileSync(file, "utf-8")).toBe(text);
    }
  );

  test("makes no link that it cannot write down", async () => {
    const m = machine();
    const { list } = await listFrom(m);
    mkdirSync(`${skillLinksFile(m.home)}.tmp/full`, { recursive: true });

    expect(await refusalOf(m, linkFields(pressAsk(list, "link")))).toEqual(
      saying(500, LINKS_UNWRITTEN)
    );

    expect(existsSync(inHome(m, ".claude-work"))).toBe(false);
  });
});

describe("a press that takes links back", () => {
  test("takes back only what a press linked, and of the skills and accounts it names", async () => {
    const m = machine();
    linkTo(
      inHome(m, ".claude-work", "whistle"),
      path.join(sharedSkills(m), "whistle")
    );
    await press(m, "link");

    expect(
      await press(m, "unlink", {
        accounts: ["claudeAgent_work"],
        skills: ["pour", "whistle"],
      })
    ).toEqual({
      act: "unlink",
      accounts: [{ at: 2, count: 1 }],
      left: { "not-linked": 1 },
      skills: 1,
    });

    expect(readdirSync(inHome(m, ".claude-work")).toSorted()).toEqual([
      "boil-tea",
      "whistle",
    ]);

    expect(await press(m, "unlink")).toMatchObject({ skills: 3 });
    expect(readdirSync(inHome(m, ".claude-work"))).toEqual(["whistle"]);
    expect(readdirSync(inHome(m, ".claude-client"))).toEqual(["harbour"]);
    expect(readdirSync(inHome(m, ".claude"))).toEqual(["pour"]);
  });

  test("puts them all back when it cannot write that down, so that they and the file agree", async () => {
    const m = machine();
    await press(m, "link");
    const file = skillLinksFile(m.home);

    const before = {
      file: readFileSync(file, "utf-8"),
      links: linksIn(m),
    };

    const { list } = await listFrom(m);
    mkdirSync(`${file}.tmp/full`, { recursive: true });

    expect(await refusalOf(m, linkFields(pressAsk(list, "unlink")))).toEqual(
      saying(500, LINKS_UNWRITTEN)
    );

    expect({ file: readFileSync(file, "utf-8"), links: linksIn(m) }).toEqual(
      before
    );
    expect(before.links).toHaveLength(8);
  });

  test("leaves what a person put in the place of one", async () => {
    const m = machine();
    await press(m, "link", { accounts: ["claudeAgent_work"] });
    rmSync(inHome(m, ".claude-work", "whistle"));
    writeSkill(inHome(m, ".claude-work"), "whistle", "Blow.");

    const { left, skills } = await press(m, "unlink");

    expect({ left, skills }).toEqual({ left: { replaced: 1 }, skills: 2 });
    expect(
      readFileSync(inHome(m, ".claude-work", "whistle/SKILL.md"), "utf-8")
    ).toContain("Blow.");
  });

  test("takes back a link whose skill is gone", async () => {
    const m = machine();
    await press(m, "link", { accounts: ["claudeAgent_work"] });
    rmSync(path.join(sharedSkills(m), "whistle"), { recursive: true });

    const { list } = await listFrom(m);

    expect(list.skills.find(({ name }) => name === "whistle")).toMatchObject({
      broken: "gone",
      canLink: false,
      linkedFor: [2],
    });

    await press(m, "unlink", { skills: ["whistle"] });
    expect(readdirSync(inHome(m, ".claude-work")).toSorted()).toEqual([
      "boil-tea",
      "pour",
    ]);
  });
});

describe("a devbox from before a press could link", () => {
  test("leaves a pressed link alone, also to a skill in the default home", async () => {
    const m = machine();
    const work = path.join(m.home, ".claude-work");
    await press(m, "link", { accounts: ["claudeAgent_work"] });
    const linked = readdirSync(inHome(m, ".claude-work"));
    expect(linked).toHaveLength(3);

    linkedByOldDevbox(m.home, work, []);

    expect(readdirSync(inHome(m, ".claude-work"))).toEqual(linked);
  });

  test("would take off a link that says the plain path of a skill in the default home", () => {
    const m = machine();
    const link = inHome(m, ".claude-work", "pour");
    linkTo(link, inHome(m, ".claude", "pour"));

    linkedByOldDevbox(m.home, path.join(m.home, ".claude-work"), []);

    expect(readdirSync(inHome(m, ".claude-work"))).toEqual([]);
  });
});

test("whatever comes in between, a pressed link stays and what a person made is theirs", async () => {
  expect(await foundBy(skillPresses, seedsFrom(6))).toEqual([]);
});
