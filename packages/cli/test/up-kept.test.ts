import { describe, expect, test } from "bun:test";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  statSync,
  symlinkSync,
} from "node:fs";
import path from "node:path";

import { pathsOf } from "@devbox/machine/config.ts";
import { currentTools } from "@devbox/machine/had.ts";
import { setupMarker } from "@devbox/machine/setting-up.ts";
import { toolsOnDisk } from "@devbox/machine/tools.ts";
import { constUndefined, constVoid } from "effect/Function";

import { recordFile, recordUp, write } from "./support/files.ts";
import { makeMachine } from "./support/host.ts";
import type { FakeMachine } from "./support/host.ts";
import { devbox, runWith } from "./support/run.ts";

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

const SERVE = { pid: 4021, argv: ["bun", "devbox", "serve"] };

const npmUpdatesCodex = (m: FakeMachine) => {
  const codex = launcher(m.home, "codex");
  rmSync(codex, { force: true });
  m.processes.push(SERVE);
  write(setupMarker(m.home), JSON.stringify(SERVE));

  m.respond = (argv) => {
    if (argv[0] === "git" && !existsSync(codex)) {
      write(codex, "npm put it back");
    }
  };
};

const codexRemovals = (m: FakeMachine) =>
  m.calls.filter(
    (argv) => argv.includes("rm") && argv.includes("@openai/codex")
  );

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
      `NOTE: ${KEPT} This machine had no saved list of agents or tools to go by, so this run kept Claude Code, Codex, Go and Rust and saved that. \`devbox up --remove claude\` takes Claude Code off`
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

describe("an agent whose command is not there when devbox up looks", () => {
  test.each(["", '{"agents":["claude","codex"]}'])(
    "stays while npm updates it, and its installed list says %p",
    async (installed) => {
      const m = leftByAnOlderDevbox({
        files: installed === "" ? {} : { "installed-agents.json": installed },
      });

      npmUpdatesCodex(m);
      const { code, err } = await up(m);

      expect(code).toBe(0);
      expect(err).toContain("agents      claude, codex (kept)");
      expect(codexRemovals(m)).toEqual([]);
      expect(nowIn(m.home, "agents")).toBe('{"agents":["claude","codex"]}');
      expect(hasAll(m)).toBe(true);
    }
  );

  test("comes back where devbox noted it, and the run says how to take it off", async () => {
    const m = leftByAnOlderDevbox({
      agents: ["claude"],
      files: { "installed-agents.json": '{"agents":["claude","codex"]}' },
    });

    const { err } = await up(m);

    expect(err).toContain(
      "this run kept Claude Code, Codex, Go and Rust and saved that. Codex was not there, and this run installs it again. `devbox up --remove codex` takes Codex off"
    );
    expect(hasAll(m)).toBe(true);

    const second = await up(m, "--remove", "codex");

    expect(second.code).toBe(0);
    expect(existsSync(launcher(m.home, "codex"))).toBe(false);

    const third = await up(m);

    expect(third.err).toContain("No changes.");
    expect(existsSync(launcher(m.home, "codex"))).toBe(false);
  });

  test("is not taken off by a run that did not know it was there, nor by the next one", async () => {
    const m = leftByAnOlderDevbox({
      files: {
        "agents.json": '{"agents":["claude"]}',
        "installed-agents.json": '{"agents":["claude","codex"]}',
      },
    });

    npmUpdatesCodex(m);
    const { code, err } = await up(m);

    expect(code).toBe(0);
    expect(err).toContain(
      "Codex came onto this machine while this run was going, so it stays"
    );

    m.respond = constUndefined;
    await up(m);

    expect(codexRemovals(m)).toEqual([]);
    expect(existsSync(launcher(m.home, "codex"))).toBe(true);
  });
});

const withLogs = (...file: readonly string[]) => {
  const m = makeMachine({
    userBus: true,
    binaries: new Set(["claude", "codex", "npm"]),
  });

  const data = path.join(m.base, "volume");
  write(path.join(data, ".devbox-logs", ...file));

  return { m, data };
};

const servesUntilTheFirstLook = (m: FakeMachine, last: () => void) => {
  write(setupMarker(m.home), JSON.stringify(SERVE));
  let isServing = true;

  Object.defineProperty(m, "processes", {
    get: () => {
      if (isServing) {
        isServing = false;
        last();
      }

      return [];
    },
    set: constVoid,
  });
};

