import { afterEach, describe, expect, test } from "bun:test";
import path from "node:path";

import type { Schema } from "effect";

import {
  agentOn,
  agentsOn,
  codexThread,
  herdrSnapshot,
  machineRunning,
  orcaRow,
  othersOn,
  SESSION_AT,
  startHerdr,
  withCodex,
  withOrca,
  withRexHere,
  writeSession,
} from "./support/agents.ts";
import type { FakeProgram } from "./support/agents.ts";
import type { FakeMachine } from "./support/host.ts";

const HERDR = { pid: 600, name: "herdr", terminal: 0 };
const ORCA = { pid: 610, name: "orca-terminal-h", terminal: 0 };
const REX = { pid: 620, name: "rex", terminal: 0 };
const TMUX = { pid: 630, name: "tmux: server", terminal: 0 };

const FOLDER = "/srv/work/billing";

const claudeIn = (app: FakeProgram, pid = 700) => [
  { pid: pid - 50, name: "bash", parent: app.pid },
  { pid, name: "claude", parent: pid - 50, folder: FOLDER },
];

const codexIn = (app: FakeProgram, pid: number, folder = FOLDER) => [
  { pid: pid - 50, name: "bash", parent: app.pid },
  { pid, folder, name: "codex", parent: pid - 50 },
];

const snapshotSaid = (snapshot: Schema.Json) =>
  new Map([
    [
      "session.snapshot",
      `${JSON.stringify({ id: "devbox", result: { snapshot } })}\n`,
    ],
  ]);

const stops: (() => void)[] = [];

const herdrOn = (...args: Parameters<typeof startHerdr>) => {
  const herdr = startHerdr(...args);
  stops.push(herdr.stop);

  return herdr;
};

afterEach(() => {
  for (const stop of stops.splice(0)) {
    stop();
  }
});

