import { describe, expect, test } from "bun:test";
import {
  existsSync,
  linkSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";

import { AGENTS } from "@devbox/machine/agent-list.ts";
import type { AgentId } from "@devbox/machine/agent-list.ts";
import {
  normalize,
  parseAgentsFlag,
  skillsAgentsOf,
} from "@devbox/machine/agents.ts";
import { serveConfig } from "@devbox/machine/config.ts";
import { currentAgents } from "@devbox/machine/had.ts";
import { absolutePath } from "@devbox/machine/paths.ts";
import { normalizeRefs } from "@devbox/machine/skill-refs.ts";
import { skillsAddArgs } from "@devbox/machine/skills.ts";
import { Effect, Option, Schema } from "effect";

import { installSkills } from "../src/machine/install-skills.ts";
import { postStart } from "../src/machine/setup.ts";
import { makeMachine } from "./support/host.ts";
import { readJson } from "./support/json.ts";
import { devbox, runWith, withT3 } from "./support/run.ts";

type Machine = ReturnType<typeof makeMachine>;

const AgentsFileSchema = Schema.Struct({
  agents: Schema.Array(Schema.String),
});

const up = async (m: Machine, ...args: string[]) =>
  await devbox(
    { HOME: m.home, PATH: "/usr/bin:/bin" },
    ["up", "--supervisor", "detached", ...withT3(args)],
    {
      machine: m,
    }
  );

const upPicking = async (
  m: Machine,
  pick: readonly (readonly string[])[],
  ...args: string[]
) =>
  await devbox(
    { HOME: m.home, PATH: "/usr/bin:/bin" },
    ["up", "--supervisor", "detached", ...withT3(args)],
    {
      machine: m,
      pick,
    }
  );

const MUTATING =
  /^(?:<detached>|<stop>|tee|npm install|bash|git config --global (?:--add|--unset-all))/u;

const mutations = (m: Machine, from: number) =>
  m.calls
    .slice(from)
    .map((argv) => argv.filter((a) => a !== "sudo" && a !== "-n").join(" "))
    .filter((line) => MUTATING.test(line));

const savedFile = (m: Machine) =>
  path.join(m.home, ".config/devbox/agents.json");

const saved = (m: Machine) =>
  readJson(AgentsFileSchema, readFileSync(savedFile(m), "utf-8"));

const binOf = (m: Machine, id: AgentId) => {
  const agent = AGENTS.find((entry) => entry.id === id);

  if (agent === undefined) {
    throw new Error(`unknown agent id: ${id}`);
  }

  return path.join(m.home, ".local/bin", agent.bin);
};

const serving = (m: Machine) =>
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
  );

const miseAdded = (m: Machine) => [...m.mise];

const cafeAdd = (m: Machine) =>
  m.runs.find((r) => r.argv.includes("@gitcafe/cli@latest"));

const starts = (m: Machine) =>
  m.calls.filter((c) => c[0] === "<detached>").length;

const curled = (m: Machine, url: string) =>
  m.calls.some((c) => c[0] === "curl" && c.includes(url));

const TWO_SKILLS = normalizeRefs([
  { repo: "mattpocock/skills", skill: "grilling" },
  { repo: "rauchg/skills", skill: "ui-recording-timeline" },
]);

const BOTH = ["claude-code", "codex"];

const ADDS = /since nobody named one/u;

const NEEDS = "needs a coding agent";

const WARNING = `> WARN! T3 Code ${NEEDS}, and this machine has none. \`devbox up --agents claude,codex\` installs some, and so does the hub's page`;