describe("another process that ends between two looks at the machine", () => {
  test("has put an agent's command back, so it stays chosen", async () => {
    const m = leftByAnOlderDevbox({ agents: ["claude"] });

    servesUntilTheFirstLook(m, () => {
      write(launcher(m.home, "codex"), "npm put it back");
    });

    const { code, err } = await up(m);

    expect(code).toBe(0);
    expect(err).toContain("agents      claude, codex (kept)");
    expect(nowIn(m.home, "agents")).toBe('{"agents":["claude","codex"]}');
  });

  test("has named a tool that it could not install, so it stays chosen", async () => {
    const m = leftByAnOlderDevbox({ tools: ["go"] });

    servesUntilTheFirstLook(m, () => {
      write(
        path.join(m.home, ".config/mise/config.toml"),
        '[tools]\ngo = "latest"\nrust = "latest"\n'
      );
    });

    const had = await runWith(m, currentTools(m.home, m.home));

    expect(had.value.join(",")).toBe("go,rust");
  });
});

describe("a list that leaves out an agent that is not there", () => {
  test("asks nothing after a first run that failed", async () => {
    const m = makeMachine({
      userBus: true,
      binaries: new Set(["npm", "gh", "zsh"]),
    });

    m.respond = (argv) =>
      argv[1] === "view" ? { code: 1, stderr: "", stdout: "" } : undefined;

    const failed = await up(m, "--agents", "claude,codex", "--apps", "t3");
    m.respond = constUndefined;

    expect(failed.code).toBe(1);
    expect(existsSync(launcher(m.home, "codex"))).toBe(false);

    const { code, err } = await up(m, "--agents", "claude", "--apps", "t3");

    expect(code).toBe(0);
    expect(err).not.toContain("left out");
    expect(nowIn(m.home, "agents")).toBe('{"agents":["claude"]}');
    expect(existsSync(launcher(m.home, "codex"))).toBe(false);
  });

  test("still asks while another process sets the machine up", async () => {
    const m = leftByAnOlderDevbox({
      files: { "installed-agents.json": '{"agents":["claude","codex"]}' },
    });

    npmUpdatesCodex(m);
    const { code, err } = await up(m, "--agents", "claude");

    expect(code).toBe(2);
    expect(err).toContain("--agents left out what this machine has: Codex");
  });

  test("does not take it off when it comes back, as nobody was asked", async () => {
    const m = leftByAnOlderDevbox({
      files: {
        "agents.json": '{"agents":["claude","codex"]}',
        "installed-agents.json": '{"agents":["claude","codex"]}',
      },
    });

    npmUpdatesCodex(m);
    m.processes = [];
    const { code, err } = await up(m, "--agents", "claude");

    expect(code).toBe(0);
    expect(err).toContain("Codex came onto this machine while this run");
    expect(codexRemovals(m)).toEqual([]);
    expect(existsSync(launcher(m.home, "codex"))).toBe(true);
  });
});

describe("what a run says of the lists it kept", () => {
  test("is not that it saved them when it stops before that", async () => {
    const m = leftByAnOlderDevbox();
    const { code, err } = await up(m, "--tools", "none");

    expect(code).toBe(2);
    expect(err).not.toContain("saved that");
    expect(existsSync(configOf(m.home, "agents.json"))).toBe(false);
  });

  test.each([
    ["agents.json", '{"agents":["claude","codex"]}', "tools", "Go and Rust"],
    [
      "tools.json",
      '{"tools":["go","rust"]}',
      "agents",
      "Claude Code and Codex",
    ],
  ])("names the list that %s does not hold", async (file, text, list, kept) => {
    const m = leftByAnOlderDevbox({ files: { [file]: text } });
    const { err } = await up(m);

    expect(err).toContain(
      `This machine had no saved list of ${list} to go by, so this run kept ${kept} and saved that`
    );
  });
});

describe("--remove of an agent that is not devbox's", () => {
  const files = {
    "agents.json": '{"agents":["claude","opencode"]}',
    "installed-agents.json": '{"agents":["claude"]}',
    "tools.json": '{"tools":["go","rust"]}',
  };

  test("says that it stays, and how to take it off by hand", async () => {
    const m = leftByAnOlderDevbox({ agents: ["claude", "opencode"], files });
    const { code, err } = await up(m, "--remove", "opencode");

    expect(code).toBe(0);
    expect(err).toContain(
      `OpenCode is not devbox's to take off, so it stays. \`rm ${launcher(m.home, "opencode")}\` takes it off`
    );
    expect(existsSync(launcher(m.home, "opencode"))).toBe(true);
    expect(nowIn(m.home, "agents")).toBe('{"agents":["claude"]}');

    const second = await up(m);

    expect(second.err).toContain("No changes.");
    expect(second.err).not.toContain("OpenCode");
  });

  test("names npm for one that npm put there", async () => {
    const m = leftByAnOlderDevbox({ agents: ["claude", "opencode"], files });
    const own = path.join(m.home, ".local");
    write(path.join(own, "lib/node_modules/opencode-ai/package.json"), "{}");
    const { err } = await up(m, "--remove", "opencode");

    expect(err).toContain(
      `\`npm rm -g --prefix ${own} opencode-ai\` takes it off`
    );
  });

  test("says nothing of one that came off", async () => {
    const m = leftByAnOlderDevbox({
      files: { "installed-agents.json": '{"agents":["claude","codex"]}' },
    });

    const { err } = await up(m, "--remove", "codex");

    expect(err).toContain("removed Codex");
    expect(err).not.toContain("so it stays");
  });
});

