import { describe, expect, test } from "bun:test";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";

import { serveConfig } from "@devbox/machine/config.ts";
import { absolutePath } from "@devbox/machine/paths.ts";
import { SKILLS, skillSource } from "@devbox/machine/skill-list.ts";
import { Effect, Option, Schema } from "effect";

import { postStart } from "../src/machine/setup.ts";
import { makeMachine } from "./support/host.ts";
import type { FakeMachine } from "./support/host.ts";
import { readJson } from "./support/json.ts";
import { devbox, runWith } from "./support/run.ts";

const SKILL_LIST = SKILLS.map((skill) => skill.id).join(", ");

const EVERY_ID = SKILLS.map((skill) => skill.id);

const EVERY_SKILL = SKILLS.flatMap((skill) => skill.skills);

const SkillsFile = Schema.Struct({ skills: Schema.Array(Schema.String) });

const MachineRecord = Schema.Struct({ up: Schema.Array(Schema.String) });

const up = async (
  m: FakeMachine,
  args: readonly string[],
  pick?: readonly (readonly string[])[]
) =>
  await devbox(
    { HOME: m.home, PATH: "/usr/bin:/bin" },
    ["up", "--agents", "claude,codex", "--tools", "none", ...args],
    { machine: m, pick }
  );

const skillsFile = (m: FakeMachine) =>
  path.join(m.home, ".config/devbox/skills.json");

const oldStamp = (m: FakeMachine) => path.join(m.home, ".devbox-skills");

const savedSkills = (m: FakeMachine) =>
  readJson(SkillsFile, readFileSync(skillsFile(m), "utf-8")).skills;

const recordedUp = (m: FakeMachine) =>
  readJson(
    MachineRecord,
    readFileSync(path.join(m.home, ".config/devbox/machine.json"), "utf-8")
  ).up;

const skillCalls = (m: FakeMachine, verb: "add" | "remove", from = 0) =>
  m.calls
    .slice(from)
    .filter((argv) => argv[0] === "npx" && argv[3] === verb)
    .map((argv) => argv.join(" "));

const added = (repo: string, skills: readonly string[]) =>
  `npx -y skills add ${repo} --skill ${skills.join(" ")} --global --yes --copy --agent claude-code codex`;

const removed = (skills: readonly string[]) =>
  `npx -y skills remove ${skills.join(" ")} --global --yes`;

const setUpByOldDevbox = async () => {
  const m = makeMachine({ userBus: true });
  await up(m, []);
  rmSync(path.join(m.home, ".config/devbox/installed-skills.json"));
  writeFileSync(oldStamp(m), "0123abcd claude-code,codex\n");

  for (const skill of EVERY_SKILL) {
    m.skills.add(skill);
  }

  return m;
};

