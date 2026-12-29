import { mkdirSync, symlinkSync } from "node:fs";
import path from "node:path";

import { otherAgentsHere } from "@devbox/daemon/agents/here.ts";
import { rexHere } from "@devbox/machine/rex-client.ts";
import type { OtherAgents } from "@devbox/machine/vitals.ts";
import { ConfigProvider, Effect, Schema } from "effect";

import { t3Reader } from "../../src/machine/t3-reader.ts";
import { write } from "./files.ts";
import { makeMachine } from "./host.ts";
import type { FakeMachine } from "./host.ts";
import { writeProcesses, writeRoot } from "./proc.ts";
import { fakeRex } from "./rex.ts";
import type { FakeRex } from "./rex.ts";
import { runWith } from "./run.ts";

/** A process on a fake machine. What is left out is what a shell in a terminal of its own has. */
export interface FakeProgram {
  readonly pid: number;
  readonly name: string;
  readonly parent?: number;
  readonly start?: number;
  /** 0 for none. */
  readonly terminal?: number;
  readonly uid?: number;
  readonly words?: readonly string[];
  readonly folder?: string;
  /** The path of its program. */
  readonly program?: string;
}

const linkAt = (m: FakeMachine, file: string, to: string) => {
  const at = path.join(m.base, file);
  mkdirSync(path.dirname(at), { recursive: true });
  symlinkSync(to, at);
};

/** Writes `programs` under the fake machine's `/proc`. */
export const running = (
  m: FakeMachine,
  ...programs: readonly FakeProgram[]
) => {
  writeProcesses(
    m,
    5000,
    programs.map(({ name, parent, pid, start, terminal, uid }) => ({
      name,
      pid,
      parent: parent ?? 1,
      rssKib: 1024,
      start: start ?? pid,
      stime: 1,
      terminal: terminal ?? 34_816 + pid,
      uid: uid ?? m.host.uid,
      utime: 1,
    }))
  );

  for (const { folder, name, pid, program, words } of programs) {
    writeRoot(
      m,
      `proc/${pid}/cmdline`,
      `${(words ?? [name]).join("\u0000")}\u0000`
    );

    if (folder !== undefined) {
      linkAt(m, `proc/${pid}/cwd`, folder);
    }

    if (program !== undefined) {
      linkAt(m, `proc/${pid}/exe`, program);
    }
  }
};

export const machineRunning = (...programs: readonly FakeProgram[]) => {
  const m = makeMachine();
  running(m, ...programs);

  return m;
};

type Fields = Readonly<Record<string, Schema.Json>>;

export const SESSION_AT = Date.parse("2026-12-28T09:00:00.000Z");

/** Claude Code's own file for the process `pid`, which started at tick `pid` unless `over` says. */
export const claudeFile = (pid: number, over: Fields = {}) =>
  JSON.stringify({
    pid,
    sessionId: `3f0c2a51-0000-4000-8000-${String(pid).padStart(12, "0")}`,
    cwd: "/srv/work/billing",
    startedAt: SESSION_AT,
    procStart: String(pid),
    version: "2.1.358",
    kind: "interactive",
    entrypoint: "cli",
    name: "Fix the invoice totals",
    nameSource: "auto",
    messagingSocketPath: "/run/made-up/session.sock",
    status: "idle",
    updatedAt: SESSION_AT,
    statusUpdatedAt: SESSION_AT,
    ...over,
  });

export const writeSession = (
  m: FakeMachine,
  pid: number,
  over: Fields = {},
  dir = ".claude"
) => {
  write(
    path.join(m.home, dir, "sessions", `${pid}.json`),
    claudeFile(pid, over)
  );
};

/** Rex on `m`, answering on its own socket. */
export const withRexHere = (m: FakeMachine, rex: Partial<FakeRex>) => {
  m.rexServers.set(
    `ws+unix:///run/user/${m.host.uid}/rex/server.sock:/api/control`,
    fakeRex(rex)
  );
};

/** What devbox on `m` says of the agents T3 Code does not run. */
export const othersOn = async (
  m: FakeMachine,
  env: Readonly<Record<string, string>> = {}
) => {
  const { value } = await runWith(
    m,
    otherAgentsHere({
      t3Reader,
      home: m.home,
      rex: rexHere(m.home),
    }).pipe(
      Effect.provide(
        ConfigProvider.layer(
          ConfigProvider.fromEnv({ env: { HOME: m.home, ...env } })
        )
      )
    )
  );

  return value;
};

export const agentsOn = async (m: FakeMachine) => {
  const others = await othersOn(m);

  return others?.agents ?? [];
};

/** The one agent on `m`. */
export const agentOn = async (m: FakeMachine) => {
  const agents = await agentsOn(m);

  if (agents.length !== 1) {
    throw new Error(`${agents.length} agents, not one`);
  }

  return agents[0];
};

export type Listed = OtherAgents["agents"][number];

interface HerdrPane {
  readonly pane: string;
  readonly agent?: string;
  readonly status?: string;
  readonly pids?: readonly number[];
  readonly over?: Fields;
}

const Question = Schema.fromJsonString(
  Schema.Struct({
    id: Schema.String,
    method: Schema.String,
    params: Schema.Record(Schema.String, Schema.String),
  })
);

