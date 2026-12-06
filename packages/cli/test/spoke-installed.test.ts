import { describe, expect, test } from "bun:test";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";

import { SpokeAnswer } from "@devbox/machine/vitals.ts";
import { Effect, Schema } from "effect";

import { freePort } from "../src/machine/proxy.ts";
import { makeMachine } from "./support/host.ts";
import type { FakeMachine } from "./support/host.ts";
import { devbox, poll, start } from "./support/run.ts";

const dataOf = (m: FakeMachine) => path.join(m.base, "data");

const setUp = () => {
  const m = makeMachine({ userBus: true });
  const record = path.join(m.home, ".config/devbox/machine.json");
  mkdirSync(path.dirname(record), { recursive: true });
  writeFileSync(
    record,
    JSON.stringify({
      name: "edge-7",
      port: 3773,
      data: dataOf(m),
      baseDir: path.join(dataOf(m), ".t3"),
      t3: path.join(dataOf(m), ".local/bin/t3"),
      up: ["--data", dataOf(m)],
    })
  );

  return m;
};

const put = (file: string) => {
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, "");
};

const installs = (m: FakeMachine, name: string) =>
  path.join(dataOf(m), ".local/share/mise/installs", name);

const miseGlobal = (m: FakeMachine, tools: readonly string[]) => {
  const config = path.join(m.home, ".config/mise/config.toml");
  mkdirSync(path.dirname(config), { recursive: true });
  const lines = tools.map((name) => `${name} = "latest"\n`);
  writeFileSync(config, `[tools]\n${lines.join("")}`);
};

const answerOf = async (m: FakeMachine) => {
  const port = await Effect.runPromise(freePort);

  const spoke = start({ HOME: m.home }, ["spoke", "--port", String(port)], {
    machine: m,
  });

  try {
    await poll(
      () => (spoke.err().includes("spoke:") ? true : undefined),
      100,
      20
    );
    const response = await fetch(`http://127.0.0.1:${port}/api/spoke`);

    return Schema.decodeUnknownSync(SpokeAnswer)(await response.text());
  } finally {
    await spoke.stop();
  }
};

describe("what a spoke reports installed", () => {
  test("an agent whose binary is in <data>/.local/bin or on the PATH, and none other", async () => {
    const m = setUp();
    put(path.join(dataOf(m), ".local/bin/claude"));
    m.binaries.add("opencode");

    const answer = await answerOf(m);

    expect(answer.installed?.agents).toEqual(["claude", "opencode"]);
  });

  test("a tool mise's global config names and has a version of under <data>, and not one tools.json names that mise does not have", async () => {
    const m = setUp();
    put(path.join(dataOf(m), ".config/devbox/tools.json"));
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

  test("a machine with nothing installed reports empty lists, not nothing", async () => {
    const answer = await answerOf(setUp());

    expect(answer.installed).toEqual({ agents: [], tools: [] });
  });

  test("a machine set up with --no-setup judges no tools, since a run the hub starts installs none there", async () => {
    const m = makeMachine({ userBus: true });
    put(path.join(dataOf(m), ".local/bin/mise"));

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
    put(path.join(dataOf(m), ".local/bin/mise"));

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
