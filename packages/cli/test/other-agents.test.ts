import { describe, expect, test } from "bun:test";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

import { MOST_AGENTS } from "@devbox/daemon/agents/here.ts";
import { psProcessOf } from "@devbox/daemon/agents/table.ts";
import { AGENTS } from "@devbox/machine/agent-list.ts";
import type { Schema } from "effect";

import {
  agentOn,
  agentsOn,
  claudeFile,
  machineRunning,
  othersOn,
  running,
  SESSION_AT,
  writeSession,
} from "./support/agents.ts";
import { write } from "./support/files.ts";
import { makeMachine } from "./support/host.ts";
import type { FakeMachine } from "./support/host.ts";
import { writeT3 } from "./support/t3.ts";

const CLAUDE = { pid: 700, name: "claude", folder: "/srv/work/billing" };

const withSession = (
  over: Readonly<Record<string, Schema.Json>> = {},
  dir?: string
) => {
  const m = machineRunning(CLAUDE);
  writeSession(m, CLAUDE.pid, over, dir);

  return m;
};

describe("a Claude Code session", () => {
  test("is told as Claude Code tells it", async () => {
    const m = withSession({ status: "waiting", waitingFor: "input needed" });

    const others = await othersOn(m);
    const id = others?.agents[0]?.id ?? "";

    expect(id).toMatch(/^[0-9a-f]{12}$/u);
    expect(others).toEqual({
      agents: [
        {
          id,
          account: null,
          agent: "claude",
          app: "terminal",
          place: null,
          project: "billing",
          status: "waiting",
          title: "Fix the invoice totals",
          updatedAt: "2026-12-28T09:00:00.000Z",
        },
      ],
      counts: { waiting: 1 },
    });
  });

  const STATUSES = [
    ["waiting", "waiting"],
    ["busy", "running"],
    ["idle", "idle"],
    ["a word from a later Claude Code", "unknown"],
    [null, "unknown"],
  ] as const;

  test.each(STATUSES)("whose file says %p is %s", async (status, expected) => {
    const agent = await agentOn(withSession({ status }));

    expect(agent?.status).toBe(expected);
  });

  test("keeps its id from one reading to the next", async () => {
    const m = withSession({ status: "busy" });
    const before = await agentOn(m);

    writeSession(m, CLAUDE.pid, { status: "waiting", sessionId: "another" });

    const agent = await agentOn(m);

    expect(agent?.id).toBe(before?.id ?? "");
  });

  test("that was killed is gone, though its file is still there", async () => {
    const m = machineRunning({ pid: 1, name: "systemd" });
    writeSession(m, 700, { status: "busy" });

    expect(await othersOn(m)).toEqual({ agents: [], counts: {} });
  });

  test("whose pid another program has now is gone", async () => {
    const m = machineRunning({ pid: 700, name: "make", start: 9000 });
    writeSession(m, 700, { status: "busy" });

    expect(await agentsOn(m)).toEqual([]);
  });

  test("whose pid another Claude Code has now says nothing for it", async () => {
    const m = machineRunning({ ...CLAUDE, start: 9000 });
    writeSession(m, 700, { status: "waiting" });

    expect(await agentOn(m)).toMatchObject({ status: "unknown", title: null });
  });

  test("that ended and waits for its parent to notice is gone", async () => {
    const m = machineRunning(CLAUDE);
    const stat = path.join(m.base, "proc/700/stat");
    const alive = readFileSync(stat, "utf-8");
    writeFileSync(stat, alive.replace(" S ", " Z "));

    expect(await agentsOn(m)).toEqual([]);
  });

  test("runs from an account's own home, which names the account", async () => {
    const m = withSession({}, ".claude-work");

    const agent = await agentOn(m);

    expect(agent?.account).toBe("work");
  });

  test("runs from an account T3 Code knows, which gives its id", async () => {
    const m = withSession({}, ".agent-accounts/claude_acme");

    writeT3(path.join(m.home, ".t3"), {
      settings: {
        providerInstances: {
          claude_acme: {
            driver: "claudeAgent",
            displayName: "Acme",
            enabled: true,
            config: { homePath: "~/.agent-accounts/claude_acme" },
          },
        },
      },
    });

    expect(await agentOn(m)).toMatchObject({
      account: "claude_acme",
      status: "idle",
    });
  });
});

