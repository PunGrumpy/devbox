import { describe, expect, test } from "bun:test";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";

import { serveConfig } from "@devbox/machine/config.ts";
import { absolutePath } from "@devbox/machine/paths.ts";
import { TOOLS } from "@devbox/machine/tool-list.ts";
import { Effect, Option, Schema } from "effect";

import { postStart } from "../src/machine/setup.ts";
import { recordedUp } from "./support/files.ts";
import { makeMachine } from "./support/host.ts";
import type { FakeMachine } from "./support/host.ts";
import { readJson } from "./support/json.ts";
import { NOT_NAMES } from "./support/not-tools.ts";
import { devbox, runWith, withT3 } from "./support/run.ts";

const TOOL_LIST = TOOLS.map((tool) => tool.id).join(", ");

const ToolsFile = Schema.Struct({ tools: Schema.Array(Schema.String) });

const withMise = (overrides: Partial<FakeMachine> = {}) => {
  const m = makeMachine({ userBus: true, ...overrides });
  mkdirSync(path.join(m.home, ".local/bin"), { recursive: true });
  writeFileSync(path.join(m.home, ".local/bin/mise"), "");

  return m;
};

const up = async (
  m: FakeMachine,
  args: readonly string[],
  pick?: readonly (readonly string[])[]
) =>
  await devbox(
    { HOME: m.home, PATH: "/usr/bin:/bin" },
    ["up", "--agents", "none", ...withT3(args)],
    { machine: m, pick }
  );

const withShimsOnPath = (overrides: Partial<FakeMachine> = {}) => {
  const m = withMise(overrides);
  const shims = path.join(m.home, ".local/share/mise/shims");
  mkdirSync(shims, { recursive: true });
  writeFileSync(path.join(shims, "npm"), "");
  m.env.PATH = `${shims}:/usr/bin:/bin`;

  return m;
};

const upWith = async (m: FakeMachine, args: readonly string[]) =>
  await devbox(
    { HOME: m.home, PATH: m.env.PATH ?? "" },
    ["up", ...withT3(args)],
    {
      machine: m,
    }
  );

const toolsFile = (m: FakeMachine) =>
  path.join(m.home, ".config/devbox/tools.json");

const savedTools = (m: FakeMachine) =>
  readJson(ToolsFile, readFileSync(toolsFile(m), "utf-8")).tools;

const saveTools = (m: FakeMachine, tools: readonly string[]) => {
  mkdirSync(path.dirname(toolsFile(m)), { recursive: true });
  writeFileSync(toolsFile(m), JSON.stringify({ tools }));
};

const installs = (m: FakeMachine, name: string) =>
  path.join(m.home, ".local/share/mise/installs", name);

const miseUses = (m: FakeMachine, from = 0) =>
  m.calls
    .slice(from)
    .filter((argv) => argv[0]?.endsWith("/mise") === true && argv[1] === "use");