describe("a logs folder on a machine where devbox up never ran", () => {
  test("brings no agent, though the image has two", async () => {
    const { m, data } = withLogs("start.log");
    const { code, err } = await up(m, "--data", data, "--apps", "t3");

    expect(code).toBe(0);
    expect(err).toContain("agents      none (default)");
    expect(err).toContain("installs no agent and no tool");
    expect(nowIn(data, "agents")).toBe('{"agents":[]}');
    expect(existsSync(launcher(data, "claude"))).toBe(false);

    const second = await up(m);

    expect(second.err).toContain("No changes.");
  });

  test("still lets a person on a terminal pick", async () => {
    const { m, data } = withLogs("runs", "one", "log");

    const { asked } = await devbox(
      { HOME: m.home, PATH: "/usr/bin:/bin" },
      ["up", "--data", data],
      { machine: m, pick: [["Claude Code"], []] }
    );

    expect(asked).not.toEqual([]);
    expect(nowIn(data, "agents")).toBe('{"agents":["claude"]}');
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
    const { err } = await up(m, "--data", data);

    expect(err).toContain("kept Claude Code, Codex, Go and Rust and saved");
    expect(err).not.toContain("not there");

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
      write(pathsOf(data).t3Package, '{"version":"0.0.0"}');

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

  test("keeps Rust where the data is mounted at a new path beside a new home", async () => {
    const m = makeMachine({ userBus: true, binaries: new Set(["npm"]) });
    const data = path.join(m.base, "new-mount");
    const rust = path.join(installsOf(data, "rust"), "1.0.0");
    write(launcher(data, "mise"));
    write(launcher(data, "claude"));
    write(pathsOf(data).t3Package, '{"version":"0.0.0"}');
    mkdirSync(path.join(installsOf(data, "go"), "1.0.0"), { recursive: true });
    mkdirSync(path.dirname(rust), { recursive: true });
    symlinkSync(path.join(m.base, "old-mount/.cargo/bin"), rust);
    const { code, err } = await up(m, "--data", data);

    expect(code).toBe(0);
    expect(err).toContain("tools       go, rust (kept)");
    expect(nowIn(data, "tools")).toBe('{"tools":["go","rust"]}');
    expect(statSync(rust).isDirectory()).toBe(true);

    const second = await up(m);

    expect(second.err).toContain("No changes.");
  });

  test("does not call Rust installed where its version leads nowhere", async () => {
    const m = leftByAnOlderDevbox({ tools: ["go", "rust"] });
    const rust = path.join(installsOf(m.home, "rust"), "1.0.0");
    rmSync(rust, { recursive: true });
    symlinkSync(path.join(m.base, "old-mount/.cargo/bin"), rust);
    const before = await runWith(m, toolsOnDisk(m.home, m.home));
    const { code } = await up(m);
    const after = await runWith(m, toolsOnDisk(m.home, m.home));

    expect(code).toBe(0);
    expect(before.value.join(",")).toBe("go");
    expect(after.value.join(",")).toBe("go,rust");
  });

  test.each([
    ["go", "latest", () => "./1.0.0"],
    ["rust", "1.0.0", (data: string) => path.join(data, ".cargo/bin")],
  ])(
    "does not bring %s back where a person deleted its version",
    async (tool, link, to) => {
      const m = makeMachine({ userBus: true, binaries: new Set(["npm"]) });
      const data = path.join(m.base, "volume");
      write(launcher(data, "mise"));
      write(pathsOf(data).t3Package, '{"version":"0.0.0"}');
      mkdirSync(installsOf(data, tool), { recursive: true });
      symlinkSync(to(data), path.join(installsOf(data, tool), link));
      const { err } = await up(m, "--data", data);

      expect(err).toContain("tools       none (kept)");
    }
  );

  test("is the home, where it is a link to it", async () => {
    const m = makeMachine({
      userBus: true,
      binaries: new Set(["npm", "claude", "codex"]),
    });

    const data = path.join(m.base, "link");
    symlinkSync(m.home, data);
    write(pathsOf(m.home).t3Package, '{"version":"0.0.0"}');
    const { code, err } = await up(m, "--data", data);

    expect(code).toBe(0);
    expect(err).toContain("agents      none (default)");
    expect(nowIn(m.home, "agents")).toBe('{"agents":[]}');
  });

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