describe("with no terminal and no saved choice", () => {
  test("it installs no agent and no tool, saves that, says in one line how to add some, and a rerun changes nothing", async () => {
    const m = makeMachine();
    const first = await up(m);
    expect(first.code).toBe(0);
    expect(first.err).toContain("agents      none (default)");
    expect(first.err).toContain("tools       none (default)");
    expect(first.err.split("\n").filter((line) => ADDS.test(line))).toEqual([
      "> NOTE: installs no agent and no tool, since nobody named one. Add some with `devbox up --agents claude,codex --tools node,python,uv`, or pick them on a terminal with `devbox up --agents pick --tools pick`",
    ]);
    expect(AGENTS.filter(({ id }) => existsSync(binOf(m, id)))).toEqual([]);
    expect(saved(m)).toEqual({ agents: [] });
    expect(
      readFileSync(path.join(m.home, ".config/devbox/tools.json"), "utf-8")
    ).toBe('{\n  "tools": []\n}\n');

    const before = m.calls.length;
    const second = await up(m);
    expect(second.err).toContain(
      "No changes. T3 Code answers on http://127.0.0.1:3773"
    );
    expect(second.err).toContain("agents      none (saved)");
    expect(second.err).not.toMatch(ADDS);
    expect(mutations(m, before)).toEqual([]);
  });

  test("an app that needs an agent says so last, until the machine has one", async () => {
    const m = makeMachine();
    const first = await up(m);
    const again = await up(m, "--agents", "none");

    expect(
      [first, again].map(({ err }) => err.trim().split("\n").at(-1))
    ).toEqual([WARNING, WARNING]);

    const { err } = await up(m, "--agents", "codex");

    expect(err).not.toContain(NEEDS);
  });

  test("an agent on PATH that devbox did not choose is one for T3 Code", async () => {
    const m = makeMachine({ binaries: new Set(["npm", "opencode"]) });
    const { err } = await up(m);

    expect(err).not.toContain(NEEDS);
  });

  test("a machine without T3 Code hears of no missing agent", async () => {
    const m = makeMachine();
    const { err } = await up(m, "--apps", "none");

    expect(err).not.toContain(NEEDS);
  });

  test("the NOTE names --data when it is not $HOME", async () => {
    const m = makeMachine();
    const data = path.join(m.base, "persist");
    const r = await up(m, "--data", data);
    expect(r.err).toContain(
      `on a terminal with \`devbox up --data ${data} --agents pick --tools pick\``
    );
  });

  test("a script installer runs with HOME=<data>, detached from any terminal when setsid exists", async () => {
    const m = makeMachine({ binaries: new Set(["npm", "setsid"]) });
    const data = path.join(m.base, "persist");
    await up(m, "--data", data, "--agents", "claude");
    const bash = m.runs.find((run) => run.argv.includes("bash"));
    expect(bash?.argv).toEqual(["setsid", "bash"]);
    expect(bash?.env?.HOME).toBe(data);
    expect(bash?.timeoutMs).toBe(300_000);
    expect(existsSync(path.join(data, ".local/bin/claude"))).toBe(true);
  });
});