describe("devbox up --tools", () => {
  test("with no flag and nothing saved it installs no tool, saves that and asks nothing, even on a terminal", async () => {
    const m = withMise();
    const r = await up(m, [], []);
    expect(r.code).toBe(0);
    expect(r.asked).toEqual([]);
    expect([...m.mise].toSorted()).toEqual(["gh@latest", "starship@latest"]);
    expect(savedTools(m)).toEqual([]);
    expect(r.err).toContain("tools       none (default)");
    expect(r.err).toContain("tools: starship and gh ready");
    expect(r.err).toContain(
      "NOTE: installs no tool, since nobody named one. Add some with `devbox up --tools node,python,uv`, or pick them on a terminal with `devbox up --tools pick`"
    );
  });

  test("a list installs those tools with starship and saves them, and the recorded flags leave --tools out", async () => {
    const m = withMise({ binaries: new Set(["npm", "gh"]) });
    const r = await up(m, ["--tools", "uv,node"]);
    expect(r.code).toBe(0);
    expect([...m.mise].toSorted()).toEqual([
      "node@lts",
      "starship@latest",
      "uv@latest",
    ]);
    expect(r.err).toContain("node, uv (flag)");
    expect(r.err).toContain("tools: Node.js, uv and starship ready");
    expect(savedTools(m)).toEqual(["node", "uv"]);
    expect(recordedUp(m).some((arg) => arg.startsWith("--tools"))).toBe(false);
  });

  test("a list can choose Deno and kubectl", async () => {
    const m = withMise({ binaries: new Set(["npm", "gh"]) });
    const r = await up(m, ["--tools", "deno,kubectl"]);
    expect(r.code).toBe(0);
    expect([...m.mise].toSorted()).toEqual([
      "deno@latest",
      "kubectl@latest",
      "starship@latest",
    ]);
    expect(savedTools(m)).toEqual(["deno", "kubectl"]);
  });

  test("none still installs starship, which the shell's prompt needs", async () => {
    const m = withMise({ binaries: new Set(["npm", "gh"]) });
    const r = await up(m, ["--tools", "none"]);
    expect(r.code).toBe(0);
    expect([...m.mise]).toEqual(["starship@latest"]);
    expect(r.err).toContain("tools: starship ready");
    expect(savedTools(m)).toEqual([]);
  });

  test("a later run reads the saved tools and changes nothing", async () => {
    const m = withMise();
    await up(m, ["--tools", "python"]);
    const before = m.calls.length;
    const again = await up(m, []);
    expect(again.code).toBe(0);
    expect(again.err).toContain("python (saved)");
    expect(again.err).toContain("No changes.");
    expect(miseUses(m, before)).toEqual([]);
  });

  test("serve's setup installs the saved tools, and none when none are saved", async () => {
    const saved = withMise();
    const fresh = withMise();
    saveTools(saved, ["python"]);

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

    expect(saved.mise.has("python@latest")).toBe(true);
    expect(saved.mise.has("go@latest")).toBe(false);
    expect([...fresh.mise].toSorted()).toEqual([
      "gh@latest",
      "starship@latest",
    ]);
  });

  test("a tool added while T3 keeps running is installed now, not at T3's next start", async () => {
    const m = withMise();
    await up(m, ["--tools", "node"]);
    m.mise.clear();

    const added = await up(m, ["--tools", "node,python"]);
    expect(added.code).toBe(0);
    expect(added.err).not.toContain("started T3 Code");
    expect(m.mise.has("python@latest")).toBe(true);
    expect(added.err).not.toContain("No changes.");

    const before = m.calls.length;
    const again = await up(m, []);
    expect(again.err).toContain("No changes.");
    expect(miseUses(m, before)).toEqual([]);
  });

  test("starship, which mise failed to install once, is installed by the next run", async () => {
    const m = withMise({ binaries: new Set(["npm", "gh"]) });
    m.respond = (argv) =>
      argv.at(-1) === "starship@latest"
        ? { code: 1, stdout: "", stderr: "mise: connection reset" }
        : undefined;

    await up(m, ["--tools", "go"]);
    expect([...m.mise]).toEqual(["go@latest"]);
    m.respond = () => {};

    const r = await up(m, ["--tools", "go"]);
    expect(r.err).toContain("tools: Go and starship ready");
    expect(m.mise.has("starship@latest")).toBe(true);

    const again = await up(m, ["--tools", "go"]);
    expect(again.err).toContain("No changes.");
  });

  test("a tool mise no longer has is installed again, though an earlier run installed it", async () => {
    const m = withMise();
    await up(m, ["--tools", "node,go"]);
    rmSync(installs(m, "node"), { recursive: true });

    const before = m.calls.length;
    const again = await up(m, []);
    expect(again.err).not.toContain("No changes.");
    expect(miseUses(m, before)).not.toEqual([]);
    expect(existsSync(installs(m, "node"))).toBe(true);
  });

  test("a version one project asked mise for is not installed: up installs it for the user, and mise's global config names it", async () => {
    const m = withMise();
    await up(m, ["--tools", "go"]);
    mkdirSync(path.join(installs(m, "python"), "3.11.9"), { recursive: true });

    const before = m.calls.length;
    const added = await up(m, ["--tools", "go,python"]);
    expect(added.err).not.toContain("No changes.");
    expect(miseUses(m, before)).not.toEqual([]);
    expect(
      readFileSync(path.join(m.home, ".config/mise/config.toml"), "utf-8")
    ).toContain('python = "latest"');

    const settled = await up(m, []);
    expect(settled.err).toContain("No changes.");
  });

  test("a version mise keeps as a link to a directory elsewhere counts as installed, a dangling one does not", async () => {
    const m = withMise();
    await up(m, ["--tools", "rust", "--no-setup"]);
    const cargo = path.join(m.home, ".cargo", "bin");
    mkdirSync(cargo, { recursive: true });
    mkdirSync(installs(m, "rust"), { recursive: true });
    symlinkSync(
      path.join(m.home, "gone"),
      path.join(installs(m, "rust"), "1.0")
    );

    const before = m.calls.length;
    await up(m, ["--setup"]);
    expect(miseUses(m, before)).not.toEqual([]);

    rmSync(installs(m, "rust"), { recursive: true });
    mkdirSync(installs(m, "rust"), { recursive: true });
    symlinkSync(cargo, path.join(installs(m, "rust"), "1.100.1"));

    const linked = m.calls.length;
    const settled = await up(m, []);
    expect(settled.err).toContain("No changes.");
    expect(miseUses(m, linked)).toEqual([]);
  });

  test("unticked, a tool comes off with mise, and the run after changes nothing", async () => {
    const m = withMise();
    await up(m, ["--tools", "go,rust"]);
    expect(existsSync(installs(m, "go"))).toBe(true);

    const r = await up(m, ["--tools", "rust", "--remove", "go"]);
    expect(r.code).toBe(0);
    expect(r.err).toContain("removed Go with mise");
    expect(existsSync(installs(m, "go"))).toBe(false);
    expect(existsSync(installs(m, "rust"))).toBe(true);
    expect(
      readFileSync(path.join(m.home, ".config/mise/config.toml"), "utf-8")
    ).not.toContain("go =");

    const again = await up(m, []);
    expect(again.err).toContain("No changes.");
  });

  test("a tool a run installed before it was killed comes off once dropped", async () => {
    const m = withMise();
    await up(m, ["--tools", "none"]);

    m.respond = (argv) => {
      if (argv.includes("starship@latest")) {
        throw new Error("killed");
      }
    };

    await up(m, ["--tools", "go"]).catch(() => null);

    expect(existsSync(installs(m, "go"))).toBe(true);

    m.respond = () => {};

    await up(m, ["--tools", "none", "--remove", "go"]);

    expect(existsSync(installs(m, "go"))).toBe(false);
  });

  test("a removal mise refuses is a failed check, and the next run finishes it", async () => {
    const m = withMise();
    await up(m, ["--tools", "go,rust"]);
    m.respond = (argv) =>
      argv[1] === "unuse"
        ? { code: 1, stdout: "", stderr: "mise: locked" }
        : undefined;

    const failed = await up(m, ["--tools", "rust", "--remove", "go"]);
    expect(failed.code).toBe(0);
    expect(failed.err).toContain(
      "Go is not removed. The next devbox up tries again"
    );
    expect(failed.err).toContain("mise: locked");
    expect(existsSync(installs(m, "go"))).toBe(true);

    m.respond = () => {};

    const retried = await up(m, []);
    expect(retried.err).toContain("removed Go with mise");
    expect(existsSync(installs(m, "go"))).toBe(false);
  });

  test("Node.js stays while a chosen app runs on it, and comes off once none does", async () => {
    const m = withMise();
    await up(m, ["--tools", "node", "--apps", "board"]);
    expect(existsSync(installs(m, "node"))).toBe(true);

    const kept = await up(m, [
      "--tools",
      "none",
      "--apps",
      "board",
      "--remove",
      "node",
    ]);

    expect(kept.code).toBe(0);
    expect(kept.err).toContain(
      "kept Node.js, no longer chosen: Board runs on it"
    );
    expect(existsSync(installs(m, "node"))).toBe(true);

    const r = await up(m, ["--remove", "board"]);
    expect(r.err).toContain("removed Node.js with mise");
    expect(existsSync(installs(m, "node"))).toBe(false);
  });

  test("Node.js from mise stays while the only npm on PATH is mise's own shim", async () => {
    const m = withShimsOnPath({ binaries: new Set() });
    await upWith(m, ["--agents", "codex", "--tools", "node"]);
    expect(existsSync(installs(m, "node"))).toBe(true);

    const r = await upWith(m, [
      "--agents",
      "codex",
      "--tools",
      "none",
      "--remove",
      "node",
    ]);

    expect(r.code).toBe(0);
    expect(r.err).toContain(
      "kept Node.js, no longer chosen: devbox installs T3 Code and the agents with its npm"
    );
    expect(r.err).not.toContain("removed Node.js");
    expect(existsSync(installs(m, "node"))).toBe(true);
  });

  test("Node.js from mise comes off when an npm outside mise is on PATH", async () => {
    const m = withShimsOnPath();
    await upWith(m, ["--agents", "codex", "--tools", "node"]);
    expect(existsSync(installs(m, "node"))).toBe(true);

    const r = await upWith(m, [
      "--agents",
      "codex",
      "--tools",
      "none",
      "--remove",
      "node",
    ]);

    expect(r.code).toBe(0);
    expect(r.err).toContain("removed Node.js with mise");
    expect(existsSync(installs(m, "node"))).toBe(false);
  });

  test("--no-setup removes no tool", async () => {
    const m = withMise();
    await up(m, ["--tools", "go,rust"]);

    const r = await up(m, [
      "--tools",
      "none",
      "--no-setup",
      "--remove",
      "go,rust",
    ]);

    expect(r.code).toBe(0);
    expect(existsSync(installs(m, "go"))).toBe(true);
  });

  test("on a machine set up for the first time there is nothing to drop", async () => {
    const m = withMise();
    const r = await up(m, ["--tools", "node"]);
    expect(r.code).toBe(0);
    expect(r.err).not.toContain("no longer chosen");
  });

  test("pick asks once, with nothing ticked when nothing is saved, and saves the answer", async () => {
    const m = withMise();
    const r = await up(m, ["--tools", "pick"], [["Node.js", "Go"]]);
    expect(r.code).toBe(0);
    expect(r.asked).toEqual([
      {
        question: "Which languages and tools should mise install?",
        choices: [
          { title: "Node.js", selected: false },
          { title: "Python", selected: false },
          { title: "uv", selected: false },
          { title: "Go", selected: false },
          { title: "Rust", selected: false },
          { title: "Deno", selected: false },
          { title: "pnpm", selected: false },
          { title: "Java", selected: false },
          { title: "Zig", selected: false },
          { title: "Terraform", selected: false },
          { title: "kubectl", selected: false },
        ],
      },
    ]);
    expect(savedTools(m)).toEqual(["node", "go"]);
  });

  test("pick without a terminal says to name them", async () => {
    const m = withMise();
    const r = await up(m, ["--tools", "pick"]);
    expect(r.code).not.toBe(0);
    expect(r.err).toContain("--tools pick needs a terminal");
    expect(r.err).toContain("--tools node,python,uv");
  });

  test("--help names every tool the flag takes", async () => {
    const m = withMise();
    const r = await up(m, ["--help"]);
    expect(r.code).toBe(0);
    expect(r.out).toContain(`pick, none, or a comma list of ${TOOL_LIST}`);
    expect(m.calls).toEqual([]);
  });

  test("a word that is no name of a tool is refused before anything runs", async () => {
    const m = withMise();
    const r = await up(m, ["--tools", "node,npm:cowsay"]);
    expect(r.code).not.toBe(0);
    expect(r.err).toContain(
      `Invalid value for flag --tools: "node,npm:cowsay". Expected pick, none, or a comma list of ${TOOL_LIST}, or another name mise has.`
    );
    expect(m.calls).toEqual([]);
  });

  test("--no-setup saves the choice and installs nothing", async () => {
    const m = withMise();
    const r = await up(m, ["--tools", "node", "--no-setup"]);
    expect(r.code).toBe(0);
    expect(m.mise.size).toBe(0);
    expect(savedTools(m)).toEqual(["node"]);
  });

  test("after --no-setup, a run with --setup installs what was saved", async () => {
    const m = withMise();
    await up(m, ["--tools", "node", "--no-setup"]);
    const r = await up(m, ["--setup"]);
    expect(r.code).toBe(0);
    expect([...m.mise]).toContain("node@lts");
    const third = await up(m, []);
    expect(third.err).toContain("No changes.");
  });

  test("a mise that fails is no change, and the next run tries again", async () => {
    const m = withMise();
    await up(m, ["--tools", "none"]);
    m.brokenInstallers.add("mise");
    const failed = await up(m, ["--tools", "node"]);
    expect(failed.code).toBe(0);
    expect(failed.out + failed.err).toContain("tools: mise failed");
    expect(m.mise.has("node@lts")).toBe(false);

    m.brokenInstallers.delete("mise");
    const again = await up(m, []);
    expect([...m.mise]).toContain("node@lts");
    expect(again.err).not.toContain("No changes.");
    const settled = await up(m, []);
    expect(settled.err).toContain("No changes.");
  });
});

