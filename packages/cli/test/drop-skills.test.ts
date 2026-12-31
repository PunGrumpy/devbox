import { describe, expect, test } from "bun:test";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
} from "node:fs";
import path from "node:path";

import {
  installedSkillsFile,
  skillsAddedFile,
} from "@devbox/machine/skills.ts";
import { Schema } from "effect";

import { itself } from "../src/clean/folder.ts";
import { git } from "./support/clean.ts";
import { write } from "./support/files.ts";
import { lockedText, makeMachine, skillText } from "./support/host.ts";
import type { FakeMachine } from "./support/host.ts";
import { readJson } from "./support/json.ts";
import { devbox, withT3 } from "./support/run.ts";
import { listNow, move } from "./support/skills-aside.ts";

const DIRS = [".claude", ".agents"] as const;

const MINE = "---\nname: one\ndescription: Written by hand.\n---\n";

const ONE = "acme/skills@one";

const Lock = Schema.Struct({
  skills: Schema.Record(
    Schema.String,
    Schema.Record(Schema.String, Schema.Json)
  ),
});

const up = async (m: FakeMachine, skills: string, ...args: string[]) =>
  await devbox(
    { HOME: m.home, PATH: "/usr/bin:/bin" },
    [
      "up",
      "--agents",
      "claude,codex",
      "--tools",
      "none",
      "--skills",
      skills,
      ...withT3(args),
    ],
    { machine: m }
  );

const drop = async (m: FakeMachine, what = ONE, left = "none") =>
  await up(m, left, "--remove", what);

const at = (m: FakeMachine, dir: string, name = "one") =>
  path.join(m.home, dir, "skills", name);

const fileAt = (m: FakeMachine, dir: string, name = "one") =>
  path.join(at(m, dir, name), "SKILL.md");

const says = (m: FakeMachine, dir: string, name = "one") =>
  existsSync(fileAt(m, dir, name))
    ? readFileSync(fileAt(m, dir, name), "utf-8")
    : null;

const lockAt = (m: FakeMachine) =>
  path.join(m.home, ".agents", ".skill-lock.json");

const lockOf = (m: FakeMachine) =>
  readJson(Lock, readFileSync(lockAt(m), "utf-8")).skills;

const inLock = (
  m: FakeMachine,
  name: string,
  entry: Readonly<Record<string, string>>
) => {
  const skills = lockOf(m);

  write(
    lockAt(m),
    JSON.stringify({
      skills: { ...skills, [name]: { ...skills[name], ...entry } },
      version: 3,
    })
  );
};

const withOne = async (chosen = ONE) => {
  const m = makeMachine({ userBus: true });
  m.repos.set("acme/skills", ["one", "two"]);
  await up(m, chosen);

  return m;
};

const asides = async (m: FakeMachine) => {
  const { aside } = await listNow(m);

  return aside.map(({ name, source }) => [name, source]);
};

describe("a dropped skill that still has the text that was added", () => {
  test("is deleted in both folders and forgotten, and nothing stands aside", async () => {
    const m = await withOne();
    const r = await drop(m);

    expect(r.err).toContain(`removed ${ONE} from your agents`);
    expect(DIRS.map((dir) => itself(at(m, dir)))).toEqual([null, null]);
    expect(lockOf(m)).toEqual({});
    expect(await asides(m)).toEqual([]);

    const again = await up(m, "none");
    expect(again.err).toContain("No changes.");
  });

  test("is told by the hash of its tree in Git, with its folders and what may run", async () => {
    const m = await withOne();

    for (const dir of DIRS) {
      write(path.join(at(m, dir), "scripts", "run.sh"), "#!/bin/sh\n");
      write(path.join(at(m, dir), "scripts.md"), "About them.\n");
      chmodSync(path.join(at(m, dir), "scripts", "run.sh"), 0o755);
    }

    const repo = path.join(m.base, "repo");
    mkdirSync(repo);
    git(repo, "init", "--quiet");
    git(repo, `--work-tree=${at(m, ".claude")}`, "add", "--all");

    inLock(m, "one", { skillFolderHash: git(repo, "write-tree") });
    write(path.join(at(m, ".claude"), "scripts", "__pycache__", "a.pyc"), "0");
    write(path.join(at(m, ".agents"), "notes.md"), "Mine.\n");

    const r = await drop(m);
    expect(itself(at(m, ".claude"))).toBeNull();
    expect(itself(at(m, ".agents"))).toBeNull();
    expect(r.err).toContain("skills: moved");
    expect(await asides(m)).toEqual([["one", "acme/skills"]]);
    await move(m, "back", "one");
    expect(itself(at(m, ".claude"))).toBeNull();
    expect(readFileSync(path.join(at(m, ".agents"), "notes.md"), "utf-8")).toBe(
      "Mine.\n"
    );
  });
});

