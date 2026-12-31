import { describe, expect, test } from "bun:test";
import {
  existsSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  readlinkSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";

import { serveConfig } from "@devbox/machine/config.ts";
import { absolutePath } from "@devbox/machine/paths.ts";
import { skillLinksFile } from "@devbox/machine/skills.ts";
import { Effect, Option } from "effect";

import { postStart } from "../src/machine/setup.ts";
import { makeMachine, skillText } from "./support/host.ts";
import type { FakeMachine } from "./support/host.ts";
import { devbox, runWith } from "./support/run.ts";
import { linkTo, writeSkill } from "./support/skill-homes.ts";
import { press } from "./support/skill-presses.ts";

const settings = JSON.stringify({
  providerInstances: {
    claudeAgent: { driver: "claudeAgent" },
    claudeAgent_nipa: {
      driver: "claudeAgent",
      config: { homePath: "~/.claude-nipa" },
    },
    claudeAgent_pun: {
      driver: "claudeAgent",
      config: { homePath: "~/.claude-pun" },
    },
  },
});

const chooseSkills = (m: FakeMachine, refs: readonly string[]) => {
  writeFileSync(
    path.join(m.home, ".config/devbox/skills.json"),
    `${JSON.stringify({ skills: refs })}\n`
  );
};

const prepare = (m: FakeMachine) => {
  m.repos.set("acme/skills", ["one", "two", "three"]);

  mkdirSync(path.join(m.home, ".t3", "userdata"), { recursive: true });
  writeFileSync(
    path.join(m.home, ".t3", "userdata", "settings.json"),
    settings
  );
  mkdirSync(path.join(m.home, ".config/devbox"), { recursive: true });

  return m;
};

const skillIn = (m: FakeMachine) => (home: string, name: string) =>
  path.join(m.home, home, "skills", name);

const machine = (refs: readonly string[]) => {
  const m = prepare(makeMachine());

  writeFileSync(
    path.join(m.home, ".config/devbox/agents.json"),
    '{"agents":["claude"]}\n'
  );
  chooseSkills(m, refs);

  const run = async () =>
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
    );

  return { m, run, skill: skillIn(m) };
};

const upped = () => {
  const m = prepare(makeMachine({ userBus: true }));

  const up = async (refs: string, ...more: readonly string[]) =>
    await devbox(
      { HOME: m.home, PATH: "/usr/bin:/bin" },
      [
        "up",
        "--agents",
        "claude",
        "--tools",
        "none",
        "--skills",
        refs,
        ...more,
      ],
      { machine: m }
    );

  return { m, up, skill: skillIn(m) };
};

const ACME = ["acme/skills@one", "acme/skills@two"];

