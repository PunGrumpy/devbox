import { describe, expect, test } from "bun:test";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";

import { serveConfig } from "@devbox/machine/config.ts";
import { OLD_SKILL_IDS } from "@devbox/machine/old-skill-ids.ts";
import { absolutePath } from "@devbox/machine/paths.ts";
import { normalizeRefs } from "@devbox/machine/skill-refs.ts";
import {
  NO_SKILLS,
  recordChosenSkills,
  repoNames,
  writeRepoNames,
} from "@devbox/machine/skills.ts";
import { Effect, Option, Schema } from "effect";

import { postStart } from "../src/machine/setup.ts";
import { recordedUp } from "./support/files.ts";
import { makeMachine, skillText } from "./support/host.ts";
import type { FakeMachine } from "./support/host.ts";
import { readJson } from "./support/json.ts";
import { devbox, runWith, withT3 } from "./support/run.ts";

const skillsOf = (id: string) =>
  OLD_SKILL_IDS.filter((entry) => entry.id === id).flatMap(
    ({ skills }) => skills
  );

const refsOf = (id: string) =>
  OLD_SKILL_IDS.filter((entry) => entry.id === id).flatMap(({ repo, skills }) =>
    skills.map((skill) => `${repo}@${skill}`)
  );

const EVERY_REF = OLD_SKILL_IDS.flatMap(({ id }) => refsOf(id));

const EVERY_SKILL = OLD_SKILL_IDS.flatMap((skill) => skill.skills);

const SkillsFile = Schema.Struct({
  skills: Schema.Array(Schema.String),
  dropped: Schema.optional(Schema.Array(Schema.String)),
});

const LockFile = Schema.Struct({
  skills: Schema.Record(Schema.String, Schema.Json),
  version: Schema.Number,
});

const up = async (
  m: FakeMachine,
  args: readonly string[],
  pick?: readonly (readonly string[])[]
) =>
  await devbox(
    { HOME: m.home, PATH: "/usr/bin:/bin" },
    ["up", "--agents", "claude,codex", "--tools", "none", ...withT3(args)],
    { machine: m, pick }
  );

const configFile = (m: FakeMachine, name: string) =>
  path.join(m.home, ".config/devbox", name);

const skillsFile = (m: FakeMachine) => configFile(m, "skills.json");

const oldStamp = (m: FakeMachine) => path.join(m.home, ".devbox-skills");

const savedFile = (m: FakeMachine) =>
  readJson(SkillsFile, readFileSync(skillsFile(m), "utf-8"));

const savedSkills = (m: FakeMachine) => savedFile(m).skills;

const skillCalls = (m: FakeMachine, verb: "add" | "remove", from = 0) =>
  m.calls
    .slice(from)
    .filter((argv) => argv[0] === "npx" && argv[3] === verb)
    .map((argv) => argv.join(" "));

const AGENTS = "--global --yes --copy --agent claude-code codex";

const added = (repo: string, skills: readonly string[]) =>
  `npx -y skills add https://github.com/${repo}.git --skill ${skills.join(" ")} ${AGENTS}`;

const lookedAt = (repo: string) =>
  `npx -y skills add https://github.com/${repo}.git --project --yes --copy --agent codex`;

const removed = (words: readonly string[]) =>
  `npx -y skills remove ${words.join(" ")} --global --yes`;

const withAcme = (m: FakeMachine) => {
  m.repos.set("acme/skills", ["one", "two", "three"]);

  return m;
};

const AGENT_DIRS = [".claude", ".agents"];

const skillAt = (m: FakeMachine, agent: string, skill: string) =>
  path.join(m.home, agent, "skills", skill, "SKILL.md");

const put = (m: FakeMachine, agent: string, skill: string, text: string) => {
  const file = skillAt(m, agent, skill);
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, text);
};

const textAt = (m: FakeMachine, agent: string, skill: string) => {
  const file = skillAt(m, agent, skill);

  return existsSync(file) ? readFileSync(file, "utf-8") : null;
};

const takeOff = (m: FakeMachine, skill: string) => {
  for (const agent of AGENT_DIRS) {
    rmSync(path.dirname(skillAt(m, agent, skill)), {
      force: true,
      recursive: true,
    });
  }
};

const MINE = "---\nname: mine\ndescription: Written by hand.\n---\n";

const ACME_LOCK = ".agents/.skill-lock.json";

const byHand = (m: FakeMachine, repo: string, skills: readonly string[]) => {
  const file = path.join(m.home, ".agents", ".skill-lock.json");

  const lock = existsSync(file)
    ? readJson(LockFile, readFileSync(file, "utf-8"))
    : { skills: {}, version: 3 };

  for (const skill of skills) {
    m.skills.add(skill);
    m.skillLock.set(skill, repo);

    for (const agent of AGENT_DIRS) {
      put(m, agent, skill, skillText(repo, skill));
    }
  }

  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(
    file,
    JSON.stringify({
      ...lock,
      skills: {
        ...lock.skills,
        ...Object.fromEntries(
          skills.map((skill) => [skill, { source: repo, sourceType: "github" }])
        ),
      },
    })
  );
};

const setUpByOldDevbox = async () => {
  const m = makeMachine({ userBus: true });
  await up(m, []);
  rmSync(configFile(m, "installed-skills.json"));
  writeFileSync(oldStamp(m), "0123abcd claude-code,codex\n");

  for (const skill of EVERY_SKILL) {
    m.skills.add(skill);
  }

  return m;
};

