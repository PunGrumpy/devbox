import { describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, readFileSync, symlinkSync } from "node:fs";
import path from "node:path";

import { recordFile, recordUp, write } from "./support/files.ts";
import { makeMachine } from "./support/host.ts";
import type { FakeMachine } from "./support/host.ts";
import { devbox } from "./support/run.ts";

const up = async (m: FakeMachine, ...args: readonly string[]) =>
  await devbox({ HOME: m.home, PATH: "/usr/bin:/bin" }, ["up", ...args], {
    machine: m,
  });

const configOf = (data: string, name: string) =>
  path.join(data, ".config/devbox", name);

const launcher = (data: string, bin: string) =>
  path.join(data, ".local/bin", bin);

const installsOf = (data: string, tool: string) =>
  path.join(data, ".local/share/mise/installs", tool);

const nowIn = (data: string, name: "agents" | "tools") =>
  readFileSync(configOf(data, `${name}.json`), "utf-8").replaceAll(/\s/gu, "");

interface Left {
  readonly agents?: readonly string[];
  readonly tools?: readonly string[];
  readonly files?: Readonly<Record<string, string>>;
  readonly ran?: boolean;
}

const leftByAnOlderDevbox = ({
  agents = ["claude", "codex"],
  files = {},
  ran = true,
  tools = ["go", "rust"],
}: Left = {}) => {
  const m = makeMachine({
    userBus: true,
    binaries: new Set(["npm", "gh", "zsh"]),
  });

  write(launcher(m.home, "mise"));

  for (const bin of agents) {
    write(launcher(m.home, bin), "from before");
  }

  const named = tools.map((tool) => `${tool} = "latest"\n`);

  write(
    path.join(m.home, ".config/mise/config.toml"),
    `[tools]\n${named.join("")}`
  );

  for (const tool of tools) {
    mkdirSync(path.join(installsOf(m.home, tool), "1.0.0"), {
      recursive: true,
    });
  }

  for (const [name, text] of Object.entries(files)) {
    write(configOf(m.home, name), text);
  }

  if (ran) {
    write(recordFile(m), JSON.stringify({ data: m.home, up: [] }));
  }

  return m;
};

const hasAll = (m: FakeMachine) =>
  [
    ...["claude", "codex"].map((bin) => launcher(m.home, bin)),
    ...["go", "rust"].map((tool) => installsOf(m.home, tool)),
  ].every((file) => existsSync(file));

const KEPT = "devbox installs only the agents and tools you name now.";

describe("a machine whose choice was never saved", () => {
  test("keeps what devbox once gave it, says so once and saves it, and the next run changes nothing", async () => {
    const m = leftByAnOlderDevbox();
    const first = await up(m);

    expect(first.code).toBe(0);
    expect(first.err).toContain("agents      claude, codex (kept)");
    expect(first.err).toContain("tools       go, rust (kept)");
    expect(first.err).toContain(
      `NOTE: ${KEPT} This machine had no saved choice of its own, so this run kept Claude Code, Codex, Go and Rust and saved that. \`devbox up --remove claude\` takes Claude Code off`
    );
    expect(first.err).not.toContain("installed ");
    expect(first.err).not.toContain("since nobody named one");
    expect(hasAll(m)).toBe(true);
    expect(nowIn(m.home, "agents")).toBe('{"agents":["claude","codex"]}');
    expect(nowIn(m.home, "tools")).toBe('{"tools":["go","rust"]}');

    const second = await up(m);

    expect(second.err).toContain("agents      claude, codex (saved)");
    expect(second.err).toContain("No changes.");
    expect(second.err).not.toContain(KEPT);
    expect(hasAll(m)).toBe(true);
  });

  test("is not asked on a terminal what it has", async () => {
    const m = leftByAnOlderDevbox();

    const { asked } = await devbox(
      { HOME: m.home, PATH: "/usr/bin:/bin" },
      ["up"],
      { machine: m, pick: [] }
    );

    expect(asked).toEqual([]);
    expect(hasAll(m)).toBe(true);
  });

  test("gets back nothing a person took off by hand", async () => {
    const m = leftByAnOlderDevbox({ agents: ["claude"], tools: ["rust"] });
    const { err } = await up(m);

    expect(err).toContain("kept Claude Code and Rust and saved that");
    expect(existsSync(launcher(m.home, "codex"))).toBe(false);
    expect(existsSync(installsOf(m.home, "go"))).toBe(false);
  });

  test("keeps the person's own Claude Code chosen, and it stays theirs", async () => {
    const m = leftByAnOlderDevbox({
      files: { "installed-agents.json": '{"agents":["codex"]}' },
    });

    await up(m);

    expect(nowIn(m.home, "agents")).toBe('{"agents":["claude","codex"]}');

    const { code } = await up(m, "--remove", "claude");

    expect(code).toBe(0);
    expect(nowIn(m.home, "agents")).toBe('{"agents":["codex"]}');
    expect(existsSync(launcher(m.home, "claude"))).toBe(true);
  });

  test("keeps what its installed lists name, also where no run was recorded", async () => {
    const m = leftByAnOlderDevbox({
      agents: ["claude", "opencode"],
      files: {
        "installed-agents.json": '{"agents":["opencode"]}',
        "installed-tools.json": '{"tools":["node"]}',
      },
      ran: false,
      tools: ["node", "go"],
    });

    const { err } = await up(m);

    expect(err).toContain("agents      opencode (kept)");
    expect(err).toContain("tools       node (kept)");
    expect(existsSync(launcher(m.home, "claude"))).toBe(true);
    expect(existsSync(installsOf(m.home, "go"))).toBe(true);
  });

  test("keeps the rest when --remove names one, and takes that one off", async () => {
    const m = leftByAnOlderDevbox({
      files: {
        "installed-agents.json": '{"agents":["claude","codex"]}',
        "installed-tools.json": '{"tools":["go","rust"]}',
      },
    });

    await up(m, "--remove", "codex,go");

    expect(nowIn(m.home, "agents")).toBe('{"agents":["claude"]}');
    expect(nowIn(m.home, "tools")).toBe('{"tools":["rust"]}');
    expect(existsSync(launcher(m.home, "codex"))).toBe(false);
    expect(existsSync(installsOf(m.home, "go"))).toBe(false);
    expect(existsSync(installsOf(m.home, "rust"))).toBe(true);
  });

  test("stops where a list leaves out what it has, with nobody to ask", async () => {
    const m = leftByAnOlderDevbox();
    const { code } = await up(m, "--agents", "none", "--tools", "none");

    expect(code).not.toBe(0);
    expect(hasAll(m)).toBe(true);
    expect(existsSync(configOf(m.home, "agents.json"))).toBe(false);
  });

  test("keeps its tools through a run with --no-setup", async () => {
    const m = leftByAnOlderDevbox();
    await up(m, "--no-setup");

    expect(hasAll(m)).toBe(true);
    expect(nowIn(m.home, "tools")).toBe('{"tools":["go","rust"]}');
  });
});