describe("devbox up --skills", () => {
  test("with no flag and nothing saved it adds no skill and saves nothing", async () => {
    const m = makeMachine({ userBus: true });
    const r = await up(m, []);
    expect(r.code).toBe(0);
    expect(r.err).toContain("none (default)");
    expect(skillCalls(m, "add")).toEqual([]);
    expect(m.skills.size).toBe(0);
    expect(existsSync(skillsFile(m))).toBe(false);
    expect(
      m.calls.some(
        (argv) => argv[0] === "curl" && argv.some((a) => a.includes("dotfiles"))
      )
    ).toBe(false);
  });

  test("a list adds those entries for the chosen agents, saves them, and the recorded flags leave --skills out", async () => {
    const m = makeMachine({ userBus: true });
    const r = await up(m, ["--skills", "emil,grilling"]);
    expect(r.code).toBe(0);
    expect(r.err).toContain("grilling, emil (flag)");
    expect(skillCalls(m, "add")).toEqual([
      added("mattpocock/skills", ["grilling"]),
      added("emilkowalski/skills", ["emil-design-eng", "review-animations"]),
    ]);
    expect([...m.skills].toSorted()).toEqual([
      "emil-design-eng",
      "grilling",
      "review-animations",
    ]);
    expect(savedSkills(m)).toEqual(["grilling", "emil"]);
    expect(recordedUp(m).some((arg) => arg.startsWith("--skills"))).toBe(false);
  });

  test("a later run with the same choice runs nothing and says No changes.", async () => {
    const m = makeMachine({ userBus: true });
    await up(m, ["--skills", "grilling,emil"]);
    const before = m.calls.length;

    const again = await up(m, []);
    expect(again.code).toBe(0);
    expect(again.err).toContain("grilling, emil (saved)");
    expect(again.err).toContain("No changes.");
    expect(skillCalls(m, "add", before)).toEqual([]);
    expect(skillCalls(m, "remove", before)).toEqual([]);
  });

  test("an entry ticked while T3 keeps running is added now, alone", async () => {
    const m = makeMachine({ userBus: true });
    await up(m, ["--skills", "grilling"]);
    const before = m.calls.length;

    const r = await up(m, ["--skills", "grilling,craft"]);
    expect(r.code).toBe(0);
    expect(r.err).not.toContain("started T3 Code");
    expect(r.err).not.toContain("No changes.");
    expect(skillCalls(m, "add", before)).toEqual([
      added("gustavo-fior/craft", ["craft-design-engineering"]),
    ]);
  });

  test("unticked, an entry comes off with all its skills, and the run after changes nothing", async () => {
    const m = makeMachine({ userBus: true });
    await up(m, ["--skills", "grilling,emil"]);
    const before = m.calls.length;

    const r = await up(m, ["--skills", "grilling"]);
    expect(r.code).toBe(0);
    expect(r.err).toContain("removed Emil Kowalski from your agents");
    expect(skillCalls(m, "remove", before)).toEqual([
      removed(["emil-design-eng", "review-animations"]),
    ]);
    expect(skillCalls(m, "add", before)).toEqual([]);
    expect([...m.skills]).toEqual(["grilling"]);

    const again = await up(m, []);
    expect(again.err).toContain("No changes.");
  });

  test("a removal that fails is a failed check, and the next run finishes it", async () => {
    const m = makeMachine({ userBus: true });
    await up(m, ["--skills", "grilling,emil"]);
    m.respond = (argv) =>
      argv[0] === "npx" && argv[3] === "remove"
        ? { code: 1, stdout: "", stderr: "skills: lock held" }
        : undefined;

    const failed = await up(m, ["--skills", "grilling"]);
    expect(failed.code).toBe(0);
    expect(failed.err).toContain(
      "Emil Kowalski is not removed. The next devbox up tries again"
    );
    expect(failed.err).toContain("skills: lock held");
    expect(m.skills.has("emil-design-eng")).toBe(true);

    m.respond = () => {};

    const before = m.calls.length;

    const retried = await up(m, []);
    expect(retried.err).toContain("removed Emil Kowalski from your agents");
    expect(skillCalls(m, "remove", before)).toEqual([
      removed(["emil-design-eng", "review-animations"]),
    ]);
    expect(m.skills.has("emil-design-eng")).toBe(false);
  });

  test("an entry that fails to add leaves the rest added, and the next run adds it", async () => {
    const m = makeMachine({ userBus: true });
    m.respond = (argv) =>
      argv[0] === "npx" && argv[4] === "shadcn/improve"
        ? { code: 1, stdout: "", stderr: "" }
        : undefined;

    const failed = await up(m, ["--skills", "grilling,improve"]);
    expect(failed.code).toBe(0);
    expect(failed.err).toContain(
      "skills: Improve did not install, trying again on the next start"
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

  test("a machine an older devbox gave every skill keeps them all, saves them, and loses the old stamp", async () => {
    const m = await setUpByOldDevbox();
    const before = m.calls.length;

    const r = await up(m, []);
    expect(r.code).toBe(0);
    expect(r.err).toContain(`${EVERY_ID.join(", ")} (kept)`);
    expect(r.err).toContain(
      "Agent skills are a choice now, --skills. devbox put every one on this machine before that, so this run kept them and saved them in the skills. A later devbox up whose --skills leaves one out removes it"
    );
    expect(savedSkills(m)).toEqual(EVERY_ID);
    expect(existsSync(oldStamp(m))).toBe(false);
    expect(skillCalls(m, "remove", before)).toEqual([]);
    expect([...m.skills].toSorted()).toEqual(EVERY_SKILL.toSorted());

    const later = m.calls.length;
    const dropped = await up(m, ["--skills", "pungrumpy"]);
    expect(dropped.code).toBe(0);
    expect(skillCalls(m, "remove", later)).toHaveLength(EVERY_ID.length - 1);
    expect([...m.skills].toSorted()).toEqual([
      ...skillSource("pungrumpy").skills,
    ]);
  });

  test("--skills none on a machine an older devbox gave every skill takes every one off", async () => {
    const m = await setUpByOldDevbox();
    const before = m.calls.length;

    const r = await up(m, ["--skills", "none"]);
    expect(r.code).toBe(0);
    expect(r.err).toContain("none (flag)");
    expect(r.err).not.toContain("Agent skills are a choice now");
    expect(skillCalls(m, "remove", before)).toEqual(
      SKILLS.map((skill) => removed(skill.skills))
    );
    expect(skillCalls(m, "add", before)).toEqual([]);
    expect(m.skills.size).toBe(0);
    expect(savedSkills(m)).toEqual([]);
    expect(existsSync(oldStamp(m))).toBe(false);
  });

  test("pick asks with nothing ticked on a new machine, and saves the answer", async () => {
    const m = makeMachine({ userBus: true });
    const r = await up(m, ["--skills", "pick"], [["Turborepo"]]);
    expect(r.code).toBe(0);
    expect(r.asked).toEqual([
      {
        question: "Which agent skills should this machine install?",
        choices: SKILLS.map((skill) => ({
          title: skill.name,
          selected: false,
        })),
      },
    ]);
    expect(savedSkills(m)).toEqual(["turborepo"]);
  });

  test("pick without a terminal says to name them", async () => {
    const m = makeMachine({ userBus: true });
    const r = await up(m, ["--skills", "pick"]);
    expect(r.code).not.toBe(0);
    expect(r.err).toContain("--skills pick needs a terminal");
    expect(r.err).toContain("--skills grilling,emil");
  });

  test("--help names every entry the flag takes", async () => {
    const m = makeMachine({ userBus: true });
    const r = await up(m, ["--help"]);
    expect(r.code).toBe(0);
    expect(r.out).toContain(`pick, none, or a comma list of ${SKILL_LIST}`);
    expect(m.calls).toEqual([]);
  });

  test("an unknown entry is refused before anything runs", async () => {
    const m = makeMachine({ userBus: true });
    const r = await up(m, ["--skills", "grilling,unknown"]);
    expect(r.code).not.toBe(0);
    expect(r.err).toContain(
      `Invalid value for flag --skills: "grilling,unknown". Expected pick, none, or a comma list of ${SKILL_LIST}. devbox has no skill "unknown".`
    );
    expect(m.calls).toEqual([]);
  });

  test("--no-setup saves the choice and adds and removes nothing", async () => {
    const m = makeMachine({ userBus: true });
    await up(m, ["--skills", "grilling"]);
    const before = m.calls.length;

    const r = await up(m, ["--skills", "emil", "--no-setup"]);
    expect(r.code).toBe(0);
    expect(skillCalls(m, "add", before)).toEqual([]);
    expect(skillCalls(m, "remove", before)).toEqual([]);
    expect(savedSkills(m)).toEqual(["emil"]);
    expect(m.skills.has("grilling")).toBe(true);
  });

  test("serve's setup adds the saved skills, and none when none are saved", async () => {
    const saved = makeMachine();
    const fresh = makeMachine();
    mkdirSync(path.dirname(skillsFile(saved)), { recursive: true });
    writeFileSync(skillsFile(saved), '{"skills":["turborepo"]}\n');

    await Promise.all(
      [saved, fresh].map(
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

    expect(skillCalls(saved, "add")).toEqual([
      added("vercel/turborepo", ["turborepo"]),
    ]);
    expect(skillCalls(fresh, "add")).toEqual([]);
  });
});