describe("an agent in herdr", () => {
  test("is one row, in herdr's word and with what only the agent says", async () => {
    const m = machineRunning(HERDR, ...claudeIn(HERDR));
    writeSession(m, 700, { status: "idle" }, ".claude-work");

    herdrOn(m, [
      {
        pane: "w1:p1",
        pids: [700],
        status: "blocked",
        over: { name: "Invoices" },
      },
    ]);

    const agents = await agentsOn(m);

    expect(agents).toEqual([
      {
        account: "work",
        agent: "claude",
        app: "herdr",
        id: agents[0]?.id ?? "",
        place: "Billing",
        project: "billing",
        status: "waiting",
        title: "Invoices",
        updatedAt: null,
      },
    ]);
  });

  test("keeps its own title, state and time where herdr has none", async () => {
    const m = machineRunning(HERDR, ...claudeIn(HERDR));
    writeSession(m, 700, { status: "waiting" });
    herdrOn(m, [{ pane: "w1:p1", pids: [700], status: "unknown" }]);

    expect(await agentOn(m)).toMatchObject({
      status: "waiting",
      title: "Fix the invoice totals",
      updatedAt: "2026-12-28T09:00:00.000Z",
    });
  });

  const STATUSES = [
    ["blocked", "waiting"],
    ["working", "running"],
    ["done", "idle"],
    ["idle", "idle"],
    ["unknown", "unknown"],
    ["a word from a later herdr", "unknown"],
  ] as const;

  test.each(STATUSES)("that is %s there is %s", async (status, expected) => {
    const m = machineRunning(HERDR, ...claudeIn(HERDR));
    herdrOn(m, [{ status, pane: "w1:p1", pids: [700] }]);

    const agent = await agentOn(m);

    expect(agent?.status).toBe(expected);
  });

  test("gives the row of its own process among several", async () => {
    const m = machineRunning(
      HERDR,
      ...claudeIn(HERDR, 700),
      ...claudeIn(HERDR, 701)
    );

    writeSession(m, 700, { name: "Totals", status: "busy" });
    writeSession(m, 701, { name: "Refunds", status: "busy" });

    herdrOn(m, [
      { pane: "w1:p1", pids: [701], status: "blocked" },
      { pane: "w1:p2", pids: [700], status: "working" },
    ]);

    expect(await agentsOn(m)).toMatchObject([
      { status: "waiting", title: "Refunds" },
      { status: "running", title: "Totals" },
    ]);
  });

  test("shows also when devbox has never heard of the agent", async () => {
    const m = machineRunning(HERDR, {
      pid: 700,
      name: "made-up-agent",
      parent: 600,
    });

    herdrOn(m, [
      { agent: "made-up-agent", pane: "w1:p1", pids: [700], status: "working" },
    ]);

    expect(await agentOn(m)).toMatchObject({
      agent: "made-up-agent",
      app: "herdr",
      project: "billing",
      status: "running",
    });
  });

  test("is not this machine's when its pane is on another over ssh", async () => {
    const m = machineRunning(HERDR, { pid: 700, name: "ssh", parent: 600 });
    herdrOn(m, [{ pane: "w1:p1", pids: [700], status: "blocked" }]);

    expect(await agentsOn(m)).toEqual([]);
  });

  test("whose process ended, or is another user's, is gone", async () => {
    const m = machineRunning(HERDR, {
      pid: 701,
      name: "made-up-agent",
      uid: 4242,
    });

    herdrOn(m, [
      { pane: "w1:p1", pids: [700], status: "working" },
      { pane: "w1:p2", pids: [701], status: "working" },
      { pane: "w1:p3", pids: [], status: "working" },
    ]);

    expect(await agentsOn(m)).toEqual([]);
  });

  test("never has a terminal's title sent, which can hold a path", async () => {
    const m = machineRunning(HERDR, ...claudeIn(HERDR));
    herdrOn(m, [{ pane: "w1:p1", pids: [700] }]);

    expect(JSON.stringify(await othersOn(m))).not.toMatch(
      /someone|edge-7|srv/u
    );
  });

  test("has its workspace called by the last part of a path", async () => {
    const m = machineRunning(HERDR, ...claudeIn(HERDR));

    const { snapshot } = herdrSnapshot([{ pane: "w1:p1", pids: [700] }]);

    herdrOn(
      m,
      [{ pane: "w1:p1", pids: [700] }],
      snapshotSaid({
        ...snapshot,
        workspaces: [{ workspace_id: "w1", label: "~/work/lease" }],
      })
    );

    const agent = await agentOn(m);

    expect(agent?.place).toBe("lease");
  });

  const later = JSON.stringify({ id: "devbox", result: { sessions: {} } });

  const ANSWERS = [
    ["half an answer", '{"id":"devbox","result":{"snap\n'],
    ["another herdr's words", `${later}\n`],
    ["nothing", null],
  ] as const;

  test.each(ANSWERS)("still shows when herdr gives %s", async (_, text) => {
    const m = machineRunning(HERDR, ...claudeIn(HERDR));
    writeSession(m, 700, { status: "waiting" });

    herdrOn(
      m,
      [{ pane: "w1:p1", pids: [700] }],
      new Map([["session.snapshot", text]])
    );

    expect(await agentOn(m)).toMatchObject({
      app: "herdr",
      place: null,
      status: "waiting",
    });
  });

  test("costs one of a newer kind and none of the others", async () => {
    const m = machineRunning(HERDR, ...claudeIn(HERDR));

    const { snapshot } = herdrSnapshot([
      { pane: "w1:p1", pids: [700], status: "blocked" },
    ]);

    herdrOn(
      m,
      [{ pane: "w1:p1", pids: [700] }],
      snapshotSaid({
        ...snapshot,
        agents: [{ kind: "swarm", size: 4 }, ...snapshot.agents],
      })
    );

    const others = await othersOn(m);

    expect(others?.counts).toEqual({ waiting: 1 });
  });

  test("shows also when herdr cannot say which process another pane runs", async () => {
    const m = machineRunning(HERDR, ...claudeIn(HERDR));

    herdrOn(
      m,
      [
        { pane: "w1:p1", pids: [700], status: "blocked" },
        { pane: "w1:p2", pids: [900] },
      ],
      new Map([["pane.process_info w1:p2", '{"error":"no such pane"}\n']])
    );

    const others = await othersOn(m);

    expect(others?.counts).toEqual({ waiting: 1 });
  });

  test("has herdr asked two questions, both to read", async () => {
    const m = machineRunning(HERDR, ...claudeIn(HERDR));
    const { asked } = herdrOn(m, [{ pane: "w1:p1", pids: [700] }]);
    await agentsOn(m);

    expect(asked).toEqual(["session.snapshot", "pane.process_info"]);
  });
});