/** What one of herdr's panes says, as herdr 0.9.5 words it. */
export const herdrSnapshot = (panes: readonly HerdrPane[]) => ({
  type: "session_snapshot",
  snapshot: {
    version: "0.9.5",
    protocol: 22,
    agents: panes.map(({ agent, over, pane, status }) => ({
      terminal_id: `term_${pane}`,
      agent: agent ?? "claude",
      terminal_title: "someone@edge-7: /srv/work/billing",
      agent_status: status ?? "idle",
      workspace_id: "w1",
      tab_id: "w1:t1",
      pane_id: pane,
      cwd: "/srv/work/billing",
      foreground_cwd: "/srv/work/billing",
      ...over,
    })),
    workspaces: [{ workspace_id: "w1", number: 1, label: "Billing" }],
    tabs: [],
    panes: [],
  },
});

/**
 * herdr on `m`, until it is stopped. As the real one, it closes a connection after one answer.
 * `answers` gives the text it sends for a method instead of its own, or null where it never answers.
 */
export const startHerdr = (
  m: FakeMachine,
  panes: readonly HerdrPane[],
  answers: ReadonlyMap<string, string | null> = new Map()
) => {
  const dir = path.join(m.home, ".config", "herdr");
  mkdirSync(dir, { recursive: true });
  const asked: string[] = [];

  const server = Bun.listen({
    unix: path.join(dir, "herdr.sock"),
    socket: {
      data: (socket, chunk) => {
        const { id, method, params } = Schema.decodeUnknownSync(Question)(
          chunk.toString()
        );

        asked.push(method);

        const own =
          answers.get(`${method} ${params.pane_id}`) ?? answers.get(method);

        if (own === null) {
          return;
        }

        const pids = panes.find(({ pane }) => pane === params.pane_id)?.pids;

        const result =
          method === "session.snapshot"
            ? herdrSnapshot(panes)
            : {
                type: "pane_process_info",
                process_info: {
                  pane_id: params.pane_id,
                  shell_pid: 1,
                  foreground_processes: (pids ?? []).map((pid) => ({
                    pid,
                    name: "claude",
                    argv: ["claude", "a made-up prompt"],
                    cmdline: "claude a made-up prompt",
                    cwd: "/srv/work/billing",
                  })),
                },
              };

        socket.end(own ?? `${JSON.stringify({ id, result })}\n`);
      },
    },
  });

  return {
    asked,
    stop: () => {
      server.stop(true);
    },
  };
};

/** A thread as Codex 0.180.0's own server words it. */
export const codexThread = (id: string, over: Fields = {}) => ({
  id,
  cwd: "/srv/work/billing",
  createdAt: SESSION_AT / 1000,
  ephemeral: false,
  model: "made-up",
  name: "Round the totals",
  originator: "codex-tui",
  parentThreadId: null,
  preview: "a made-up prompt that stays on the machine",
  status: { type: "idle" },
  threadSource: "user",
  updatedAt: SESSION_AT / 1000,
  ...over,
});

const Asked = Schema.fromJsonString(
  Schema.Struct({
    id: Schema.optional(Schema.Number),
    method: Schema.String,
    params: Schema.optional(
      Schema.Struct({
        includeTurns: Schema.optional(Schema.Boolean),
        threadId: Schema.optional(Schema.String),
      })
    ),
  })
);

/** Codex's own server on `m`, holding `threads` open. Gives back the methods it was asked. */
export const withCodex = (
  m: FakeMachine,
  threads: readonly ReturnType<typeof codexThread>[],
  dir = ".codex"
) => {
  const socketFile = path.join(
    m.home,
    dir,
    "app-server-control",
    "app-server-control.sock"
  );

  write(socketFile);
  const asked: string[] = [];
  const { onDial } = m;

  m.onDial = (socket) => {
    if (socket.url !== `ws+unix://${socketFile}:/`) {
      onDial(socket);

      return;
    }

    socket.onSent = (text) => {
      const { id, method, params } = Schema.decodeUnknownSync(Asked)(text);
      asked.push(
        params?.includeTurns === true ? `${method} with messages` : method
      );

      const thread = threads.find((each) => each.id === params?.threadId);

      const results = new Map<string, Schema.Json>([
        ["initialize", { userAgent: "made-up" }],
        [
          "thread/loaded/list",
          { data: threads.map((each) => each.id), nextCursor: null },
        ],
        ["thread/read", thread === undefined ? null : { thread }],
      ]);

      if (id !== undefined) {
        socket.frame(JSON.stringify({ id, result: results.get(method) }));
      }
    };

    socket.open();
  };

  return asked;
};

/** An agent as `orca-ide worktree ps --json` of Orca 1.4.326 words it. */
export const orcaRow = (over: Fields = {}) => ({
  agentType: "claude",
  conversationName: null,
  displayName: null,
  hasLivePty: true,
  lastAssistantMessage: "a made-up message that stays on the machine",
  paneKey: "tab-1:leaf-1",
  parentPaneKey: null,
  prompt: "a made-up prompt that stays on the machine",
  state: "waiting",
  stateStartedAt: SESSION_AT + 60_000,
  taskTitle: null,
  toolInput: "a made-up command that stays on the machine",
  updatedAt: SESSION_AT + 60_000,
  ...over,
});

/** Orca on `m`, whose one worktree holds `agents`. */
export const withOrca = (
  m: FakeMachine,
  agents: readonly ReturnType<typeof orcaRow>[],
  worktree: Fields = {}
) => {
  m.binaries.add("orca-ide");
  m.respond = (argv) =>
    argv.join(" ") === "orca-ide worktree ps --json"
      ? {
          code: 0,
          stderr: "",
          stdout: JSON.stringify({
            id: "1",
            ok: true,
            result: {
              worktrees: [
                {
                  agents,
                  displayName: "invoice-totals",
                  path: "/srv/work/billing",
                  preview: "a made-up line that stays on the machine",
                  ...worktree,
                },
              ],
            },
          }),
        }
      : undefined;
};