describe("--agents", () => {
  test("a list is saved, installs the new agent, restarts T3 once, and the flagless rerun reads it", async () => {
    const m = makeMachine();
    await up(m, "--agents", "claude");
    const before = m.calls.length;
    const startsBefore = starts(m);

    const r = await up(m, "--agents", "claude,devin");
    expect(r.code).toBe(0);
    expect(saved(m)).toEqual({ agents: ["claude", "devin"] });
    expect(r.err).toContain("agents      claude, devin (flag)");
    expect(r.err).toContain("installed Devin. Log in once: devin configure");
    expect(r.err).toContain(
      "started T3 Code, because an agent CLI was installed"
    );
    expect(existsSync(binOf(m, "devin"))).toBe(true);
    expect(existsSync(binOf(m, "codex"))).toBe(false);
    expect(curled(m, "https://cli.devin.ai/install.sh")).toBe(true);
    expect(starts(m)).toBe(startsBefore + 1);
    expect(m.calls.slice(before).filter((c) => c[0] === "<stop>")).toHaveLength(
      1
    );

    const again = m.calls.length;
    const rerun = await up(m);
    expect(rerun.err).toContain("agents      claude, devin (saved)");
    expect(rerun.err).toContain("No changes.");
    expect(rerun.err).not.toContain("NOTE: no terminal");
    expect(mutations(m, again)).toEqual([]);
  });

  test("the order and repeats of the list do not rewrite the file", async () => {
    const m = makeMachine();
    await up(m, "--agents", "codex,claude,codex");
    expect(readFileSync(savedFile(m), "utf-8")).toBe(
      '{\n  "agents": [\n    "claude",\n    "codex"\n  ]\n}\n'
    );
    const before = m.calls.length;
    const r = await up(m, "--agents", "claude,codex");
    expect(r.err).toContain("No changes.");
    expect(mutations(m, before)).toEqual([]);
  });

  test("dropping an agent rewrites the file and removes its CLI, leaves its settings and login, and restarts nothing", async () => {
    const m = makeMachine();
    await up(m, "--agents", "claude,codex,devin");
    const settings = path.join(m.home, ".codex/config.toml");
    mkdirSync(path.dirname(settings), { recursive: true });
    writeFileSync(settings, "model = 'mine'\n");
    const startsBefore = starts(m);

    const r = await up(m, "--agents", "claude,devin", "--remove", "codex");
    expect(r.code).toBe(0);
    expect(saved(m)).toEqual({ agents: ["claude", "devin"] });
    expect(existsSync(binOf(m, "codex"))).toBe(false);
    expect(r.err).toContain(
      `removed Codex from ${m.home}/.local/bin. Its settings and login stay`
    );
    expect(readFileSync(settings, "utf-8")).toBe("model = 'mine'\n");
    expect(starts(m)).toBe(startsBefore);

    const dropped = await up(m, "--remove", "devin");
    expect(existsSync(binOf(m, "devin"))).toBe(false);
    expect(existsSync(binOf(m, "claude"))).toBe(true);
    expect(dropped.err).toContain("removed Devin");

    const rerun = await up(m);
    expect(rerun.err).toContain("No changes.");
  });

  test("an agent npm cannot remove is a failed check, and the next run removes it", async () => {
    const m = makeMachine();
    await up(m, "--agents", "claude,codex");
    m.respond = (argv) =>
      argv[1] === "rm" && argv.at(-1) === "@openai/codex"
        ? { code: 1, stdout: "", stderr: "npm error EBUSY" }
        : undefined;

    const failed = await up(m, "--remove", "codex");
    expect(failed.code).toBe(0);
    expect(failed.err).toContain(
      "Codex is not removed. The next devbox up tries again"
    );
    expect(existsSync(binOf(m, "codex"))).toBe(true);

    m.respond = () => {};

    await up(m);
    expect(existsSync(binOf(m, "codex"))).toBe(false);
  });

  test("an agent a run installed before it failed comes off once dropped", async () => {
    const m = makeMachine({ userBus: true });
    const env = { HOME: m.home, PATH: "/usr/bin:/bin" };
    const drop = ["up", ...withT3(["--agents", "claude"])];
    await devbox(env, drop, { machine: m });

    m.respond = (argv) =>
      argv.includes("restart")
        ? { code: 1, stdout: "", stderr: "Job canceled" }
        : undefined;

    const failed = await devbox(
      env,
      ["up", ...withT3(["--agents", "claude,codex"])],
      { machine: m }
    );

    expect(failed.code).toBe(1);
    expect(existsSync(binOf(m, "codex"))).toBe(true);

    m.respond = () => {};

    await devbox(env, [...drop, "--remove", "codex"], { machine: m });

    expect(existsSync(binOf(m, "codex"))).toBe(false);
  });

  test("an agent on PATH that devbox did not install stays", async () => {
    const m = makeMachine();
    m.binaries.add("opencode");
    await up(m, "--agents", "claude,opencode");
    const r = await up(m, "--remove", "opencode");
    expect(r.code).toBe(0);
    expect(r.err).not.toContain("OpenCode");
    expect(m.binaries.has("opencode")).toBe(true);
  });

  test("an agent the person put in ~/.local/bin before devbox stays once dropped", async () => {
    const m = makeMachine();
    mkdirSync(path.dirname(binOf(m, "claude")), { recursive: true });
    writeFileSync(binOf(m, "claude"), "mine");

    await up(m, "--agents", "claude");
    await up(m, "--remove", "claude");

    expect(readFileSync(binOf(m, "claude"), "utf-8")).toBe("mine");
  });

  test("none manages no agent CLI, saves an empty list, and gives skills no target", async () => {
    const m = makeMachine();
    const r = await up(m, "--agents", "none");
    expect(r.code).toBe(0);
    expect(r.err).toContain("agents      none (flag)");
    expect(saved(m)).toEqual({ agents: [] });
    expect(curled(m, "https://claude.ai/install.sh")).toBe(false);
    expect(m.calls.some((c) => c.includes("@openai/codex@latest"))).toBe(false);

    const ids = await runWith(m, currentAgents(m.home, m.home));
    expect([...ids.value]).toEqual([]);
    expect(skillsAgentsOf(ids.value)).toEqual([]);
    const before = m.calls.length;

    const skills = await runWith(
      m,
      installSkills(m.home, m.home, {}, skillsAgentsOf(ids.value), TWO_SKILLS)
    );

    expect(skills.err).toContain("skills: no chosen agent takes skills");
    expect(m.calls).toHaveLength(before);
  });

  test("an unknown agent exits 2 naming it and the known ones, before any command", async () => {
    const m = makeMachine();
    const r = await up(m, "--agents", "claude,cursor");
    expect(r.code).toBe(2);
    expect(r.err).toContain(
      `Invalid value for flag --agents: "claude,cursor". Expected pick, none, or a comma list of claude, codex, devin, opencode, agy, grok. devbox has no agent "cursor".`
    );
    expect(m.calls).toEqual([]);
    expect(existsSync(savedFile(m))).toBe(false);
  });

  test("an empty item exits 2", async () => {
    const m = makeMachine();
    const r = await up(m, "--agents", "claude,,codex");
    expect(r.code).toBe(2);
    expect(r.err).toContain("One agent name is empty.");
    expect(m.calls).toEqual([]);
  });

  test("pick without a terminal exits 2 and says to name them", async () => {
    const m = makeMachine();
    const r = await up(m, "--agents", "pick");
    expect(r.code).toBe(2);
    expect(r.err).toContain("--agents pick needs a terminal");
    expect(r.err).toContain(
      "name them instead, for example --agents claude,codex"
    );
    expect(m.calls).toEqual([]);
  });

  test("parseAgentsFlag reads pick, none and lists", () => {
    expect(parseAgentsFlag("pick")).toMatchObject({ success: "pick" });
    expect(parseAgentsFlag(" none ")).toMatchObject({
      success: [],
    });
    expect(parseAgentsFlag("opencode, claude")).toMatchObject({
      success: ["claude", "opencode"],
    });
    expect(parseAgentsFlag("claude,pick")._tag).toBe("Failure");
  });
});