describe("a session's file that is not as expected", () => {
  const FILES = [
    ["half written", (whole: string) => whole.slice(0, whole.length / 2)],
    ["empty", () => ""],
    ["not an object", () => "[1, 2]"],
    [
      "from a Claude Code that words it another way",
      () => JSON.stringify({ v: 9, process: { id: 700 }, state: "busy" }),
    ],
    [
      "from a Claude Code that nests the status",
      (whole: string) =>
        JSON.stringify({ ...JSON.parse(whole), status: { now: "busy" } }),
    ],
    ["for another process", () => claudeFile(701)],
  ] as const;

  test.each(FILES)("%s leaves its process at unknown", async (_, change) => {
    const m = machineRunning(CLAUDE, { pid: 702, name: "claude" });
    writeSession(m, 702, { status: "busy" });

    write(
      path.join(m.home, ".claude", "sessions", "700.json"),
      change(claudeFile(700))
    );

    const others = await othersOn(m);

    expect(others?.counts).toEqual({ running: 1, unknown: 1 });
  });

  test("with more in it than devbox knows is read", async () => {
    const m = withSession({ status: "busy", waitingFor: 7, later: { a: [1] } });

    const agent = await agentOn(m);

    expect(agent?.status).toBe("running");
  });
});

const T3_SERVER = { pid: 500, name: "t3", terminal: 0 };

describe("what T3 Code runs", () => {
  test("is told by its threads alone, not by the processes they run in", async () => {
    const m = machineRunning(
      T3_SERVER,
      { pid: 510, name: "claude", parent: 500, terminal: 0 },
      { pid: 520, name: "codex", parent: 500, terminal: 0, words: ["codex"] },
      { pid: 530, name: "opencode", parent: 500, terminal: 0 },
      { pid: 511, name: "bash", parent: 510, terminal: 0 },
      { pid: 512, name: "claude", parent: 511, terminal: 0 }
    );

    writeSession(m, 510, { entrypoint: "t3-code", status: "busy" });

    expect(await othersOn(m)).toEqual({ agents: [], counts: {} });
  });

  test("is left out also once its process outlived T3 Code's server", async () => {
    const m = machineRunning({ pid: 510, name: "claude", terminal: 0 });
    writeSession(m, 510, { entrypoint: "t3-code", status: "busy" });

    expect(await agentsOn(m)).toEqual([]);
  });

  test("is left out of a T3 Code that a person started in a terminal", async () => {
    const m = machineRunning(
      { ...T3_SERVER, terminal: 34_817 },
      { pid: 510, name: "codex", parent: 500, terminal: 34_817 },
      { pid: 511, name: "sh", parent: 500, terminal: 34_817 },
      { pid: 512, name: "claude", parent: 511, terminal: 34_817 }
    );

    expect(await agentsOn(m)).toEqual([]);
  });

  test("does not hide an agent a person started in its terminal", async () => {
    const m = machineRunning(
      T3_SERVER,
      { pid: 540, name: "zsh", parent: 500, terminal: 34_820 },
      { pid: 541, name: "claude", parent: 540, terminal: 34_820 }
    );

    writeSession(m, 541, { status: "waiting" });

    expect(await agentOn(m)).toMatchObject({ app: "t3", status: "waiting" });
  });

  test("is found by the pid T3 Code records where its server is a node", async () => {
    const m = machineRunning(
      { pid: process.pid, name: "node", terminal: 0 },
      { pid: 510, name: "codex", parent: process.pid, terminal: 0 }
    );

    writeT3(path.join(m.home, ".t3"), {});

    expect(await agentsOn(m)).toEqual([]);
  });
});

describe("an agent that says nothing", () => {
  test.each(AGENTS.map(({ bin, id }) => [bin, id]))(
    "is found by its process: %s",
    async (bin, id) => {
      const m = machineRunning({ ...CLAUDE, name: bin });

      expect(await agentOn(m)).toMatchObject({
        agent: id,
        app: "terminal",
        project: "billing",
        status: "unknown",
        title: null,
        updatedAt: null,
      });
    }
  );

  test("that another agent started is that one's helper", async () => {
    const m = machineRunning(
      CLAUDE,
      { pid: 710, name: "bash", parent: 700 },
      { pid: 711, name: "codex", parent: 710 }
    );

    expect(await agentOn(m)).toMatchObject({ agent: "claude" });
  });

  test("of another user is not looked at", async () => {
    const m = machineRunning({ ...CLAUDE, uid: 4242 });
    writeSession(m, 700, { status: "waiting" });

    expect(await agentsOn(m)).toEqual([]);
  });

  const SERVERS = [
    ["codex", "app-server", "--listen", "unix:///tmp/made-up"],
    ["codex", "-c", "model=made-up", "app-server"],
    ["claude", "daemon", "run"],
    ["claude", "mcp", "serve"],
    ["opencode", "serve"],
  ] as const;

  test.each(SERVERS.map((words) => [words.join(" "), words] as const))(
    "is no agent when it only serves one: %s",
    async (_, words) => {
      const m = machineRunning({ pid: 700, name: words[0], words });

      expect(await agentsOn(m)).toEqual([]);
    }
  );

  test("of an app, with no terminal, is that app's helper", async () => {
    const m = machineRunning(
      { pid: 600, name: "herdr", terminal: 0 },
      { ...CLAUDE, parent: 600, terminal: 0 }
    );

    expect(await agentsOn(m)).toEqual([]);
  });

  test("of a script with no terminal is a row, in no app", async () => {
    const m = machineRunning(
      { pid: 600, name: "backup.sh", terminal: 0 },
      { ...CLAUDE, parent: 600, terminal: 0, words: ["claude", "-p", "tidy"] }
    );

    expect(await agentOn(m)).toMatchObject({ app: null, status: "unknown" });
  });
});