describe("a chosen skill is there only while the skills folder has it", () => {
  test("one that somebody deleted comes back with the next run, and the run after adds nothing", async () => {
    const m = withAcme(makeMachine({ userBus: true }));
    await up(m, ["--skills", "acme/skills@one,acme/skills@two"]);
    takeOff(m, "one");
    const before = m.calls.length;

    const r = await up(m, []);
    expect(r.err).toContain("skills: added acme/skills@one for");
    expect(skillCalls(m, "add", before)).toEqual([
      added("acme/skills", ["one"]),
    ]);
    expect(textAt(m, ".claude", "one")).toBe(skillText("acme/skills", "one"));
    expect(textAt(m, ".agents", "one")).toBe(skillText("acme/skills", "one"));

    const after = m.calls.length;
    const again = await up(m, []);
    expect(again.err).toContain("No changes.");
    expect(skillCalls(m, "add", after)).toEqual([]);
  });

  test("one of a whole repo that somebody deleted comes back alone, for the agent that lacks it", async () => {
    const m = withAcme(makeMachine({ userBus: true }));
    await up(m, ["--skills", "acme/skills"]);
    rmSync(path.dirname(skillAt(m, ".agents", "two")), { recursive: true });
    const before = m.calls.length;

    const r = await up(m, []);
    expect(r.err).toContain("skills: added two of acme/skills for");
    expect(skillCalls(m, "add", before)).toEqual([
      lookedAt("acme/skills"),
      "npx -y skills add https://github.com/acme/skills.git --skill two --global --yes --copy --agent codex",
    ]);
    expect(textAt(m, ".agents", "two")).toBe(skillText("acme/skills", "two"));
  });

  test("a folder that is left empty is filled again", async () => {
    const m = withAcme(makeMachine({ userBus: true }));
    await up(m, ["--skills", "acme/skills@one"]);
    rmSync(skillAt(m, ".claude", "one"));

    await up(m, []);
    expect(textAt(m, ".claude", "one")).toBe(skillText("acme/skills", "one"));
  });

  test("one the repo holds no more is looked for once, and the rest of the repo stays", async () => {
    const m = withAcme(makeMachine({ userBus: true }));
    await up(m, ["--skills", "acme/skills"]);
    m.repos.set("acme/skills", ["one", "three"]);
    takeOff(m, "two");

    await up(m, []);
    const before = m.calls.length;
    const again = await up(m, []);
    expect(skillCalls(m, "add", before)).toEqual([]);
    expect(again.err).toContain("No changes.");
    expect(textAt(m, ".claude", "one")).not.toBeNull();
  });

  test.each([
    ["is gone", null],
    ["cannot be read", "{"],
  ])(
    "a machine whose lock %s keeps to what devbox wrote down that it added",
    async (_, lock) => {
      const m = withAcme(makeMachine({ userBus: true }));
      await up(m, ["--skills", "grilling,acme/skills"]);
      rmSync(path.join(m.home, ACME_LOCK));

      if (lock !== null) {
        writeFileSync(path.join(m.home, ACME_LOCK), lock);
      }

      const before = m.calls.length;
      const r = await up(m, []);
      expect(r.err).toContain("No changes.");
      expect(skillCalls(m, "add", before)).toEqual([]);
    }
  );
});