describe("the picker", () => {
  test("with no saved choice it ticks nothing, and the answer is saved", async () => {
    const m = makeMachine();
    const r = await upPicking(m, [["Claude Code", "Devin"]]);
    expect(r.code).toBe(0);
    expect(r.asked).toHaveLength(1);
    expect(r.asked[0]?.choices).toEqual([
      { title: "Claude Code", selected: false },
      { title: "Codex", selected: false },
      { title: "Devin", selected: false },
      { title: "OpenCode", selected: false },
      { title: "Antigravity CLI", selected: false },
      { title: "Grok Build", selected: false },
    ]);
    expect(r.err).toContain("agents      claude, devin (picked)");
    expect(saved(m)).toEqual({ agents: ["claude", "devin"] });
    expect(existsSync(binOf(m, "devin"))).toBe(true);
    expect(existsSync(binOf(m, "codex"))).toBe(false);

    const rerun = await upPicking(m, []);
    expect(rerun.asked).toEqual([]);
    expect(rerun.err).toContain("agents      claude, devin (saved)");
    expect(rerun.err).toContain("No changes.");
  });

  test("an empty answer is an answer: it is saved, and the next run does not ask", async () => {
    const m = makeMachine();
    const r = await upPicking(m, [[]]);
    expect(r.code).toBe(0);
    expect(r.err).toContain("agents      none (picked)");
    expect(r.err).not.toContain("no agent and");
    expect(saved(m)).toEqual({ agents: [] });

    const rerun = await upPicking(m, []);
    expect(rerun.asked).toEqual([]);
    expect(rerun.err).toContain("No changes.");
  });

  test("--agents pick asks again with the saved list ticked", async () => {
    const m = makeMachine();
    await up(m, "--agents", "codex,opencode");
    const r = await upPicking(m, [["Codex"]], "--agents", "pick");
    expect(
      r.asked[0]?.choices.filter((c) => c.selected).map((c) => c.title)
    ).toEqual(["Codex", "OpenCode"]);
    expect(saved(m)).toEqual({ agents: ["codex"] });
    expect(r.err).toContain("agents      codex (picked)");
    expect(r.err).toContain("removed OpenCode");
  });
});