describe("a Codex agent", () => {
  const STATUSES = [
    [{ type: "idle" }, "idle"],
    [{ type: "active", activeFlags: [] }, "running"],
    [{ type: "active" }, "running"],
    [{ type: "active", activeFlags: ["waitingOnApproval"] }, "waiting"],
    [{ type: "active", activeFlags: ["waitingOnUserInput"] }, "waiting"],
    [{ type: "active", activeFlags: ["a later flag"] }, "running"],
    [{ type: "systemError" }, "failed"],
    [{ type: "a later state" }, "unknown"],
  ] as const;

  test.each(STATUSES)("whose thread is %j is %s", async (status, expected) => {
    const m = machineRunning(TMUX, ...codexIn(TMUX, 700));
    withCodex(m, [codexThread("t1", { status })]);

    expect(await agentsOn(m)).toMatchObject([
      {
        agent: "codex",
        app: "tmux",
        project: "billing",
        status: expected,
        title: "Round the totals",
        updatedAt: "2026-12-28T09:00:00.000Z",
      },
    ]);
  });

  test("has its server asked only to read, and its first message left there", async () => {
    const m = machineRunning(...codexIn(TMUX, 700));
    const asked = withCodex(m, [codexThread("t1")]);
    const said = JSON.stringify(await othersOn(m));

    expect(said).not.toContain("prompt");

    expect(asked).toEqual([
      "initialize",
      "initialized",
      "thread/loaded/list",
      "thread/read",
    ]);
  });

  test("whose terminal closed is gone once it rests, and shows while it works", async () => {
    const m = machineRunning({ pid: 1, name: "systemd" });

    withCodex(m, [
      codexThread("t1"),
      codexThread("t2", { status: { type: "systemError" } }),
      codexThread("t3", { name: "Refunds", status: { type: "active" } }),
    ]);

    expect(await agentsOn(m)).toMatchObject([
      { app: null, status: "running", title: "Refunds" },
    ]);
  });

  test("is not a helper's thread, one Codex keeps for itself or T3 Code's", async () => {
    const m = machineRunning({ pid: 1, name: "systemd" });
    const status = { type: "active" };

    withCodex(m, [
      codexThread("t1", { status, ephemeral: true }),
      codexThread("t2", { status, parentThreadId: "t9" }),
      codexThread("t3", { status, originator: "t3code_server" }),
    ]);

    expect(await agentsOn(m)).toEqual([]);
  });

  test("with another in its folder keeps its state and drops the app only one of them has", async () => {
    const m = machineRunning(
      TMUX,
      REX,
      ...codexIn(TMUX, 700),
      ...codexIn(REX, 701)
    );

    withCodex(m, [
      codexThread("t1", { name: "Totals", status: { type: "active" } }),
      codexThread("t2", { name: "Refunds", updatedAt: SESSION_AT / 1000 + 9 }),
    ]);

    expect(await agentsOn(m)).toMatchObject([
      { app: null, status: "running", title: "Totals" },
      { app: null, status: "idle", title: "Refunds" },
    ]);
  });

  test("with another in its folder takes no title in herdr that may be the other's", async () => {
    const m = machineRunning(
      HERDR,
      ...codexIn(HERDR, 700),
      ...codexIn(HERDR, 701)
    );

    withCodex(m, [
      codexThread("t1", { name: "Totals" }),
      codexThread("t2", { name: "Refunds" }),
    ]);

    herdrOn(m, [
      { agent: "codex", pane: "w1:p1", pids: [700], status: "blocked" },
      { agent: "codex", pane: "w1:p2", pids: [701], status: "idle" },
    ]);

    expect(await agentsOn(m)).toMatchObject([
      { app: "herdr", status: "waiting", title: null },
      { app: "herdr", status: "idle", title: null },
    ]);
  });

  test.each(["-C /srv/work/lease", "--cd=../lease"])(
    "started for another folder is found there: %s",
    async (words) => {
      const m = machineRunning({
        pid: 700,
        name: "codex",
        folder: FOLDER,
        words: ["codex", ...words.split(" ")],
      });

      withCodex(m, [codexThread("t1", { cwd: "/srv/work/lease" })]);

      expect(await agentOn(m)).toMatchObject({
        project: "lease",
        status: "idle",
        title: "Round the totals",
      });
    }
  );

  test("that runs one task on its own takes no other's thread", async () => {
    const m = machineRunning({
      pid: 700,
      name: "codex",
      folder: FOLDER,
      words: ["codex", "exec", "tidy up"],
    });

    withCodex(m, [codexThread("t1", { status: { type: "active" } })]);

    const others = await othersOn(m);

    expect(others?.counts).toEqual({ running: 1, unknown: 1 });
  });

  test.each(["ends", "never answers"])(
    "shows with the state unknown when its server %s",
    async (play) => {
      const m = machineRunning(...codexIn(TMUX, 700));
      withCodex(m, []);

      m.onDial = (socket) => {
        if (play === "ends") {
          socket.end({ kind: "unreachable" });
        }
      };

      const others = await othersOn(m);

      expect(others?.counts).toEqual({ unknown: 1 });
    }
  );
});