describe("the skills devbox added reach every Claude home", () => {
  test("each home links to the copy in the default home, and a second run changes nothing", async () => {
    const { run, skill } = machine(ACME);
    const first = await run();

    for (const home of [".claude-nipa", ".claude-pun"]) {
      for (const name of ["one", "two"]) {
        expect(readlinkSync(skill(home, name))).toBe(skill(".claude", name));
        expect(
          readFileSync(path.join(skill(home, name), "SKILL.md"), "utf-8")
        ).toBe(skillText("acme/skills", name));
      }

      expect(existsSync(skill(home, "three"))).toBe(false);
    }

    expect(first.err).toContain("skill links: 2 skills in");

    const second = await run();
    expect(second.err).toContain("skill links: up to date");
    expect(readlinkSync(skill(".claude-pun", "one"))).toBe(
      skill(".claude", "one")
    );
  });

  test("an edit to the one copy shows in every home", async () => {
    const { run, skill } = machine(ACME);
    await run();
    writeFileSync(path.join(skill(".claude", "one"), "SKILL.md"), "# edited\n");

    expect(
      readFileSync(path.join(skill(".claude-pun", "one"), "SKILL.md"), "utf-8")
    ).toBe("# edited\n");
  });

  test("a whole repo links every skill it put in the default home", async () => {
    const { run, skill } = machine(["acme/skills"]);
    await run();

    for (const name of ["one", "two", "three"]) {
      expect(readlinkSync(skill(".claude-nipa", name))).toBe(
        skill(".claude", name)
      );
    }
  });

  test("a skill directory the user put in a home stays, and the other home is still linked", async () => {
    const { run, skill } = machine(ACME);
    mkdirSync(skill(".claude-pun", "one"), { recursive: true });
    writeFileSync(
      path.join(skill(".claude-pun", "one"), "SKILL.md"),
      "# mine\n"
    );
    mkdirSync(skill(".claude-pun", "mine"), { recursive: true });

    const r = await run();

    expect(lstatSync(skill(".claude-pun", "one")).isSymbolicLink()).toBe(false);
    expect(
      readFileSync(path.join(skill(".claude-pun", "one"), "SKILL.md"), "utf-8")
    ).toBe("# mine\n");
    expect(r.err).toContain(
      `skills: left ${skill(".claude-pun", "one")} alone, it is not a link devbox made`
    );
    expect(r.err).not.toContain(skill(".claude-pun", "mine"));
    expect(lstatSync(skill(".claude-pun", "mine")).isDirectory()).toBe(true);
    expect(readlinkSync(skill(".claude-nipa", "one"))).toBe(
      skill(".claude", "one")
    );
    expect(readlinkSync(skill(".claude-pun", "two"))).toBe(
      skill(".claude", "two")
    );
  });

  test("a link a person made to the same skill counts as linked, whatever it says", async () => {
    const { m, run, skill } = machine(ACME);
    const says = `${m.home}/.claude/../.claude/skills/one`;
    linkTo(skill(".claude-pun", "one"), says);

    const first = await run();

    expect(readlinkSync(skill(".claude-pun", "one"))).toBe(says);
    expect(first.err).not.toContain("left");
    const second = await run();
    expect(second.err).toContain("skill links: up to date");
  });

  test("a link a press made is made again, and goes with its skill once devbox takes that off", async () => {
    const { m, skill, up } = upped();

    mkdirSync(path.join(m.home, ".claude-spare"));
    writeFileSync(path.join(m.home, ".claude-spare", ".claude.json"), "{}");
    await up("acme/skills@one,acme/skills@two");

    for (const name of ["one", "two"]) {
      writeSkill(path.join(m.home, ".claude", "skills"), name);
    }

    await press(m, "link", { accounts: ["spare"] });
    rmSync(skill(".claude-spare", "one"));
    const again = await up("acme/skills@one,acme/skills@two");
    expect(again.err).toContain("made 1 link again");
    expect(existsSync(skill(".claude-spare", "one"))).toBe(true);

    await up("acme/skills@one", "--remove", "acme/skills@two");

    expect(readdirSync(path.join(m.home, ".claude-spare", "skills"))).toEqual([
      "one",
    ]);
    expect(readFileSync(skillLinksFile(m.home), "utf-8")).not.toContain("two");
  });

  test("taking back a link to a skill that is chosen leaves devbox's own link", async () => {
    const { m, run, skill } = machine([]);
    writeSkill(path.join(m.home, ".agents", "skills"), "one");
    writeFileSync(
      path.join(m.home, ".agents", ".skill-lock.json"),
      JSON.stringify({
        skills: { one: { source: "acme/skills", sourceType: "github" } },
        version: 3,
      })
    );
    mkdirSync(path.join(m.home, ".claude-pun"));
    await press(m, "link", { accounts: ["claudeAgent_pun"], skills: ["one"] });
    chooseSkills(m, ACME);
    await run();
    writeSkill(path.join(m.home, ".claude", "skills"), "one");

    const told = await press(m, "unlink", { skills: ["one"] });

    expect(told).toMatchObject({ left: { chosen: 1 }, skills: 0 });
    expect(readlinkSync(skill(".claude-pun", "one"))).toBe(
      skill(".claude", "one")
    );
  });

  test("a file of pressed links that cannot be read has devbox take no link off, and say so", async () => {
    const { m, run, skill } = machine(ACME);
    await run();
    writeFileSync(skillLinksFile(m.home), "{");
    chooseSkills(m, ["acme/skills@one"]);

    const { err } = await run();

    expect(err).toContain(`skills: cannot read ${skillLinksFile(m.home)}`);
    expect(lstatSync(skill(".claude-pun", "two")).isSymbolicLink()).toBe(true);
    expect(readFileSync(skillLinksFile(m.home), "utf-8")).toBe("{");
  });

  test("a skill no longer chosen loses its link in every home", async () => {
    const { m, run, skill } = machine(ACME);
    await run();
    chooseSkills(m, ["acme/skills@one"]);
    const r = await run();

    for (const home of [".claude-nipa", ".claude-pun"]) {
      expect(lstatSync(skill(home, "one")).isSymbolicLink()).toBe(true);
      expect(
        lstatSync(skill(home, "two"), { throwIfNoEntry: false })
      ).toBeUndefined();
    }

    expect(r.err).toContain("skill links: 1 skill in");
  });

  test("devbox up links and unlinks them while T3 Code keeps running", async () => {
    const { skill, up } = upped();

    const first = await up("acme/skills@one,acme/skills@two");
    expect(first.code).toBe(0);
    expect(readlinkSync(skill(".claude-pun", "two"))).toBe(
      skill(".claude", "two")
    );

    const second = await up("acme/skills@one", "--remove", "acme/skills@two");
    expect(second.code).toBe(0);
    expect(
      lstatSync(skill(".claude-pun", "two"), { throwIfNoEntry: false })
    ).toBeUndefined();
    expect(readlinkSync(skill(".claude-nipa", "one"))).toBe(
      skill(".claude", "one")
    );
  });

  test("the default home keeps the copies themselves, not links", async () => {
    const { run, skill } = machine(ACME);
    await run();

    for (const name of ["one", "two"]) {
      expect(lstatSync(skill(".claude", name)).isDirectory()).toBe(true);
    }
  });
});