describe("the saved file", () => {
  test("what devbox installed is written beside the old list and put in place whole", async () => {
    const m = makeMachine();
    const list = path.join(m.home, ".config/devbox/installed-agents.json");
    const opened = path.join(m.home, "opened.json");
    await up(m, "--agents", "claude,codex");
    const had = readFileSync(list, "utf-8");
    linkSync(list, opened);

    await up(m, "--remove", "codex");
    expect(readFileSync(opened, "utf-8")).toBe(had);
    expect(readJson(AgentsFileSchema, readFileSync(list, "utf-8"))).toEqual({
      agents: ["claude"],
    });
  });

  test("ids this devbox does not know are dropped with a warning", async () => {
    const m = makeMachine();
    mkdirSync(path.join(m.home, ".config/devbox"), { recursive: true });
    writeFileSync(savedFile(m), '{"agents":["claude","aider"]}\n');
    const r = await up(m);
    expect(r.err).toContain("ignoring aider");
    expect(r.err).toContain("agents      claude (saved)");
    expect(existsSync(binOf(m, "codex"))).toBe(false);
  });

  test("a file that does not decode counts as absent, with a warning", async () => {
    const m = makeMachine();
    mkdirSync(path.join(m.home, ".config/devbox"), { recursive: true });
    writeFileSync(savedFile(m), "not json");
    const r = await up(m);
    expect(r.err).toContain('is not {"agents": [...]}, ignoring it');
    expect(r.err).toContain("agents      none (default)");
    expect(saved(m)).toEqual({ agents: [] });
  });

  test("the file lives in --data, next to nothing in $HOME", async () => {
    const m = makeMachine();
    const data = path.join(m.base, "persist");
    await up(m, "--data", data, "--agents", "codex");
    expect(existsSync(path.join(data, ".config/devbox/agents.json"))).toBe(
      true
    );
    expect(existsSync(savedFile(m))).toBe(false);
    const rerun = await up(m, "--data", data);
    expect(rerun.err).toContain("agents      codex (saved)");
  });
});

describe("a failed install", () => {
  test("exits 0, still starts T3, and the next run tries again", async () => {
    const m = makeMachine();
    m.brokenInstallers.add("claude");
    const r = await up(m, "--agents", "claude,codex");
    expect(r.code).toBe(0);
    expect(r.err).toContain(
      "✖ Claude Code did not install. The next devbox up tries again"
    );
    expect(r.err).toContain("claude: install failed");
    expect(r.err).not.toContain("installed Claude Code");
    expect(r.err).toContain("installed Codex");
    expect(r.err).toContain("T3 Code answers on");
    expect(m.processes).toHaveLength(1);

    m.brokenInstallers.clear();
    const retry = await up(m);
    expect(retry.err).toContain("installed Claude Code");
    expect(existsSync(binOf(m, "claude"))).toBe(true);
  });

  test("an agent already on PATH is present, so nothing installs", async () => {
    const m = makeMachine({ binaries: new Set(["npm", "claude", "codex"]) });
    const r = await up(m);
    expect(r.code).toBe(0);
    expect(curled(m, "https://claude.ai/install.sh")).toBe(false);
    expect(m.calls.some((c) => c.includes("@openai/codex@latest"))).toBe(false);
  });
});

describe("skills follow the choice", () => {
  test("the --agent names come from the chosen agents that take skills", () => {
    expect(skillsAgentsOf(normalize(["opencode", "claude", "devin"]))).toEqual([
      "claude-code",
      "devin",
      "opencode",
    ]);
    expect(
      skillsAddArgs({ repo: "mattpocock/skills", skills: ["grilling"] }, [
        "claude-code",
        "devin",
      ]).slice(-3)
    ).toEqual(["--agent", "claude-code", "devin"]);
  });

  test("a new agent gets the skills for itself alone, and one that reads the same folder has them", async () => {
    const m = makeMachine();
    const npx = () => m.calls.filter((c) => c[0] === "npx");

    const install = async (agents: readonly string[]) =>
      await runWith(m, installSkills(m.home, m.home, {}, agents, TWO_SKILLS));

    await install(["claude-code"]);
    expect(npx()).toHaveLength(2);

    await install(["claude-code"]);
    expect(npx()).toHaveLength(2);

    await install(BOTH);
    expect(npx()).toHaveLength(4);
    expect(npx().at(-1)?.slice(-2)).toEqual(["--agent", "codex"]);

    await install([...BOTH, "devin"]);
    expect(npx()).toHaveLength(4);
  });
});

