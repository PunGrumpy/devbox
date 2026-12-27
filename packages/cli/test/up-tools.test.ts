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
import { makeMachine } from "./support/host.ts";
import type { FakeMachine } from "./support/host.ts";
import { readJson } from "./support/json.ts";
import { devbox, runWith, withT3 } from "./support/run.ts";

const TOOL_LIST = TOOLS.map((tool) => tool.id).join(", ");

const ToolsFile = Schema.Struct({ tools: Schema.Array(Schema.String) });

const MachineRecord = Schema.Struct({ up: Schema.Array(Schema.String) });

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

const recordedUp = (m: FakeMachine) =>
  readJson(
    MachineRecord,
    readFileSync(path.join(m.home, ".config/devbox/machine.json"), "utf-8")
  ).up;

const installs = (m: FakeMachine, name: string) =>
  path.join(m.home, ".local/share/mise/installs", name);

const miseUses = (m: FakeMachine, from = 0) =>
  m.calls
    .slice(from)
    .filter((argv) => argv[0]?.endsWith("/mise") === true && argv[1] === "use");

describe("devbox up --tools", () => {
  test("with no flag and nothing saved it installs Go and Rust, saves nothing and asks nothing, even on a terminal", async () => {
    const m = withMise();
    const r = await up(m, [], []);
    expect(r.code).toBe(0);
    expect(r.asked).toEqual([]);
    expect([...m.mise].toSorted()).toEqual([
      "gh@latest",
      "go@latest",
      "rust@latest",
      "starship@latest",
    ]);
    expect(existsSync(toolsFile(m))).toBe(false);
    expect(r.err).toContain("go, rust (default)");
    expect(r.err).toContain("tools: Go, Rust, starship and gh ready");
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

  test("serve's setup installs the saved tools, and the defaults when none are saved", async () => {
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
    expect(fresh.mise.has("go@latest")).toBe(true);
    expect(fresh.mise.has("rust@latest")).toBe(true);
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
    await up(m, []);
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
    await up(m, []);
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
    await up(m, []);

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

  test("pick asks once, with the defaults ticked when nothing is saved, and saves the answer", async () => {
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
          { title: "Go", selected: true },
          { title: "Rust", selected: true },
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

  test("an unknown tool is refused before anything runs", async () => {
    const m = withMise();
    const r = await up(m, ["--tools", "node,unknown"]);
    expect(r.code).not.toBe(0);
    expect(r.err).toContain(
      `Invalid value for flag --tools: "node,unknown". Expected pick, none, or a comma list of ${TOOL_LIST}. devbox has no tool "unknown".`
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
