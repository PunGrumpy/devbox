import { describe, expect, test } from "bun:test";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";

import { MAX_OTHER_TOOLS_CHARS } from "@devbox/machine/tool-id.ts";

import { dataOf, recordUp, write } from "./support/files.ts";
import { makeMachine } from "./support/host.ts";
import type { FakeMachine } from "./support/host.ts";
import { devbox } from "./support/run.ts";
import { answerOf } from "./support/spoke.ts";

const setUp = () => {
  const m = makeMachine({ userBus: true });
  recordUp(m);

  return m;
};

const installs = (m: FakeMachine, name: string) =>
  path.join(dataOf(m), ".local/share/mise/installs", name);

const miseGlobal = (m: FakeMachine, tools: readonly string[]) => {
  const config = path.join(m.home, ".config/mise/config.toml");
  mkdirSync(path.dirname(config), { recursive: true });
  const lines = tools.map((name) => `${name} = "latest"\n`);
  writeFileSync(config, `[tools]\n${lines.join("")}`);
};

describe("what a spoke reports installed", () => {
  test("an agent whose binary is in <data>/.local/bin or on the PATH, and none other", async () => {
    const m = setUp();
    write(path.join(dataOf(m), ".local/bin/claude"));
    m.binaries.add("opencode");

    const answer = await answerOf(m);

    expect(answer.installed?.agents).toEqual(["claude", "opencode"]);
  });

  test("a tool mise's global config names and has a version of under <data>, and not one tools.json names that mise does not have", async () => {
    const m = setUp();
    write(path.join(dataOf(m), ".config/devbox/tools.json"));
    writeFileSync(
      path.join(dataOf(m), ".config/devbox/tools.json"),
      JSON.stringify({ tools: ["node", "go"] })
    );
    miseGlobal(m, ["go", "node"]);
    mkdirSync(path.join(installs(m, "go"), "1.27.4"), { recursive: true });
    mkdirSync(installs(m, "node"), { recursive: true });

    const answer = await answerOf(m);

    expect(answer.chosen?.tools).toEqual(["node", "go"]);
    expect(answer.installed?.tools).toEqual(["go"]);
  });

  test("a version one project's .mise.toml asked for is not installed, since outside that project the tool is not there", async () => {
    const m = setUp();
    miseGlobal(m, ["go"]);
    mkdirSync(path.join(installs(m, "go"), "1.27.4"), { recursive: true });
    mkdirSync(path.join(installs(m, "python"), "3.11.9"), { recursive: true });

    const answer = await answerOf(m);

    expect(answer.installed?.tools).toEqual(["go"]);
  });

  test("a tool named in mise's conf.d counts, since mise reads those files as global too", async () => {
    const m = setUp();
    const confD = path.join(m.home, ".config/mise/conf.d/extra.toml");
    mkdirSync(path.dirname(confD), { recursive: true });
    writeFileSync(confD, '[tools]\nuv = "latest"\n');
    mkdirSync(path.join(installs(m, "uv"), "0.9.1"), { recursive: true });

    const answer = await answerOf(m);

    expect(answer.installed?.tools).toEqual(["uv"]);
  });

  test("a tool the user declares in conf.d counts with no version yet, since it is theirs to install and devbox leaves it", async () => {
    const m = setUp();
    miseGlobal(m, ["go"]);
    const confD = path.join(m.home, ".config/mise/conf.d/ops.toml");
    mkdirSync(path.dirname(confD), { recursive: true });
    writeFileSync(confD, '[tools]\nuv = "0.5.0"\n');

    const answer = await answerOf(m);

    expect(answer.installed?.tools).toEqual(["uv"]);
  });

  test("a tool outside devbox's own list counts, also one the person put in mise's files, by a name a hub can send back", async () => {
    const m = setUp();
    miseGlobal(m, ["ripgrep", "gh", "starship", '"llama.cpp"', '"npm:cowsay"']);
    const confD = path.join(m.home, ".config/mise/conf.d/ops.toml");
    mkdirSync(path.dirname(confD), { recursive: true });
    writeFileSync(confD, '[tools]\njq = "1.7"\n"aqua:some/tool" = "1"\n');

    for (const name of ["ripgrep", "gh", "starship", "llama-cpp"]) {
      mkdirSync(path.join(installs(m, name), "1.0.0"), { recursive: true });
    }

    const answer = await answerOf(m);

    expect(answer.chosen).toMatchObject({ tools: [], anyTool: true });
    expect(answer.installed?.tools).toEqual(["jq", "llama.cpp", "ripgrep"]);
  });

  test("where there are more tools than a report has room for, none of the chosen ones is left out", async () => {
    const m = setUp();
    const own = Array.from({ length: 300 }, (_, i) => `a-tool-${1000 + i}`);
    miseGlobal(m, [...own, "ripgrep", "zoxide"]);
    write(path.join(dataOf(m), ".config/devbox/tools.json"));
    writeFileSync(
      path.join(dataOf(m), ".config/devbox/tools.json"),
      JSON.stringify({ tools: ["ripgrep", "zoxide"] })
    );

    for (const name of [...own, "ripgrep", "zoxide"]) {
      mkdirSync(path.join(installs(m, name), "1.0.0"), { recursive: true });
    }

    const answer = await answerOf(m);
    const tools = answer.installed?.tools ?? [];

    expect(tools.slice(-2)).toEqual(["ripgrep", "zoxide"]);
    expect(tools.join(",").length).toBeLessThanOrEqual(MAX_OTHER_TOOLS_CHARS);
    expect(tools.length).toBeGreaterThan(80);
  });

  test("a machine with nothing installed reports empty lists, not nothing", async () => {
    const answer = await answerOf(setUp());

    expect(answer.installed).toEqual({ agents: [], tools: [] });
  });

  test("a machine set up with --no-setup judges no tools, since a run the hub starts installs none there", async () => {
    const m = makeMachine({ userBus: true });
    write(path.join(dataOf(m), ".local/bin/mise"));

    const up = await devbox(
      { HOME: m.home, PATH: "/usr/bin:/bin" },
      [
        "up",
        "--data",
        dataOf(m),
        "--agents",
        "codex",
        "--apps",
        "none",
        "--tools",
        "go,rust",
        "--no-setup",
      ],
      { machine: m }
    );

    expect(up.code).toBe(0);
    expect(m.mise.size).toBe(0);
    const answer = await answerOf(m);
    expect(answer.chosen?.tools).toEqual(["go", "rust"]);
    expect(answer.installed).toEqual({ agents: ["codex"], tools: null });
  });

  test("what devbox up installed is reported, and an agent whose binary is removed since is not", async () => {
    const m = makeMachine({ userBus: true });
    write(path.join(dataOf(m), ".local/bin/mise"));

    const up = await devbox(
      { HOME: m.home, PATH: "/usr/bin:/bin" },
      [
        "up",
        "--data",
        dataOf(m),
        "--agents",
        "codex",
        "--apps",
        "none",
        "--tools",
        "node",
      ],
      { machine: m }
    );

    expect(up.code).toBe(0);
    const after = await answerOf(m);
    expect(after.installed).toEqual({ agents: ["codex"], tools: ["node"] });

    rmSync(path.join(dataOf(m), ".local/bin/codex"));

    const removed = await answerOf(m);
    expect(removed.installed).toEqual({ agents: [], tools: ["node"] });
  });
});