describe("the app an agent runs in", () => {
  const APPS = [
    [{ name: "rex" }, "rex"],
    [{ name: "herdr" }, "herdr"],
    [{ name: "orca-terminal-h" }, "orca"],
    [{ name: "tmux: server" }, "tmux"],
    [{ name: "zellij" }, "zellij"],
    [{ name: "screen" }, "screen"],
    [{ name: "code" }, "vscode"],
    [
      {
        name: "node",
        program: "/home/edge/.vscode-server/bin/0123abcd/node",
      },
      "vscode",
    ],
    [
      {
        name: "MainThread",
        program: "/home/edge/.cursor-server/bin/0123abcd/node",
      },
      "cursor",
    ],
    [{ name: "cursor" }, "cursor"],
    [{ name: "zed-editor" }, "zed"],
    [{ name: "node", program: "/usr/bin/node" }, "terminal"],
    [{ name: "sshd-session" }, "terminal"],
    [{ name: "codelldb" }, "terminal"],
  ] as const;

  test.each(APPS)("%j is %p", async (app, expected) => {
    const m = machineRunning(
      { pid: 600, terminal: 0, ...app },
      { pid: 601, name: "bash", parent: 600 },
      { ...CLAUDE, parent: 601 }
    );

    const agent = await agentOn(m);

    expect(agent?.app).toBe(expected);
  });

  test("is the nearest one", async () => {
    const m = machineRunning(
      { pid: 600, name: "code", terminal: 0 },
      { pid: 601, name: "zellij", parent: 600 },
      { ...CLAUDE, parent: 601 }
    );

    const agent = await agentOn(m);

    expect(agent?.app).toBe("zellij");
  });

  test("is tmux with the name of its session", async () => {
    const m = machineRunning(
      { pid: 600, name: "tmux: server", terminal: 0 },
      { pid: 601, name: "bash", parent: 600 },
      { ...CLAUDE, parent: 601 }
    );

    m.respond = ([program]) =>
      program === "tmux"
        ? { code: 0, stderr: "", stdout: "599 other\n601 billing site\n" }
        : undefined;

    expect(await agentOn(m)).toMatchObject({
      app: "tmux",
      place: "billing site",
    });
  });

  test("is never asked of a tmux no agent runs in", async () => {
    const m = machineRunning(CLAUDE);
    await agentsOn(m);

    expect(m.calls.filter(([program]) => program === "tmux")).toEqual([]);
  });
});

describe("what leaves the machine", () => {
  test("holds no path, no session, no command and no email", async () => {
    const m = machineRunning({
      ...CLAUDE,
      words: ["claude", "write to someone@example.com about the lease"],
    });

    writeSession(m, 700, {
      name: "Write to someone@example.com about it",
      nameSource: "auto",
    });

    const said = JSON.stringify(await othersOn(m));

    expect(said).toContain("Write to [redacted] about it");
    expect(said).not.toMatch(/example\.com|srv|lease|3f0c2a51|made-up|2\.1\./u);
  });

  test("does not name the user by the home folder", async () => {
    const m = machineRunning({ ...CLAUDE, folder: "/" });
    const user = path.basename(m.home);

    writeSession(m, 700, {
      cwd: m.home,
      name: `${user}-3f`,
      nameSource: "derived",
    });

    expect(await agentOn(m)).toMatchObject({ project: null, title: null });
  });

  test("names no project for the root folder", async () => {
    const m = machineRunning({ ...CLAUDE, folder: "/" });

    const agent = await agentOn(m);

    expect(agent?.project).toBeNull();
  });

  test("cuts a title of 4 KB in Thai", async () => {
    const m = withSession({ name: "แก้ยอดรวมใบแจ้งหนี้".repeat(75) });
    const agent = await agentOn(m);
    const title = agent?.title ?? "";

    expect(title.match(/./gsu)).toHaveLength(120);
    expect(title.endsWith("…")).toBe(true);
  });

  test("keeps a title that is only spaces as none", async () => {
    const agent = await agentOn(withSession({ name: "  \n " }));

    expect(agent?.title).toBeNull();
  });
});