const OWN_CONFIG = '[tools]\nuv = "0.5.0"\nbun = "1.1.0"\n';

const miseDir = (m: FakeMachine) => path.join(m.home, ".config/mise");

const userConfig = (m: FakeMachine) => path.join(miseDir(m), "conf.d/ops.toml");

const keepOwnConfig = (m: FakeMachine, installed = true) => {
  mkdirSync(path.dirname(userConfig(m)), { recursive: true });
  writeFileSync(userConfig(m), OWN_CONFIG);

  if (installed) {
    mkdirSync(path.join(installs(m, "uv"), "0.5.0"), { recursive: true });
  }
};

describe("devbox up beside the user's own mise config in conf.d", () => {
  test("the other tools install, the user's file stays as it was, and one line says uv is theirs", async () => {
    const m = withMise();
    await up(m, ["--tools", "node,go,rust"]);
    keepOwnConfig(m);

    const r = await up(m, ["--tools", "node,python,uv,go,rust"]);
    expect(r.code).toBe(0);
    expect(r.out + r.err).not.toContain("mise failed");
    expect(existsSync(installs(m, "python"))).toBe(true);
    expect(readFileSync(userConfig(m), "utf-8")).toBe(OWN_CONFIG);
    expect(
      readFileSync(path.join(miseDir(m), "config.toml"), "utf-8")
    ).not.toContain("uv =");

    const mentions = (r.out + r.err)
      .split("\n")
      .filter((line) => line.includes("ops.toml"));

    expect(mentions).toHaveLength(1);
    expect(mentions[0]).toContain("uv");

    const again = await up(m, []);
    expect(again.err).toContain("No changes.");
  });

  test("a tool only the user's file declares counts as there, so the run after changes nothing", async () => {
    const m = withMise();
    keepOwnConfig(m, false);

    const first = await up(m, ["--tools", "uv"]);
    expect(first.code).toBe(0);
    expect(first.out + first.err).not.toContain("mise failed");
    expect(m.mise.has("uv@latest")).toBe(false);
    expect(m.mise.has("starship@latest")).toBe(true);

    const calls = m.calls.length;
    const again = await up(m, []);
    expect(again.err).toContain("No changes.");
    expect(miseUses(m, calls)).toEqual([]);
  });

  test("unticked, a tool the user's file declares stays in that file and on disk", async () => {
    const m = withMise();
    keepOwnConfig(m);
    await up(m, ["--tools", "go,uv"]);

    const r = await up(m, ["--tools", "go", "--remove", "uv"]);
    expect(r.code).toBe(0);
    expect(r.err).not.toContain("removed uv");
    expect(readFileSync(userConfig(m), "utf-8")).toBe(OWN_CONFIG);
    expect(existsSync(installs(m, "uv"))).toBe(true);
  });

  test("a tool devbox declared comes off its own file and leaves the user's alone", async () => {
    const m = withMise();
    await up(m, ["--tools", "go,rust"]);
    keepOwnConfig(m);

    const r = await up(m, ["--tools", "rust", "--remove", "go"]);
    expect(r.err).toContain("removed Go with mise");
    expect(existsSync(installs(m, "go"))).toBe(false);
    expect(readFileSync(userConfig(m), "utf-8")).toBe(OWN_CONFIG);
  });

  test("a tool mise cannot install does not stop the others", async () => {
    const m = withMise({ binaries: new Set(["npm", "gh"]) });
    m.respond = (argv) =>
      argv[1] === "use" && argv.includes("python@latest")
        ? { code: 1, stdout: "", stderr: "mise: no versions found" }
        : undefined;

    const r = await up(m, ["--tools", "python,go"]);
    expect(r.code).toBe(0);
    expect(r.out + r.err).toContain("mise failed to install Python");
    expect(existsSync(installs(m, "go"))).toBe(true);
    expect(m.mise.has("starship@latest")).toBe(true);
  });
});