const withInOrca = (
  rows: readonly ReturnType<typeof orcaRow>[],
  worktree?: Readonly<Record<string, Schema.Json>>
) => {
  const m = machineRunning(ORCA, ...claudeIn(ORCA));
  withOrca(m, rows, worktree);

  return m;
};

const askedOrca = (m: FakeMachine) =>
  m.calls.filter(([program]) =>
    path.basename(program ?? "").startsWith("orca")
  );

describe("an agent in Orca", () => {
  test("is one row, in Orca's word and with what only the agent says", async () => {
    const m = withInOrca([orcaRow({ conversationName: "Round invoices" })]);
    writeSession(m, 700, { status: "busy" }, ".claude-work");

    const agents = await agentsOn(m);

    expect(agents).toEqual([
      {
        account: "work",
        agent: "claude",
        app: "orca",
        id: agents[0]?.id ?? "",
        place: "invoice-totals",
        project: "billing",
        status: "waiting",
        title: "Round invoices",
        updatedAt: "2026-12-28T09:01:00.000Z",
      },
    ]);
  });

  const STATUSES = [
    ["waiting", "waiting"],
    ["blocked", "waiting"],
    ["working", "running"],
    ["done", "idle"],
    ["a word from a later Orca", "unknown"],
  ] as const;

  test.each(STATUSES)("that is %s there is %s", async (state, expected) => {
    const agent = await agentOn(withInOrca([orcaRow({ state })]));

    expect(agent?.status).toBe(expected);
  });

  test("never has its prompt, its message or its command sent", async () => {
    const m = withInOrca([orcaRow()]);

    expect(JSON.stringify(await othersOn(m))).not.toMatch(/made-up|srv/u);
  });

  test("is not one Orca only remembers, or a helper of one", async () => {
    const m = withInOrca([
      orcaRow({ hasLivePty: false, state: "working" }),
      orcaRow({ parentPaneKey: "tab-1:leaf-1", state: "working" }),
      orcaRow({ agentType: "codex", state: "working" }),
    ]);

    writeSession(m, 700, { status: "idle" });

    const others = await othersOn(m);

    expect(others?.counts).toEqual({ idle: 1 });
  });

  test("with another beside it takes Orca's word whole, and mixes in nothing", async () => {
    const m = machineRunning(
      ORCA,
      ...claudeIn(ORCA, 700),
      ...claudeIn(ORCA, 701)
    );

    withOrca(m, [
      orcaRow({ state: "working" }),
      orcaRow({ conversationName: "Refunds" }),
    ]);

    writeSession(m, 700, { name: "Totals", status: "idle" });
    writeSession(m, 701, { name: "Leases", status: "idle" });

    expect(await agentsOn(m)).toMatchObject([
      { status: "waiting", title: "Refunds" },
      { status: "running", title: null },
    ]);
  });

  test("in a worktree inside another is that one's", async () => {
    const m = machineRunning(ORCA, ...claudeIn(ORCA));
    withOrca(m, []);
    const own = m.respond;

    m.respond = (argv, env) => {
      const ran = own(argv, env);

      return ran === undefined
        ? undefined
        : {
            ...ran,
            stdout: JSON.stringify({
              result: {
                worktrees: [
                  {
                    agents: [orcaRow({ state: "working" })],
                    displayName: "outer",
                    path: "/srv/work",
                  },
                  {
                    agents: [orcaRow()],
                    displayName: "inner",
                    path: "/srv/work/billing",
                  },
                ],
              },
            }),
          };
    };

    expect(await agentOn(m)).toMatchObject({
      place: "inner",
      status: "waiting",
    });
  });

  test("has Orca asked only while one runs there", async () => {
    const m = machineRunning(ORCA, HERDR, ...claudeIn(HERDR));
    withOrca(m, [orcaRow()]);
    await agentsOn(m);

    expect(askedOrca(m)).toEqual([]);
  });

  test("never has the screen reader run, which is `orca` on Linux", async () => {
    const m = machineRunning(ORCA, ...claudeIn(ORCA));
    m.binaries.add("orca");

    expect(await agentOn(m)).toMatchObject({ app: "orca", status: "unknown" });
    expect(askedOrca(m)).toEqual([]);
  });

  const ANSWERS = [
    ["fails", { code: 1, stderr: "Orca is not running", stdout: "" }],
    ["is cut short", { code: 0, stderr: "", stdout: '{"result":{"workt' }],
    ["is from a later Orca", { code: 0, stderr: "", stdout: '{"v":9}' }],
  ] as const;

  test.each(ANSWERS)("still shows when Orca's answer %s", async (_, answer) => {
    const m = machineRunning(ORCA, ...claudeIn(ORCA));
    m.binaries.add("orca-ide");
    m.respond = ([program]) => (program === "orca-ide" ? answer : undefined);
    writeSession(m, 700, { status: "waiting" });

    expect(await agentOn(m)).toMatchObject({
      app: "orca",
      place: null,
      status: "waiting",
    });
  });
});