const crowd = (m: FakeMachine, agents: number, others: number) => {
  running(
    m,
    ...Array.from({ length: agents }, (_, i) => ({
      ...CLAUDE,
      pid: 1000 + i,
    })),
    ...Array.from({ length: others }, (_, i) => ({
      pid: 3000 + i,
      name: "worker",
      terminal: 0,
    }))
  );

  for (let i = 0; i < agents; i += 1) {
    writeSession(m, 1000 + i, {
      status: i < 3 ? "waiting" : "idle",
      statusUpdatedAt: SESSION_AT + i,
    });
  }
};

describe("a busy machine", () => {
  test("with 200 agents among 700 processes counts all and lists those that wait first", async () => {
    const m = makeMachine();
    crowd(m, 200, 500);

    const others = await othersOn(m);

    expect(others?.counts).toEqual({ waiting: 3, idle: 197 });
    expect(others?.agents).toHaveLength(MOST_AGENTS);

    expect(others?.agents.slice(0, 4).map(({ status }) => status)).toEqual([
      "waiting",
      "waiting",
      "waiting",
      "idle",
    ]);

    expect(others?.agents[3]?.updatedAt).toBe(
      new Date(SESSION_AT + 199).toISOString()
    );
  });

  test("whose pids moved while it was read, so that two are each other's parent, is read to the end", async () => {
    const m = machineRunning(
      { pid: 698, name: "sh", parent: 699 },
      { pid: 699, name: "sh", parent: 698 },
      { ...CLAUDE, parent: 699 }
    );

    expect(await agentOn(m)).toMatchObject({ app: "terminal" });
  });

  test("with a session folder that is a file still tells the rest", async () => {
    const m = machineRunning(CLAUDE);
    mkdirSync(path.join(m.home, ".claude"), { recursive: true });
    writeFileSync(path.join(m.home, ".claude", "sessions"), "");

    const others = await othersOn(m);

    expect(others?.counts).toEqual({ unknown: 1 });
  });
});

const MAC_PS = [
  "    1     0     0 ??       Mon Dec 28 08:00:00 2026     /sbin/launchd",
  "  650     1   501 ??       Mon Dec 28 08:30:00 2026     /Applications/Zed.app/Contents/MacOS/zed",
  "  651   650   501 ttys003  Mon Dec 28 08:31:00 2026     /bin/zsh",
  "  700   651   501 ttys003  Mon Dec 28 08:59:59 2026     /Users/edge/.local/bin/claude",
  "  701     1   502 ttys004  Mon Dec 28 08:59:59 2026     /opt/homebrew/bin/codex",
  "  702     1   501 ttys005  Tue Dec  1 08:59:59 2026     /opt/homebrew/bin/codex",
  "a line ps does not print",
  "",
].join("\n");

const macWith = (ps: string) => {
  const m = makeMachine({ platform: "darwin", uid: 501 });

  m.respond = (argv) => {
    if (argv[0] !== "ps") {
      return;
    }

    return argv[1] === "-axo"
      ? { code: 0, stderr: "", stdout: ps }
      : { code: 0, stderr: "", stdout: "codex resume\n" };
  };

  return m;
};

describe("a machine that shows its processes another way", () => {
  test("is a Mac, which has no /proc, by its ps", async () => {
    const m = macWith(MAC_PS);
    const startedAt = Date.parse("Mon Dec 28 08:59:59 2026") + 900;

    writeSession(m, 700, { startedAt, procStart: null, status: "waiting" });

    expect(await agentsOn(m)).toMatchObject([
      { agent: "claude", app: "zed", project: "billing", status: "waiting" },
      { agent: "codex", app: "terminal", project: null, status: "unknown" },
    ]);
  });

  test("tells on a Mac that a session's pid is a later process's", async () => {
    const m = macWith(MAC_PS);
    const startedAt = Date.parse("Mon Dec 28 07:00:00 2026");

    writeSession(m, 700, { startedAt, procStart: null, status: "waiting" });

    const others = await othersOn(m);

    expect(others?.counts).toEqual({ unknown: 2 });
  });

  test("reads a line of ps with spaces in the program's path", () => {
    expect(
      psProcessOf(
        "  650     1   501 ??   Mon Dec 28 08:30:00 2026 /Applications/Visual Studio Code.app/Contents/MacOS/Electron"
      )
    ).toEqual({
      process: {
        name: "/Applications/Visual Studio Code.app/Contents/MacOS/Electron",
        parent: 1,
        pid: 650,
        started: "Mon Dec 28 08:30:00 2026",
        terminal: null,
      },
      uid: 501,
    });
  });

  test("says nothing at all where neither answers", async () => {
    expect(await othersOn(makeMachine())).toBeUndefined();
    expect(await othersOn(macWith(""))).toBeUndefined();
  });

  test("finds agents with no T3 Code there", async () => {
    const m = withSession({ status: "waiting" });

    const others = await othersOn(m);

    expect(others?.counts).toEqual({ waiting: 1 });
  });
});