describe("a dropped skill that a person changed", () => {
  test("is moved aside, the run says where, and the hub puts it back as it was", async () => {
    const m = await withOne();
    write(fileAt(m, ".claude"), MINE);

    const r = await drop(m);
    expect(r.err).toContain(
      `skills: moved ${ONE} to ${path.join(m.home, ".config/devbox/skills-aside")} and did not delete it, since devbox cannot tell that its text is still the one that was added. The hub can put it back for 30 days`
    );
    expect(r.err).toContain(`removed ${ONE} from your agents`);
    expect(DIRS.map((dir) => itself(at(m, dir)))).toEqual([null, null]);
    expect(lockOf(m)).toEqual({});

    const again = await up(m, "none");
    expect(again.err).toContain("No changes.");

    expect(await move(m, "back", "one")).toBeNull();
    expect(says(m, ".claude")).toBe(MINE);
    expect(says(m, ".agents")).toBeNull();
  });

  test.each([
    ["a Git folder in it", ".git/HEAD"],
    ["a file beside its text", "notes.md"],
  ])("counts as changed with %s", async (_, file) => {
    const m = await withOne();
    write(path.join(at(m, ".agents"), file), "Work.\n");

    await drop(m);
    expect(await asides(m)).toEqual([["one", "acme/skills"]]);
  });

  test("a machine with no hash of what was added has it moved aside too", async () => {
    const m = await withOne();
    inLock(m, "one", { skillFolderHash: "" });

    const r = await drop(m);
    expect(r.err).toContain("skills: moved");
    expect(DIRS.map((dir) => itself(at(m, dir)))).toEqual([null, null]);
    expect(await asides(m)).toEqual([["one", "acme/skills"]]);
  });

  test("so does one whose repo has a metadata.json, which npx skills counts and does not copy", async () => {
    const m = await withOne();
    const whole = path.join(m.base, "whole");
    write(path.join(whole, "SKILL.md"), skillText("acme/skills", "one"));
    write(path.join(whole, "metadata.json"), "{}\n");
    git(whole, "init", "--quiet");
    git(whole, "add", "--all");
    inLock(m, "one", { skillFolderHash: git(whole, "write-tree") });

    await drop(m);
    expect(DIRS.map((dir) => itself(at(m, dir)))).toEqual([null, null]);
    expect(await asides(m)).toEqual([["one", "acme/skills"]]);
  });

  test("so does one whose lock is gone, by what devbox wrote down that it added", async () => {
    const m = await withOne();
    rmSync(lockAt(m));

    await drop(m);
    expect(DIRS.map((dir) => itself(at(m, dir)))).toEqual([null, null]);
    expect(await asides(m)).toEqual([["one", "acme/skills"]]);
  });

  test("of a whole repo that is dropped, only the changed one is kept aside", async () => {
    const m = await withOne("acme/skills");
    write(fileAt(m, ".agents"), MINE);

    await drop(m, "acme/skills");
    expect(says(m, ".claude", "two")).toBeNull();
    expect(says(m, ".agents")).toBeNull();
    expect(await asides(m)).toEqual([["one", "acme/skills"]]);
  });

  test("stays as it is while the choice only narrows from the whole repo to it", async () => {
    const m = await withOne("acme/skills");
    write(fileAt(m, ".claude"), MINE);

    await drop(m, "acme/skills", ONE);
    expect(says(m, ".claude")).toBe(MINE);
    expect(says(m, ".claude", "two")).toBeNull();
    expect(await asides(m)).toEqual([]);
  });
});