describe("devbox up writes over no skill of a person's", () => {
  test("a whole repo leaves out the names that are taken and says so, on each run, until they are free", async () => {
    const m = withAcme(makeMachine({ userBus: true }));
    put(m, ".claude", "one", MINE);

    const r = await up(m, ["--skills", "acme/skills"]);
    const said = `skills: left out one of acme/skills, since ${path.dirname(skillAt(m, ".claude", "one"))} is there already and nothing says that devbox may write over it`;
    expect(r.code).toBe(0);
    expect(r.err).toContain(said);
    expect(textAt(m, ".claude", "one")).toBe(MINE);
    expect(textAt(m, ".agents", "one")).toBeNull();
    expect(textAt(m, ".claude", "two")).toBe(skillText("acme/skills", "two"));

    const before = m.calls.length;
    const again = await up(m, []);
    expect(again.err).toContain(said);
    expect(again.err).toContain("No changes.");
    expect(skillCalls(m, "add", before)).toEqual([]);

    takeOff(m, "one");
    await up(m, []);
    expect(textAt(m, ".claude", "one")).toBe(skillText("acme/skills", "one"));
    expect(existsSync(configFile(m, "skills-left-out.json"))).toBe(false);
  });

  test("a skill whose name one from another repo has is refused, and never written down as devbox's", async () => {
    const m = withAcme(makeMachine({ userBus: true }));
    byHand(m, "other/skills", ["one"]);

    const r = await up(m, ["--skills", "acme/skills@one,acme/skills@two"]);
    expect(r.code).toBe(0);
    expect(r.err).toContain("skills: left out acme/skills@one, since");
    expect(r.err).toContain("are there already, from other/skills");
    expect(textAt(m, ".claude", "one")).toBe(skillText("other/skills", "one"));
    expect(savedSkills(m)).toEqual(["acme/skills@two"]);

    await up(m, ["--skills", "none", "--remove", "acme/skills@two"]);
    expect(textAt(m, ".claude", "one")).toBe(skillText("other/skills", "one"));
  });

  test("a name moves from one repo to another in one run, since the old one is devbox's own", async () => {
    const m = withAcme(makeMachine({ userBus: true }));
    m.repos.set("other/skills", ["one"]);
    await up(m, ["--skills", "acme/skills@one"]);

    const r = await up(m, [
      "--skills",
      "other/skills@one",
      "--remove",
      "acme/skills@one",
    ]);

    expect(r.err).not.toContain("left out");
    expect(savedSkills(m)).toEqual(["other/skills@one"]);
    expect(textAt(m, ".claude", "one")).toBe(skillText("other/skills", "one"));
    expect(textAt(m, ".agents", "one")).toBe(skillText("other/skills", "one"));
  });

  test("a skill of a person's in another Claude home keeps its name too", async () => {
    const m = withAcme(makeMachine({ userBus: true }));
    mkdirSync(path.join(m.home, ".claude-pun"));
    writeFileSync(path.join(m.home, ".claude-pun", ".claude.json"), "{}");
    put(m, ".claude-pun", "one", MINE);

    const r = await up(m, ["--skills", "acme/skills@one"]);
    expect(r.err).toContain("skills: left out acme/skills@one, since");
    expect(textAt(m, ".claude", "one")).toBeNull();
    expect(textAt(m, ".claude-pun", "one")).toBe(MINE);
  });

  test("a chosen skill that a person put their own in place of stays theirs", async () => {
    const m = withAcme(makeMachine({ userBus: true }));
    await up(m, ["--skills", "acme/skills"]);
    rmSync(path.join(m.home, ACME_LOCK));
    byHand(m, "other/skills", ["one"]);
    put(m, ".claude", "one", MINE);
    rmSync(path.dirname(skillAt(m, ".agents", "one")), { recursive: true });
    takeOff(m, "two");

    await up(m, []);
    expect(textAt(m, ".claude", "one")).toBe(MINE);
    expect(textAt(m, ".agents", "one")).toBeNull();
    expect(textAt(m, ".claude", "two")).toBe(skillText("acme/skills", "two"));
  });

  test("a SKILL.md that no agent can read is somebody's work, so it stays and the run says so", async () => {
    const m = withAcme(makeMachine({ userBus: true }));
    await up(m, ["--skills", "acme/skills@one"]);
    put(m, ".claude", "one", "Notes for later\n");

    const r = await up(m, []);
    expect(r.err).toContain("skills: left out acme/skills@one, since");
    expect(textAt(m, ".claude", "one")).toBe("Notes for later\n");
  });

  test("the skills of agent-browser and Board leave a person's alone", async () => {
    const m = makeMachine({ userBus: true });
    put(m, ".claude", "agent-browser", MINE);
    put(m, ".agents", "board", MINE);

    const r = await up(m, ["--apps", "agent-browser,board"]);
    expect(r.err).toContain(
      "skills: left out vercel-labs/agent-browser@agent-browser, since"
    );
    expect(r.err).toContain("skills: left out vercel/board@board, since");
    expect(textAt(m, ".claude", "agent-browser")).toBe(MINE);
    expect(textAt(m, ".agents", "board")).toBe(MINE);
  });
});