const miseConfig = (m: FakeMachine) =>
  readFileSync(path.join(miseDir(m), "config.toml"), "utf-8");

describe("devbox up --tools with a tool outside devbox's own list", () => {
  test("it installs the newest, beside the eleven at their tested version, and saves both", async () => {
    const m = withMise();
    const r = await up(m, ["--tools", "ripgrep,node,llama.cpp"]);
    expect(r.err).toContain("Node.js, llama.cpp, ripgrep, starship and gh");
    expect(r.code).toBe(0);
    expect(savedTools(m)).toEqual(["node", "llama.cpp", "ripgrep"]);
    expect(m.mise.has("ripgrep@latest")).toBe(true);
    expect(m.mise.has("node@lts")).toBe(true);
    expect(miseConfig(m)).toContain('ripgrep = "latest"');

    const again = await up(m, []);
    expect(again.err).toContain("node, llama.cpp, ripgrep (saved)");
    expect(again.err).toContain("No changes.");
  });

  test("mise may run no plugin for one, and installs the eleven as before", async () => {
    const m = withMise();
    await up(m, ["--tools", "node,jq"]);

    const plugins = (spec: string) =>
      m.runs.find(({ argv }) => argv[1] === "use" && argv.includes(spec))?.env
        ?.MISE_DISABLE_BACKENDS;

    expect(plugins("jq@latest")).toBe("asdf,vfox");
    expect(plugins("node@lts")).toBeUndefined();
  });

  test("one that a plugin installs first comes the next way mise has", async () => {
    const m = withMise();
    const r = await up(m, ["--tools", "node,neovim"]);
    expect(r.code).toBe(0);
    expect(savedTools(m)).toEqual(["node", "neovim"]);

    expect(
      m.runs.find(({ argv }) => argv.includes("neovim@latest"))?.env
        ?.MISE_DISABLE_BACKENDS
    ).toBe("asdf,vfox");
  });

  test.each(NOT_NAMES)("%p is refused before anything runs", async (word) => {
    const m = withMise();
    const r = await up(m, [`--tools=node,${word}`]);
    expect(r.code).not.toBe(0);
    expect(m.calls).toEqual([]);
  });

  test.each(NOT_NAMES.filter((word) => !word.includes("/")))(
    "--remove refuses %p before anything runs",
    async (word) => {
      const m = withMise();
      const r = await up(m, [`--remove=${word}`]);
      expect(r.code).not.toBe(0);
      expect(m.calls).toEqual([]);
    }
  );

  test.each([
    ["nosuch", "mise knows no tool named nosuch"],
    ["rg", "mise's name for rg is ripgrep"],
    ["ag", "mise installs ag only with a plugin, which devbox does not run"],
  ])("%s, which mise does not take, changes nothing", async (word, says) => {
    const m = withMise();
    await up(m, ["--tools", "node"]);
    const config = miseConfig(m);
    const r = await up(m, ["--tools", `node,jq,${word}`]);
    expect(r.code).not.toBe(0);
    expect(r.err).toContain(says);
    expect(r.err).toContain("Nothing was changed");
    expect(savedTools(m)).toEqual(["node"]);
    expect(miseConfig(m)).toBe(config);
    expect(m.mise.has("jq@latest")).toBe(false);
  });

  test("a tool chosen before stays when mise no longer knows it", async () => {
    const m = withMise();
    await up(m, ["--tools", "jq"]);
    m.miseRegistry = "[]";
    const r = await up(m, ["--tools", "jq,node"]);
    expect(r.code).toBe(0);
    expect(savedTools(m)).toEqual(["node", "jq"]);
  });

  test("a mise too old to say what it knows is no yes", async () => {
    const m = withMise();
    m.miseRegistry = "error: unexpected argument";
    const r = await up(m, ["--tools", "jq"]);
    expect(r.code).not.toBe(0);
    expect(r.err).toContain("does not say which tools it knows");
    expect(existsSync(toolsFile(m))).toBe(false);
  });

  test("without mise and without a network the run changes nothing", async () => {
    const m = makeMachine({ userBus: true });
    m.respond = (argv) =>
      argv.includes("https://mise.run")
        ? { code: 6, stdout: "", stderr: "" }
        : undefined;

    const r = await up(m, ["--tools", "jq"]);
    expect(r.code).not.toBe(0);
    expect(r.err).toContain("cannot download mise");
    expect(existsSync(toolsFile(m))).toBe(false);
  });

  test("--remove takes one off that devbox put here, and knows none it did not", async () => {
    const m = withMise();
    await up(m, ["--tools", "jq,llama.cpp"]);

    const none = await up(m, ["--remove", "ripgrep"]);
    expect(none.code).not.toBe(0);
    expect(none.err).toContain("--remove names ripgrep");

    const r = await up(m, ["--remove", "llama.cpp"]);
    expect(r.code).toBe(0);
    expect(r.err).toContain("removed llama.cpp with mise");
    expect(savedTools(m)).toEqual(["jq"]);
    expect(miseConfig(m)).not.toContain("llama");
    expect(existsSync(installs(m, "jq"))).toBe(true);
  });

  test("one the person's own file declares stays there", async () => {
    const m = withMise();
    mkdirSync(path.dirname(userConfig(m)), { recursive: true });
    writeFileSync(userConfig(m), '[tools]\njq = "1.7"\n');
    await up(m, ["--tools", "jq"]);
    expect(m.mise.has("jq@latest")).toBe(false);

    const r = await up(m, ["--remove", "jq"]);
    expect(r.code).toBe(0);
    expect(r.err).toContain("kept jq, no longer chosen");
    expect(readFileSync(userConfig(m), "utf-8")).toContain("jq");
  });

  test("pick on a terminal lists the ones the machine has, so it takes none off by leaving it out", async () => {
    const m = withMise();
    await up(m, ["--tools", "jq"]);
    const r = await up(m, ["--tools", "pick"], [["Go", "jq"]]);
    expect(r.asked[0]?.choices.at(-1)).toEqual({ title: "jq", selected: true });
    expect(savedTools(m)).toEqual(["go", "jq"]);
  });

  test("a saved list keeps the words that may be tools and warns of the rest", async () => {
    const m = withMise();
    saveTools(m, ["node", "jq", "npm:cowsay", "claude"]);
    const r = await up(m, []);
    expect(r.err).toContain("ignoring npm:cowsay, claude");
    expect(r.err).toContain("node, jq (saved)");
  });

  test("a list past its bound is refused, and a saved one loses what is over it", async () => {
    const m = withMise();
    const many = Array.from({ length: 200 }, (_, i) => `tool-${1000 + i}`);
    const r = await up(m, ["--tools", many.join(",")]);
    expect(r.code).not.toBe(0);
    expect(r.err).toContain("Expected fewer tools");
    expect(m.calls).toEqual([]);

    saveTools(m, ["node", ...many]);
    const saved = await up(m, []);
    expect(saved.err).toContain("names more tools than a machine takes");
    expect(m.mise.has("node@lts")).toBe(true);
    expect(m.mise.has("tool-1000@latest")).toBe(true);
    expect(m.mise.has("tool-1199@latest")).toBe(false);
  });
});