describe("a saved list that cannot be read", () => {
  test("is no word to take everything off: the machine keeps what it has, and a good list takes its place", async () => {
    const m = leftByAnOlderDevbox({
      files: {
        "agents.json": "not json",
        "installed-agents.json": '{"agents":["claude","codex"]}',
        "installed-tools.json": '{"tools":["go","rust"]}',
        "tools.json": "",
      },
    });

    const { err } = await up(m);

    expect(err).toContain('is not {"agents": [...]}, ignoring it');
    expect(hasAll(m)).toBe(true);
    expect(nowIn(m.home, "agents")).toBe('{"agents":["claude","codex"]}');
    expect(nowIn(m.home, "tools")).toBe('{"tools":["go","rust"]}');

    const second = await up(m);

    expect(second.err).toContain("No changes.");
  });
});

describe("a machine whose --data is another directory", () => {
  test("takes what it kept along to a new one", async () => {
    const m = leftByAnOlderDevbox();
    const data = path.join(m.base, "volume");
    write(launcher(data, "mise"));
    await up(m, "--data", data);

    expect(nowIn(data, "agents")).toBe('{"agents":["claude","codex"]}');
    expect(nowIn(data, "tools")).toBe('{"tools":["go","rust"]}');
    expect(existsSync(launcher(data, "claude"))).toBe(true);
    expect(existsSync(installsOf(data, "go"))).toBe(true);
    expect(hasAll(m)).toBe(true);
  });

  test.each(["", '{"agents":["claude"],"tools":["go"]}'])(
    "keeps what is there when a rebuild made the home a new one, and its installed lists say %p",
    async (installed) => {
      const m = makeMachine({
        userBus: true,
        binaries: new Set(["codex", "npm"]),
      });

      const data = path.join(m.base, "volume");
      write(launcher(data, "mise"));
      write(launcher(data, "claude"));
      mkdirSync(path.join(data, ".devbox-logs"));

      for (const tool of ["go", "rust"]) {
        mkdirSync(path.join(installsOf(data, tool), "1.0.0"), {
          recursive: true,
        });
      }

      if (installed !== "") {
        write(configOf(data, "installed-agents.json"), installed);
        write(configOf(data, "installed-tools.json"), installed);
      }

      const { err } = await up(m, "--data", data);

      expect(err).toContain("agents      claude, codex (kept)");
      expect(err).toContain("tools       go, rust (kept)");
      expect(
        readFileSync(path.join(m.home, ".config/mise/config.toml"), "utf-8")
      ).toMatch(/go = .*\nrust = /u);

      const second = await up(m);

      expect(second.err).toContain("No changes.");
    }
  );

  test("gets an agent back whose launcher leads nowhere, since somebody moved the directory", async () => {
    const m = makeMachine({ userBus: true });
    const data = path.join(m.base, "data");
    mkdirSync(path.dirname(launcher(data, "claude")), { recursive: true });
    symlinkSync(path.join(m.base, "gone/claude"), launcher(data, "claude"));
    recordUp(m);

    const { err } = await up(m, "--data", data);

    expect(err).toContain("agents      claude (kept)");
    expect(existsSync(launcher(data, "claude"))).toBe(true);
    expect(existsSync(launcher(data, "codex"))).toBe(false);
  });
});

test("a saved choice of nothing stays nothing, whatever is on the machine", async () => {
  const m = leftByAnOlderDevbox({
    files: { "agents.json": '{"agents":[]}', "tools.json": '{"tools":[]}' },
  });

  const { err } = await up(m);

  expect(err).toContain("agents      none (saved)");
  expect(err).not.toContain(KEPT);
  expect(nowIn(m.home, "agents")).toBe('{"agents":[]}');
});