describe("devbox up --skills", () => {
  test("with no flag and nothing saved it adds no skill and saves nothing", async () => {
    const m = makeMachine({ userBus: true });
    const r = await up(m, []);
    expect(r.code).toBe(0);
    expect(r.err).toContain("none (default)");
    expect(skillCalls(m, "add")).toEqual([]);
    expect(m.skills.size).toBe(0);
    expect(existsSync(skillsFile(m))).toBe(false);
  });

  test("refs add once per repo, by its GitHub URL, in the order named, and are saved as written while the recorded flags leave --skills out", async () => {
    const m = makeMachine({ userBus: true });

    const r = await up(m, [
      "--skills",
      "emilkowalski/skills@review-animations,mattpocock/skills@grilling,emilkowalski/skills@emil-design-eng",
    ]);

    expect(r.code).toBe(0);
    expect(r.err).toContain(
      "emilkowalski/skills@review-animations, mattpocock/skills@grilling, emilkowalski/skills@emil-design-eng (flag)"
    );
    expect(skillCalls(m, "add")).toEqual([
      added("emilkowalski/skills", ["review-animations", "emil-design-eng"]),
      added("mattpocock/skills", ["grilling"]),
    ]);
    expect([...m.skills].toSorted()).toEqual([
      "emil-design-eng",
      "grilling",
      "review-animations",
    ]);
    expect(savedSkills(m)).toEqual([
      "emilkowalski/skills@review-animations",
      "mattpocock/skills@grilling",
      "emilkowalski/skills@emil-design-eng",
    ]);
    expect(recordedUp(m).some((arg) => arg.startsWith("--skills"))).toBe(false);
  });

  test("an id it took before means the skills it named, one ref each, never the whole repo", async () => {
    const m = makeMachine({ userBus: true });
    const r = await up(m, ["--skills", "emil,tstack"]);
    expect(r.code).toBe(0);
    expect(savedSkills(m)).toEqual([...refsOf("emil"), ...refsOf("tstack")]);
    expect(refsOf("tstack")).toHaveLength(10);
    expect(skillCalls(m, "add")).toEqual([
      added("emilkowalski/skills", ["emil-design-eng", "review-animations"]),
      added("t3dotgg/tstack", skillsOf("tstack")),
    ]);
  });

  test("owner/repo adds every skill in the repo with no --skill, and covers the refs to single skills in it", async () => {
    const m = withAcme(makeMachine({ userBus: true }));

    const r = await up(m, [
      "--skills",
      "acme/skills@two,acme/skills,ACME/Skills@one,acme/skills",
    ]);

    expect(r.code).toBe(0);
    expect(savedSkills(m)).toEqual(["acme/skills"]);
    expect(skillCalls(m, "add")).toEqual([
      lookedAt("acme/skills"),
      added("acme/skills", ["one", "three", "two"]),
    ]);
    expect([...m.skills].toSorted()).toEqual(["one", "three", "two"]);
  });

  test("a later run with the same choice runs nothing and says No changes.", async () => {
    const m = withAcme(makeMachine({ userBus: true }));
    await up(m, ["--skills", "grilling,acme/skills"]);
    const before = m.calls.length;

    const again = await up(m, []);
    expect(again.code).toBe(0);
    expect(again.err).toContain(
      "mattpocock/skills@grilling, acme/skills (saved)"
    );
    expect(again.err).toContain("No changes.");
    expect(skillCalls(m, "add", before)).toEqual([]);
    expect(skillCalls(m, "remove", before)).toEqual([]);
  });

  test("a ref chosen while T3 keeps running is added now, alone", async () => {
    const m = makeMachine({ userBus: true });
    await up(m, ["--skills", "mattpocock/skills@grilling"]);
    const before = m.calls.length;

    const r = await up(m, [
      "--skills",
      "mattpocock/skills@grilling,gustavo-fior/craft@craft-design-engineering",
    ]);

    expect(r.code).toBe(0);
    expect(r.err).not.toContain("started T3 Code");
    expect(r.err).not.toContain("No changes.");
    expect(skillCalls(m, "add", before)).toEqual([
      added("gustavo-fior/craft", ["craft-design-engineering"]),
    ]);
  });

  test("dropped refs to single skills come off by name, one remove per repo, and the run after changes nothing", async () => {
    const m = makeMachine({ userBus: true });
    await up(m, ["--skills", "grilling,emil"]);
    const before = m.calls.length;

    const r = await up(m, [
      "--skills",
      "mattpocock/skills@grilling",
      "--remove",
      "emilkowalski/skills@emil-design-eng,emilkowalski/skills@review-animations",
    ]);

    expect(r.code).toBe(0);
    expect(r.err).toContain(
      "removed emilkowalski/skills@emil-design-eng and emilkowalski/skills@review-animations from your agents"
    );
    expect(skillCalls(m, "remove", before)).toEqual([
      removed(["emil-design-eng", "review-animations"]),
    ]);
    expect(skillCalls(m, "add", before)).toEqual([]);
    expect([...m.skills]).toEqual(["grilling"]);

    const again = await up(m, []);
    expect(again.err).toContain("No changes.");
  });

  test("a skill a run added before it was killed comes off once dropped", async () => {
    const m = withAcme(makeMachine({ userBus: true }));
    await up(m, ["--skills", "none"]);

    m.respond = (argv) => {
      if (argv.includes("https://github.com/mattpocock/skills.git")) {
        throw new Error("killed");
      }
    };

    await up(m, ["--skills", "acme/skills@one,grilling"]).catch(() => null);

    expect([...m.skills]).toEqual(["one"]);

    m.respond = () => {};

    await up(m, [
      "--skills",
      "none",
      "--remove",
      "acme/skills@one,mattpocock/skills@grilling",
    ]);

    expect([...m.skills]).toEqual([]);
  });

  test("a dropped whole repo comes off by its source, every skill it added, and the other repos' skills stay", async () => {
    const m = withAcme(makeMachine({ userBus: true }));
    await up(m, ["--skills", "acme/skills,grilling"]);
    const before = m.calls.length;

    const r = await up(m, ["--skills", "grilling", "--remove", "acme/skills"]);
    expect(r.code).toBe(0);
    expect(r.err).toContain("removed acme/skills from your agents");
    expect(skillCalls(m, "remove", before)).toEqual([
      removed(["one", "three", "two"]),
    ]);
    expect([...m.skills]).toEqual(["grilling"]);
  });

  test("a dropped whole repo leaves what a person added from it by hand, before devbox did and after", async () => {
    const m = withAcme(makeMachine({ userBus: true }));
    byHand(m, "acme/skills", ["two"]);
    await up(m, ["--skills", "acme/skills"]);
    m.repos.set("acme/skills", ["one", "two", "three", "four"]);
    byHand(m, "acme/skills", ["four"]);
    const before = m.calls.length;

    const r = await up(m, ["--skills", "none", "--remove", "acme/skills"]);

    expect(r.err).toContain("removed acme/skills from your agents");
    expect(skillCalls(m, "remove", before)).toEqual([
      removed(["one", "three"]),
    ]);
    expect([...m.skills].toSorted()).toEqual(["four", "two"]);
  });

  test("a move that was killed before it wrote its list still knows which skills devbox put there", async () => {
    const m = makeMachine();
    const [from, to] = [path.join(m.base, "one"), path.join(m.base, "two")];
    const whole = normalizeRefs([{ repo: "acme/skills", skill: null }]);
    const names = { added: ["one"], before: ["two"], isAdding: false };

    const kept = Effect.gen(function* () {
      yield* recordChosenSkills(from, { chosen: whole, before: NO_SKILLS });
      yield* writeRepoNames(from, "acme/skills", names);
      yield* recordChosenSkills(to, { chosen: whole, before: whole }, from);

      return yield* repoNames(to, "acme/skills");
    });

    const { value } = await runWith(m, kept);
    expect(value).toEqual(Option.some(names));
  });

  test("a skill chosen by name comes off with the whole repo it was chosen beside", async () => {
    const m = makeMachine();
    const data = path.join(m.base, "one");
    const whole = normalizeRefs([{ repo: "acme/skills", skill: null }]);
    const two = normalizeRefs([{ repo: "acme/skills", skill: "two" }]);

    const { value } = await runWith(
      m,
      Effect.gen(function* () {
        yield* recordChosenSkills(data, { chosen: whole, before: NO_SKILLS });
        yield* recordChosenSkills(data, { chosen: two, before: whole });

        return yield* repoNames(data, "acme/skills");
      })
    );

    expect(Option.map(value, (names) => names.added)).toEqual(
      Option.some(["two"])
    );
  });

  test("a skill that another repo took the name of since stays, and so does one the person removed", async () => {
    const m = withAcme(makeMachine({ userBus: true }));
    await up(m, ["--skills", "acme/skills"]);
    m.repos.set("other/skills", ["one"]);
    byHand(m, "other/skills", ["one"]);
    const before = m.calls.length;

    await up(m, ["--skills", "none", "--remove", "acme/skills"]);

    expect(skillCalls(m, "remove", before)).toEqual([
      removed(["three", "two"]),
    ]);
    expect([...m.skills]).toEqual(["one"]);
  });

  test("a whole repo added for one more agent still counts as devbox's, and one skill of it from before too", async () => {
    const m = withAcme(makeMachine({ userBus: true }));
    await up(m, ["--skills", "acme/skills@two"]);
    await up(m, ["--skills", "acme/skills"]);
    await up(m, ["--agents", "claude,codex,opencode"]);
    const before = m.calls.length;

    await up(m, ["--skills", "none", "--remove", "acme/skills"]);

    expect(skillCalls(m, "remove", before)[0]).toContain("two");
    expect([...m.skills]).toEqual([]);
  });

  test("an install of a whole repo that was killed is taken off by what it had put there", async () => {
    const m = withAcme(makeMachine({ userBus: true }));
    byHand(m, "acme/skills", ["two"]);
    let isKilled = false;

    m.respond = (argv) => {
      if (argv[0] === "npx" && argv.includes("--skill")) {
        isKilled = true;
        byHand(m, "acme/skills", ["one"]);

        throw new Error("killed");
      }
    };

    await up(m, ["--skills", "acme/skills"]).catch(() => null);
    expect(isKilled).toBe(true);
    m.respond = () => {};

    await up(m, ["--skills", "none", "--remove", "acme/skills"]);
    expect([...m.skills]).toEqual(["two"]);
  });

  test("a whole repo that is all there after a failed install is done with it, so what a person adds from it later stays", async () => {
    const m = withAcme(makeMachine({ userBus: true }));
    m.respond = (argv) => {
      if (argv[0] === "npx" && argv.includes("--skill")) {
        byHand(m, "acme/skills", ["one", "two", "three"]);

        return { code: 1, stderr: "", stdout: "" };
      }
    };

    await up(m, ["--skills", "acme/skills"]);

    m.respond = () => {};

    await up(m, []);
    byHand(m, "acme/skills", ["four"]);

    await up(m, ["--skills", "none", "--remove", "acme/skills"]);
    expect([...m.skills]).toEqual(["four"]);
  });

  test("a whole repo from a list that has no names comes off by its source, as an older devbox takes it off", async () => {
    const m = withAcme(makeMachine({ userBus: true }));
    await up(m, ["--skills", "acme/skills"]);
    writeFileSync(
      configFile(m, "installed-skills.json"),
      '{"skills":["acme/skills"]}\n'
    );
    const before = m.calls.length;

    await up(m, ["--skills", "none", "--remove", "acme/skills"]);

    expect(skillCalls(m, "remove", before)).toEqual([removed(["acme/skills"])]);
    expect([...m.skills]).toEqual([]);
  });

  test("narrowed from a whole repo to one skill in it, that skill goes back on after the repo comes off", async () => {
    const m = withAcme(makeMachine({ userBus: true }));
    await up(m, ["--skills", "acme/skills"]);
    const before = m.calls.length;

    const r = await up(m, [
      "--skills",
      "acme/skills@two",
      "--remove",
      "acme/skills",
    ]);

    expect(r.code).toBe(0);
    expect(skillCalls(m, "remove", before)).toEqual([
      removed(["one", "three", "two"]),
    ]);
    expect(skillCalls(m, "add", before)).toEqual([
      added("acme/skills", ["two"]),
    ]);
    expect([...m.skills]).toEqual(["two"]);

    const again = await up(m, []);
    expect(again.err).toContain("No changes.");
    expect([...m.skills]).toEqual(["two"]);
  });

  test("a skill dropped while no agent takes skills goes back on once an agent and it are chosen again", async () => {
    const m = withAcme(makeMachine({ userBus: true }));
    await up(m, ["--skills", "acme/skills@one"]);
    await devbox(
      { HOME: m.home, PATH: "/usr/bin:/bin" },
      [
        "up",
        "--agents",
        "none",
        "--skills",
        "acme/skills@two",
        "--remove",
        "claude,codex,acme/skills@one",
      ],
      { machine: m }
    );
    expect([...m.skills]).toEqual([]);

    const r = await up(m, [
      "--skills",
      "acme/skills@one",
      "--remove",
      "acme/skills@two",
    ]);

    expect(r.err).toContain("skills: added acme/skills@one");
    expect([...m.skills]).toEqual(["one"]);
  });

  test("a whole repo stays on while devbox cannot write down that its skills come off, and the next run narrows it", async () => {
    const m = withAcme(makeMachine({ userBus: true }));
    await up(m, ["--skills", "acme/skills"]);
    const note = configFile(m, "skills-added");
    chmodSync(note, 0o444);

    const r = await up(m, [
      "--skills",
      "acme/skills@two",
      "--remove",
      "acme/skills",
    ]);

    expect(r.err).toContain(
      "acme/skills is not removed. The next devbox up tries again"
    );
    expect(m.skills.has("two")).toBe(true);

    chmodSync(note, 0o644);
    await up(m, ["--skills", "acme/skills@two"]);
    expect([...m.skills]).toEqual(["two"]);
  });

  test("widened from one skill to its whole repo, the repo is added and nothing comes off", async () => {
    const m = withAcme(makeMachine({ userBus: true }));
    await up(m, ["--skills", "acme/skills@two"]);
    const before = m.calls.length;

    const r = await up(m, ["--skills", "acme/skills"]);
    expect(r.code).toBe(0);
    expect(skillCalls(m, "add", before)).toEqual([
      lookedAt("acme/skills"),
      added("acme/skills", ["one", "three"]),
    ]);
    expect(skillCalls(m, "remove", before)).toEqual([]);
    expect([...m.skills].toSorted()).toEqual(["one", "three", "two"]);
  });

  test("a removal that fails is a failed check, and the next run finishes it, for any repo", async () => {
    const m = withAcme(makeMachine({ userBus: true }));
    await up(m, ["--skills", "acme/skills@one,acme/skills@two"]);
    m.respond = (argv) =>
      argv[0] === "npx" && argv[3] === "remove"
        ? { code: 1, stdout: "", stderr: "skills: lock held" }
        : undefined;

    const failed = await up(m, [
      "--skills",
      "acme/skills@one",
      "--remove",
      "acme/skills@two",
    ]);

    expect(failed.code).toBe(0);
    expect(failed.err).toContain(
      "acme/skills@two is not removed. The next devbox up tries again"
    );
    expect(failed.err).toContain("skills: lock held");
    expect(m.skills.has("two")).toBe(true);

    m.respond = () => {};

    const before = m.calls.length;

    const retried = await up(m, []);
    expect(retried.err).toContain("removed acme/skills@two from your agents");
    expect(skillCalls(m, "remove", before)).toEqual([removed(["two"])]);
    expect([...m.skills]).toEqual(["one"]);
  });

  test("a repo that fails to add leaves the rest added, and the next run adds it", async () => {
    const m = makeMachine({ userBus: true });
    m.respond = (argv) =>
      argv[0] === "npx" && argv[4] === "https://github.com/shadcn/improve.git"
        ? { code: 1, stdout: "", stderr: "" }
        : undefined;

    const failed = await up(m, ["--skills", "grilling,improve"]);
    expect(failed.code).toBe(0);
    expect(failed.err).toContain(
      "skills: shadcn/improve@improve did not install, trying again on the next start"
    );
    expect(m.skills.has("grilling")).toBe(true);

    m.respond = () => {};

    const before = m.calls.length;
    const again = await up(m, []);
    expect(skillCalls(m, "add", before)).toEqual([
      added("shadcn/improve", ["improve"]),
    ]);
    expect(again.err).not.toContain("No changes.");
  });

  test("a skill the repo does not hold is not added, and says so", async () => {
    const m = withAcme(makeMachine({ userBus: true }));
    const r = await up(m, ["--skills", "acme/skills@four,grilling"]);
    expect(r.code).toBe(0);
    expect(r.err).toContain(
      "skills: acme/skills@four did not install, trying again on the next start"
    );
    expect([...m.skills]).toEqual(["grilling"]);
  });

  test("a machine an older devbox gave every skill keeps them all, saves them as refs, and loses the old stamp", async () => {
    const m = await setUpByOldDevbox();
    const before = m.calls.length;

    const r = await up(m, []);
    expect(r.code).toBe(0);
    expect(r.err).toContain(`${EVERY_REF.join(", ")} (kept)`);
    expect(r.err).toContain(
      "Agent skills are a choice now, --skills. devbox put every one on this machine before that, so this run kept them and saved them in the skills. A later devbox up whose --skills leaves one out removes it"
    );
    expect(savedSkills(m)).toEqual(EVERY_REF);
    expect(existsSync(oldStamp(m))).toBe(false);
    expect(skillCalls(m, "remove", before)).toEqual([]);
    expect([...m.skills].toSorted()).toEqual(EVERY_SKILL.toSorted());

    const later = m.calls.length;

    const dropped = await up(m, [
      "--skills",
      "pungrumpy",
      "--remove",
      "mattpocock/skills@grilling,vercel-labs/agent-skills@writing-guidelines,shadcn/improve@improve,vercel/turborepo@turborepo,millionco/react-doctor@react-doctor,millionco/react-doctor@improve-react,millionco/react-doctor@improve-threejs,millionco/react-doctor@performance,millionco/react-doctor@deslop,t3dotgg/tstack@babysit-pr,t3dotgg/tstack@catch-up,t3dotgg/tstack@council,t3dotgg/tstack@file-pr,t3dotgg/tstack@full-send,t3dotgg/tstack@full-stop,t3dotgg/tstack@leaving-pr-comments,t3dotgg/tstack@modernize,t3dotgg/tstack@sol-loop,t3dotgg/tstack@takeover,rauchg/skills@ui-recording-timeline,emilkowalski/skills@emil-design-eng,emilkowalski/skills@review-animations,benjitaylor/skills@stageshow,gustavo-fior/craft@craft-design-engineering",
    ]);

    expect(dropped.code).toBe(0);
    expect(skillCalls(m, "remove", later)).toHaveLength(
      OLD_SKILL_IDS.length - 1
    );
    expect([...m.skills].toSorted()).toEqual([...skillsOf("pungrumpy")]);
  });

  test("--skills none on a machine an older devbox gave every skill takes every one off", async () => {
    const m = await setUpByOldDevbox();
    const before = m.calls.length;

    const r = await up(m, [
      "--skills",
      "none",
      "--remove",
      "mattpocock/skills@grilling,vercel-labs/agent-skills@writing-guidelines,shadcn/improve@improve,vercel/turborepo@turborepo,millionco/react-doctor@react-doctor,millionco/react-doctor@improve-react,millionco/react-doctor@improve-threejs,millionco/react-doctor@performance,millionco/react-doctor@deslop,t3dotgg/tstack@babysit-pr,t3dotgg/tstack@catch-up,t3dotgg/tstack@council,t3dotgg/tstack@file-pr,t3dotgg/tstack@full-send,t3dotgg/tstack@full-stop,t3dotgg/tstack@leaving-pr-comments,t3dotgg/tstack@modernize,t3dotgg/tstack@sol-loop,t3dotgg/tstack@takeover,rauchg/skills@ui-recording-timeline,emilkowalski/skills@emil-design-eng,emilkowalski/skills@review-animations,benjitaylor/skills@stageshow,gustavo-fior/craft@craft-design-engineering,PunGrumpy/agents@cli-builder,PunGrumpy/agents@dx-design,PunGrumpy/agents@rust-best-practices,PunGrumpy/agents@style-transfer,PunGrumpy/agents@system-design,PunGrumpy/agents@testing-patterns",
    ]);

    expect(r.code).toBe(0);
    expect(r.err).toContain("none (flag)");
    expect(r.err).not.toContain("Agent skills are a choice now");
    expect(skillCalls(m, "remove", before)).toEqual(
      OLD_SKILL_IDS.map((skill) => removed(skill.skills))
    );
    expect(skillCalls(m, "add", before)).toEqual([]);
    expect(m.skills.size).toBe(0);
    expect(savedSkills(m)).toEqual([]);
    expect(existsSync(oldStamp(m))).toBe(false);
  });

  test("pick offers the refs this machine chose now or dropped before, ticks the current ones, and saves the answer", async () => {
    const m = withAcme(makeMachine({ userBus: true }));
    await up(m, ["--skills", "acme/skills"]);
    await up(m, [
      "--skills",
      "mattpocock/skills@grilling",
      "--remove",
      "acme/skills",
    ]);

    const r = await up(m, ["--skills", "pick"], [["acme/skills"]]);
    expect(r.code).toBe(0);
    expect(r.asked).toEqual([
      {
        question: "Which agent skills should this machine install?",
        choices: [
          { title: "mattpocock/skills@grilling", selected: true },
          { title: "acme/skills", selected: false },
        ],
      },
    ]);
    expect(savedFile(m)).toEqual({
      skills: ["acme/skills"],
      dropped: ["mattpocock/skills@grilling"],
    });
  });

  test("pick on a terminal with nothing chosen before says how to name one and how to search", async () => {
    const m = makeMachine({ userBus: true });
    const r = await up(m, ["--skills", "pick"], [[]]);
    expect(r.code).not.toBe(0);
    expect(r.asked).toEqual([]);
    expect(r.err).toContain(
      "--skills pick has nothing to offer: this machine has chosen no skill before"
    );
    expect(r.err).toContain("owner/repo@skill for one");
    expect(r.err).toContain("`npx skills find <word>` searches for skills");
  });

  test("pick without a terminal says to name them", async () => {
    const m = makeMachine({ userBus: true });
    await up(m, ["--skills", "grilling"]);

    const r = await up(m, ["--skills", "pick"]);
    expect(r.code).not.toBe(0);
    expect(r.err).toContain("--skills pick needs a terminal");
    expect(r.err).toContain(
      "--skills mattpocock/skills@grilling,vercel/turborepo"
    );
  });

  test("--help says what the flag takes and how to search", async () => {
    const m = makeMachine({ userBus: true });
    const r = await up(m, ["--help"]);
    expect(r.code).toBe(0);
    expect(r.out).toContain(
      "pick, none, or a comma list of owner/repo for every skill in a repo and owner/repo@skill for one"
    );
    expect(r.out).toContain("npx skills find <word>");
    expect(m.calls).toEqual([]);
  });

  test("a word that is neither a ref nor an id it took before is refused before anything runs", async () => {
    const words = [
      "unknown",
      "acme/skills@Two",
      "acme/skills.git",
      "acme/..",
      "-acme/skills",
      "acme/skills@-two",
      "https://github.com/acme/skills",
      "acme/skills#main",
    ];

    const machines = words.map(() => makeMachine({ userBus: true }));

    const runs = await Promise.all(
      words.map(
        async (word, i) =>
          await up(machines[i] ?? makeMachine(), [
            "--skills",
            `grilling,${word}`,
          ])
      )
    );

    for (const [i, r] of runs.entries()) {
      expect(r.code).not.toBe(0);
      expect(r.err).toContain(
        `Expected pick, none, or a comma list of owner/repo, for every skill in a repo, and owner/repo@skill, for one. "${words[i]}" is not owner/repo or owner/repo@skill.`
      );
    }

    expect(machines.flatMap((m) => m.calls)).toEqual([]);
  });

  test("--no-setup saves the choice and adds and removes nothing", async () => {
    const m = makeMachine({ userBus: true });
    await up(m, ["--skills", "grilling"]);
    const before = m.calls.length;

    const r = await up(m, [
      "--skills",
      "emil",
      "--no-setup",
      "--remove",
      "mattpocock/skills@grilling",
    ]);

    expect(r.code).toBe(0);
    expect(skillCalls(m, "add", before)).toEqual([]);
    expect(skillCalls(m, "remove", before)).toEqual([]);
    expect(savedSkills(m)).toEqual(refsOf("emil"));
    expect(m.skills.has("grilling")).toBe(true);
  });

  test("serve's setup adds the saved skills, an old id's too, and none when none are saved", async () => {
    const saved = makeMachine();
    const old = makeMachine();
    const fresh = makeMachine();

    for (const [m, text] of [
      [saved, '{"skills":["acme/skills@two"]}\n'],
      [old, '{"skills":["turborepo"]}\n'],
    ] as const) {
      mkdirSync(path.dirname(skillsFile(m)), { recursive: true });
      writeFileSync(skillsFile(m), text);
      writeFileSync(
        path.join(path.dirname(skillsFile(m)), "agents.json"),
        '{"agents":["claude","codex"]}\n'
      );
    }

    withAcme(saved);

    await Promise.all(
      [saved, old, fresh].map(
        async (m) =>
          await runWith(
            m,
            Effect.flatMap(
              serveConfig(
                {
                  data: Option.some(m.home),
                  port: 3773,
                  baseDir: Option.none(),
                  workspace: Option.none(),
                  host: Option.none(),
                  publicUrl: Option.none(),
                  setup: true,
                },
                absolutePath(m.home)
              ),
              (config) => postStart(config, m.home)
            )
          )
      )
    );

    expect(skillCalls(saved, "add")).toEqual([added("acme/skills", ["two"])]);
    expect(skillCalls(old, "add")).toEqual([
      added("vercel/turborepo", ["turborepo"]),
    ]);
    expect(skillCalls(fresh, "add")).toEqual([]);
  });
});