describe("what is not devbox's stays when a skill of its name is dropped", () => {
  test("one from another repo, and the run says so once", async () => {
    const m = await withOne();

    for (const dir of DIRS) {
      write(fileAt(m, dir), skillText("other/skills", "one"));
    }

    inLock(m, "one", {
      source: "other/skills",
      skillFolderHash: lockedText(skillText("other/skills", "one")),
    });

    const r = await drop(m);
    const both = DIRS.map((dir) => at(m, dir)).join(" and ");
    expect(r.err).toContain(
      `skills: kept ${ONE}, no longer chosen: ${both} are from other/skills`
    );
    expect(r.err).not.toContain(`removed ${ONE}`);
    expect(says(m, ".claude")).toBe(skillText("other/skills", "one"));
    expect(lockOf(m)).toHaveProperty("one");

    const again = await up(m, "none");
    expect(again.err).not.toContain("kept");
    expect(again.err).toContain("No changes.");
  });

  test("one that nothing says devbox added", async () => {
    const m = await withOne();
    rmSync(lockAt(m));
    rmSync(skillsAddedFile(m.home));

    const r = await drop(m);
    expect(r.err).toContain("nothing says that devbox put");
    expect(says(m, ".claude")).toBe(skillText("acme/skills", "one"));
  });

  test("one in the folder of an agent that devbox does not add skills for", async () => {
    const m = await withOne();
    write(fileAt(m, ".continue"), MINE);

    await drop(m);
    expect(m.calls.some((argv) => argv[3] === "remove")).toBe(false);
    expect(says(m, ".continue")).toBe(MINE);
  });

  test("a link to a skill a person keeps elsewhere", async () => {
    const m = await withOne();
    const own = path.join(m.base, "own");
    write(path.join(own, "SKILL.md"), MINE);
    rmSync(at(m, ".claude"), { recursive: true });
    symlinkSync(own, at(m, ".claude"));

    await drop(m);
    expect(says(m, ".claude")).toBe(MINE);
    expect(itself(at(m, ".agents"))).toBeNull();
  });
});

test("a link to a dropped skill that npx skills made goes with it, aside too", async () => {
  const m = await withOne();
  rmSync(at(m, ".claude"), { recursive: true });
  symlinkSync("../../.agents/skills/one", at(m, ".claude"));
  write(fileAt(m, ".agents"), MINE);

  await drop(m);
  expect(DIRS.map((dir) => itself(at(m, dir)))).toEqual([null, null]);
  await move(m, "back", "one");
  expect(says(m, ".claude")).toBe(MINE);
});

test("a lock that cannot be read takes nothing off, and the next run tries again", async () => {
  const m = await withOne();
  const lock = readFileSync(lockAt(m), "utf-8");
  write(lockAt(m), "{");

  const r = await drop(m);
  expect(r.err).toContain(`${ONE} is not removed. The next devbox up tries`);
  expect(r.err).toContain(`cannot read ${lockAt(m)}`);
  expect(says(m, ".claude")).not.toBeNull();

  write(lockAt(m), lock);
  await up(m, "none");
  expect(says(m, ".claude")).toBeNull();
});

test.each(["..", ".", "../..", "/"])(
  "a skill that the lock calls %s takes nothing off",
  async (name) => {
    const m = await withOne("acme/skills");
    write(path.join(m.home, ".claude", "settings.json"), "{}\n");
    write(path.join(m.home, ".claude", "skills", "mine", "SKILL.md"), MINE);
    write(installedSkillsFile(m.home), '{"skills":["acme/skills"]}');
    inLock(m, name, { source: "acme/skills", sourceType: "github" });

    await drop(m, "acme/skills");
    expect(existsSync(path.join(m.home, ".claude", "settings.json"))).toBe(
      true
    );
    expect(says(m, ".claude", "mine")).toBe(MINE);
    expect(existsSync(path.join(m.home, ".agents"))).toBe(true);
  }
);