describe("devbox serve keeps the chosen agents current", () => {
  test("npm agents reinstall @latest, Claude and Devin are left alone, and skills get the targets", async () => {
    const m = makeMachine();
    mkdirSync(path.join(m.home, ".config/devbox"), { recursive: true });
    writeFileSync(
      savedFile(m),
      '{"agents":["claude","codex","devin","opencode"]}\n'
    );
    writeFileSync(
      path.join(m.home, ".config/devbox/skills.json"),
      '{"skills":["grilling"]}\n'
    );
    mkdirSync(path.join(m.home, ".local/bin"), { recursive: true });

    for (const bin of ["claude", "codex", "devin"]) {
      writeFileSync(path.join(m.home, ".local/bin", bin), "");
    }

    const { err } = await runWith(
      m,
      Effect.flatMap(serving(m), (config) => postStart(config, m.home))
    );

    const prefix = path.join(m.home, ".local");
    expect(m.calls).toContainEqual([
      "npm",
      "install",
      "-g",
      "--prefix",
      prefix,
      "@openai/codex@latest",
    ]);
    expect(m.calls.some((c) => c[0] === "devin")).toBe(false);
    expect(m.calls.some((c) => c.includes("opencode-ai@latest"))).toBe(false);
    expect(m.calls.some((c) => c[0] === "claude")).toBe(false);
    expect(err).toContain("agents: Codex is current");
    expect(err).toContain(
      "agents: OpenCode is chosen but not installed, run `devbox up`"
    );
    expect(m.calls.find((c) => c[0] === "npx")?.slice(-5)).toEqual([
      "--agent",
      "claude-code",
      "codex",
      "devin",
      "opencode",
    ]);
  });

  test("with no saved file and no machine set up there is no agent to update, and it never asks", async () => {
    const m = makeMachine();
    const ids = await runWith(m, currentAgents(m.home, m.home));
    expect([...ids.value]).toEqual([]);
  });

  test("gh joins the mise line only when it is not on PATH", async () => {
    const withGh = makeMachine({ binaries: new Set(["npm", "gh"]) });
    const without = makeMachine();

    await Promise.all(
      [withGh, without].map(async (m) => {
        mkdirSync(path.join(m.home, ".local/bin"), { recursive: true });
        writeFileSync(path.join(m.home, ".local/bin/mise"), "");
        await runWith(
          m,
          Effect.flatMap(serving(m), (config) => postStart(config, m.home))
        );
      })
    );

    expect(miseAdded(without)).toContain("gh@latest");
    expect(miseAdded(withGh)).not.toContain("gh@latest");
  });

  test("cafe comes from the bun in --data, and is skipped when there is none", async () => {
    const withBun = makeMachine();
    const without = makeMachine();
    const bun = path.join(withBun.home, ".bun/bin/bun");
    mkdirSync(path.dirname(bun), { recursive: true });
    writeFileSync(bun, "");

    const [, skipped] = await Promise.all(
      [withBun, without].map(
        async (m) =>
          await runWith(
            m,
            Effect.flatMap(serving(m), (config) => postStart(config, m.home))
          )
      )
    );

    expect(cafeAdd(withBun)?.argv).toEqual([
      bun,
      "add",
      "-g",
      "@gitcafe/cli@latest",
    ]);
    expect(cafeAdd(withBun)?.env?.BUN_INSTALL).toBe(
      path.join(withBun.home, ".bun")
    );
    expect(cafeAdd(without)).toBeUndefined();
    expect(skipped?.err).toContain("cafe skipped");
  });
});

describe("the docs", () => {
  const page = readFileSync(
    path.join(import.meta.dir, "..", "..", "..", "docs", "agents.md"),
    "utf-8"
  );

  test.each(AGENTS.map((agent) => [agent.id, agent.login]))(
    "lists the agent %s and how to log in with `%s`",
    (id, login) => {
      expect(page).toContain(`\`${id}\``);
      expect(page).toContain(`\`${login}\``);
    }
  );
});