const writeAsOldDevbox = (m: FakeMachine, ids: readonly string[]) => {
  const entries = OLD_SKILL_IDS.filter(({ id }) => ids.includes(id));
  const list = `${JSON.stringify({ skills: entries.map(({ id }) => id) }, null, 2)}\n`;

  writeFileSync(skillsFile(m), list);
  writeFileSync(configFile(m, "installed-skills.json"), list);
  writeFileSync(
    configFile(m, "skills-added"),
    `${[
      "agents claude-code,codex",
      ...entries.map(({ id, repo, skills }) =>
        [
          id === "pungrumpy" ? "https://github.com/PunGrumpy/agents.git" : repo,
          ...skills,
        ].join(" ")
      ),
    ].join("\n")}\n`
  );
};

describe("a machine whose skills an older devbox saved as ids", () => {
  test("reads them as the refs they meant, adds and removes nothing, and the next save writes refs", async () => {
    const m = makeMachine({ userBus: true });
    await up(m, ["--skills", "grilling,pungrumpy"]);
    writeAsOldDevbox(m, ["grilling", "pungrumpy"]);
    const before = m.calls.length;

    const r = await up(m, []);
    expect(r.code).toBe(0);
    expect(r.err).toContain(
      `${[...refsOf("grilling"), ...refsOf("pungrumpy")].join(", ")} (saved)`
    );
    expect(r.err).toContain("No changes.");
    expect(skillCalls(m, "add", before)).toEqual([]);
    expect(skillCalls(m, "remove", before)).toEqual([]);

    const saved = await up(m, ["--skills", "grilling,pungrumpy"]);
    expect(saved.code).toBe(0);
    expect(savedSkills(m)).toEqual([
      ...refsOf("grilling"),
      ...refsOf("pungrumpy"),
    ]);
    expect(skillCalls(m, "add", before)).toEqual([]);
  });

  test("an id dropped later comes off by name, the PunGrumpy one too", async () => {
    const m = makeMachine({ userBus: true });
    await up(m, ["--skills", "grilling,pungrumpy"]);
    writeAsOldDevbox(m, ["grilling", "pungrumpy"]);
    const before = m.calls.length;

    const r = await up(m, [
      "--skills",
      "grilling",
      "--remove",
      "PunGrumpy/agents@cli-builder,PunGrumpy/agents@dx-design,PunGrumpy/agents@rust-best-practices,PunGrumpy/agents@style-transfer,PunGrumpy/agents@system-design,PunGrumpy/agents@testing-patterns",
    ]);

    expect(r.code).toBe(0);
    expect(skillCalls(m, "remove", before)).toEqual([
      removed(skillsOf("pungrumpy")),
    ]);
    expect([...m.skills]).toEqual(["grilling"]);
  });

  test("a removal an older devbox still owed is finished", async () => {
    const m = makeMachine({ userBus: true });
    await up(m, ["--skills", "grilling,emil"]);
    writeAsOldDevbox(m, ["grilling", "emil"]);
    writeFileSync(skillsFile(m), '{\n  "skills": [\n    "grilling"\n  ]\n}\n');
    const before = m.calls.length;

    const r = await up(m, []);
    expect(r.code).toBe(0);
    expect(skillCalls(m, "remove", before)).toEqual([
      removed(["emil-design-eng", "review-animations"]),
    ]);
    expect([...m.skills]).toEqual(["grilling"]);
  });
});