const inRex = (state: string | null) => ({
  sessions: [
    {
      id: "session:1",
      label: "work",
      blocks: [
        {
          id: "block:2",
          creator: "com.superlogical.terminal",
          foreground: { pid: 700, name: "claude" },
          records:
            state === null
              ? []
              : [{ state, updated_at: "2026-12-28T09:00:00Z", app: "claude" }],
        },
      ],
    },
  ],
});

describe("an agent in Rex", () => {
  test("names its terminal, so the hub shows it once, and Rex's state wins", async () => {
    const m = machineRunning(REX, ...claudeIn(REX));
    withRexHere(m, inRex("blocked"));
    writeSession(m, 700, { status: "busy" });

    expect(await agentsOn(m)).toMatchObject([
      {
        app: "rex",
        block: "block:2",
        place: "work",
        status: "waiting",
        title: "Fix the invoice totals",
      },
    ]);
  });

  test("keeps its own state where Rex has none", async () => {
    const m = machineRunning(REX, ...claudeIn(REX));
    withRexHere(m, inRex(null));
    writeSession(m, 700, { status: "busy" });

    expect(await agentOn(m)).toMatchObject({
      block: "block:2",
      status: "running",
      updatedAt: "2026-12-28T09:00:00.000Z",
    });
  });

  test("shows without its terminal when Rex does not answer", async () => {
    const m = machineRunning(REX, ...claudeIn(REX));
    writeSession(m, 700, { status: "busy" });

    const agent = await agentOn(m);

    expect(agent).toMatchObject({ app: "rex", place: null, status: "running" });
    expect(agent).not.toHaveProperty("block");
  });
});
