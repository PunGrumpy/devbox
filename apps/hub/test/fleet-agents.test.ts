import { describe, expect, test } from "bun:test";

import {
  agentsFound,
  agentTabs,
  fleetAgents,
  fleetAgentsView,
  silentSentences,
  waitingCount,
} from "@/lib/agents";
import type { Machine, Rex } from "@/lib/machines";
import { snapshotSchema } from "@/lib/machines";

const machine = (name: string, over: Partial<Machine> = {}) =>
  ({
    apps: [],
    chosen: null,
    devbox: null,
    here: false,
    installed: null,
    kind: "vm",
    name,
    rex: null,
    runs: null,
    spoke: "trusted",
    state: "online",
    t3: null,
    tailscale: null,
    tunnel: null,
    units: null,
    vitals: null,
    ...over,
  }) satisfies Machine;

type Program = Rex["sessions"][number]["programs"][number];

const program = (
  app: string | null,
  status: Program["status"],
  over: Partial<Program> = {}
) => ({ app, name: app ?? "deploy", status, ...over }) satisfies Program;

const rex = (sessions: Rex["sessions"]) =>
  ({
    sessions,
    dnsName: null,
    startedAt: "2026-12-02T08:00:00Z",
    version: "0.1.0",
  }) satisfies Rex;

const brief = (machines: readonly Machine[]) =>
  fleetAgents({ machines }).map(
    (agent) =>
      `${agent.machine} ${agent.session.label ?? "-"} ${agent.name} ${agent.status}`
  );

interface Sent {
  readonly app: string;
  readonly block?: number | string;
  readonly name: string;
  readonly status: string;
}

const parsed = (programs: readonly Sent[]) =>
  fleetAgents(
    snapshotSchema.parse({
      generatedAt: "2026-12-02T10:00:00Z",
      history: {
        sampleSeconds: 60,
        startedAt: "2026-12-02T09:00:00Z",
        states: {},
      },
      machines: [
        {
          ...machine("edge-7"),
          rex: { ...rex([]), sessions: [{ id: "s1", label: null, programs }] },
        },
      ],
      tailscale: true,
    })
  );

const keysOf = (programs: readonly Sent[]) =>
  parsed(programs).map(({ key }) => key);

const waiting = (count: number) =>
  machine("edge-7", {
    rex: rex([
      {
        id: "s1",
        label: null,
        programs: [
          ...Array.from({ length: count }, () => program("claude", "blocked")),
          program("codex", "failed"),
        ],
      },
    ]),
  });

const fleet = {
  machines: [
    machine("edge-7", {
      rex: rex([
        {
          id: "s1",
          label: "api",
          programs: [program("claude", "working"), program("codex", "blocked")],
        },
      ]),
    }),
    machine("edge-9", {
      rex: rex([
        { id: "s1", label: null, programs: [program("claude", "failed")] },
      ]),
    }),
    machine("edge-3", { state: "offline" }),
  ],
};

const shown = (view: ReturnType<typeof fleetAgentsView>) =>
  view.groups
    .filter(({ agents }) => agents.length > 0)
    .map(
      ({ agents, status }) =>
        `${status}: ${agents.map((agent) => agent.machine).join(", ")}`
    );

describe("the fleet's agents", () => {
  test("every program Rex reports, with its machine, its session and its status", () => {
    expect(
      brief([
        machine("edge-7", {
          rex: rex([
            {
              id: "s1",
              label: "api refactor",
              programs: [
                program("codex", "blocked"),
                program("claude", "working"),
              ],
            },
            {
              id: "s2",
              label: "docs",
              programs: [program("opencode", "done")],
            },
          ]),
        }),
      ])
    ).toEqual([
      "edge-7 api refactor Codex blocked",
      "edge-7 api refactor Claude Code working",
      "edge-7 docs OpenCode done",
    ]);
  });

  test("a shell, an editor or a monitor Rex names no app or status for is not an agent, and is not counted", () => {
    const machines = [
      machine("edge-7", {
        rex: rex([
          {
            id: "s1",
            label: "api",
            programs: [
              program(null, null, { name: "zsh" }),
              program(null, null, { name: "/usr/bin/vim" }),
              program("claude", "blocked"),
              program(null, null, { name: "htop" }),
            ],
          },
        ]),
      }),
    ];

    expect(brief(machines)).toEqual(["edge-7 api Claude Code blocked"]);
    expect(waitingCount({ machines })).toBe(1);
  });

  test("a program Rex gives a status but no app is an agent, named by its file", () => {
    expect(
      brief([
        machine("edge-7", {
          rex: rex([
            {
              id: "s1",
              label: null,
              programs: [program(null, "working", { name: "my-agent" })],
            },
          ]),
        }),
      ])
    ).toEqual(["edge-7 - my-agent working"]);
  });

  test("never has an empty name, whatever file name Rex sends", () => {
    expect(
      fleetAgents({
        machines: [
          machine("edge-7", {
            rex: rex([
              {
                id: "s1",
                label: null,
                programs: ["/usr/bin/", "/", ""].map((name) =>
                  program(null, "idle", { name })
                ),
              },
            ]),
          }),
        ],
      }).map(({ name }) => name)
    ).toEqual(["bin", "A program with no name", "A program with no name"]);
  });

  test("an agent whose status the page cannot read is unknown, not idle", () => {
    expect(
      brief([
        machine("edge-7", {
          rex: rex([
            { id: "s1", label: null, programs: [program("claude", null)] },
          ]),
        }),
      ])
    ).toEqual(["edge-7 - Claude Code unknown"]);
  });

  test("a session with no label keeps no label, and its id", () => {
    const [agent] = fleetAgents({
      machines: [
        machine("edge-7", {
          rex: rex([
            { id: "s9", label: null, programs: [program("codex", "idle")] },
          ]),
        }),
      ],
    });

    expect(agent?.session).toEqual({ id: "s9", label: null });
  });

  test("names an agent devbox knows by its name, any other app as Rex says it, and else by its file", () => {
    expect(
      fleetAgents({
        machines: [
          machine("edge-7", {
            rex: rex([
              {
                id: "s1",
                label: null,
                programs: [
                  program("agy", "working"),
                  program("aider", "working"),
                  program(null, "failed", { name: "/usr/local/bin/deploy" }),
                ],
              },
            ]),
          }),
        ],
      }).map(({ name }) => name)
    ).toEqual(["Antigravity CLI", "aider", "deploy"]);
  });

  test("a machine without Rex, or an offline one, shows no agents", () => {
    const sessions = [
      { id: "s1", label: "api", programs: [program("claude", "blocked")] },
    ];

    expect(
      brief([
        machine("edge-3", { rex: rex(sessions), state: "offline" }),
        machine("edge-5", { rex: null }),
        machine("edge-7", { rex: rex(sessions), state: "online" }),
      ])
    ).toEqual(["edge-7 api Claude Code blocked"]);
  });

  test("goes by machine name, edge-9 before edge-10, whatever order the hub lists them in", () => {
    const one = [
      { id: "s1", label: "a", programs: [program("claude", "idle")] },
    ];

    expect(
      brief([
        machine("edge-10", { rex: rex(one) }),
        machine("edge-9", { rex: rex(one) }),
      ])
    ).toEqual(["edge-9 a Claude Code idle", "edge-10 a Claude Code idle"]);
  });

  test("a program keeps its key when the one before it ends", () => {
    const claude = { app: "claude", block: "block:2", name: "claude" };

    const before = keysOf([
      { app: "codex", block: "block:1", name: "codex", status: "done" },
      { ...claude, status: "working" },
    ]);

    const after = keysOf([{ ...claude, status: "blocked" }]);

    expect(after[0]).toBe(before[1]);
  });

  test("a program with no block and one whose block is named as its place keep apart", () => {
    const agents = parsed([
      { app: "codex", name: "codex", status: "done" },
      { app: "claude", block: "0", name: "claude", status: "working" },
    ]);

    expect(agents.map(({ name }) => name)).toEqual(["Codex", "Claude Code"]);
    expect(new Set(agents.map(({ key }) => key)).size).toBe(2);
  });

  test("a status or a block the page cannot read is unknown, and the rest still shows", () => {
    expect(
      parsed([
        { app: "codex", block: 7, name: "codex", status: "asleep" },
        { app: "claude", name: "claude", status: "working" },
      ]).map(({ name, status }) => `${name} ${status}`)
    ).toEqual(["Codex unknown", "Claude Code working"]);
  });
});

describe("how many agents wait for you", () => {
  test("counts only those waiting, not those that failed", () => {
    expect(
      [0, 1, 3].map((count) => waitingCount({ machines: [waiting(count)] }))
    ).toEqual([0, 1, 3]);
  });
});

describe("why a machine shows no agents", () => {
  test("names offline machines, a Rex that is not running or sent nothing, and agents with no Rex", () => {
    const apps = [{ id: "herdr", running: false, version: "0.4.0" }];

    expect(
      silentSentences([
        machine("edge-3", { state: "offline" }),
        machine("edge-4", { state: "offline" }),
        machine("edge-5", {
          apps: [{ id: "rex", running: false, version: null }],
        }),
        machine("edge-6", {
          apps,
          installed: { agents: ["claude"], tools: null },
        }),
        machine("edge-8", { apps, installed: { agents: [], tools: null } }),
        machine("edge-9", {
          apps: [{ id: "rex", judged: false, running: false, version: null }],
        }),
        machine("mac-3", { installed: null }),
      ])
    ).toEqual([
      "edge-3 and edge-4 are offline, and the hub has no agents for machines it cannot reach.",
      "Rex is installed on edge-5 but not running.",
      "Rex is installed on edge-9, but the hub has no sessions from it.",
      "edge-6 has agents installed but no Rex, so the hub cannot see them run.",
    ]);
  });

  test("does not say a machine has no Rex when its spoke reports no apps", () => {
    expect(
      silentSentences([
        machine("edge-6", {
          apps: [],
          installed: { agents: ["claude"], tools: null },
        }),
      ])
    ).toEqual([
      "edge-6 has agents installed and reports no apps, so the hub cannot tell whether Rex is there.",
    ]);
  });

  test("names an offline machine with nothing installed, without saying it had agents", () => {
    expect(
      silentSentences([
        machine("edge-3", {
          apps: [],
          installed: { agents: [], tools: null },
          state: "offline",
        }),
      ])
    ).toEqual([
      "edge-3 is offline, and the hub has no agents for a machine it cannot reach.",
    ]);
  });

  test("a machine whose Rex answers is not named, even with no sessions", () => {
    expect(
      silentSentences([
        machine("edge-7", {
          installed: { agents: ["claude"], tools: null },
          rex: rex([]),
        }),
      ])
    ).toEqual([]);
  });
});

const empty = (...machines: Machine[]) =>
  fleetAgentsView({ machines }, null).empty;

describe("what the Agents page shows", () => {
  test("groups agents waiting, failed, working, done, idle, then unknown", () => {
    const view = fleetAgentsView(fleet, null);

    expect(view.groups.map(({ status }) => status)).toEqual([
      "blocked",
      "failed",
      "working",
      "done",
      "idle",
      "unknown",
    ]);
    expect(shown(view)).toEqual([
      "blocked: edge-7",
      "failed: edge-9",
      "working: edge-7",
    ]);
    expect(view.count).toBe(3);
    expect(view.empty).toBeNull();
  });

  test("shows one machine's agents for its name", () => {
    const view = fleetAgentsView(fleet, "edge-9");

    expect(shown(view)).toEqual(["failed: edge-9"]);
    expect(view.machine).toBe("edge-9");
  });

  test("reads a machine's name without its case, as the machine's own page does", () => {
    const view = fleetAgentsView(fleet, "EDGE-9");

    expect(shown(view)).toEqual(["failed: edge-9"]);
    expect(view.machine).toBe("edge-9");
    expect(view.unknown).toBeNull();
  });

  test("a name the hub does not know shows every machine, and says so", () => {
    const view = fleetAgentsView(fleet, "edge-99");

    expect(view.unknown).toBe("edge-99");
    expect(view.machine).toBeNull();
    expect(view.count).toBe(3);
  });

  test("a machine with nothing to show says so, with why", () => {
    const view = fleetAgentsView(fleet, "edge-3");

    expect(view.count).toBe(0);
    expect(view.empty).toBe(
      "edge-3 is offline, and the hub has no agents for a machine it cannot reach."
    );
  });

  test("no machine with Rex says so, and where to turn it on once there is a machine to do it on", () => {
    expect(fleetAgentsView({ machines: [machine("edge-5")] }, null).empty).toBe(
      "No machine reports Rex, so the hub sees no agents. Tick Rex under a machine’s Workspace."
    );
    expect(fleetAgentsView({ machines: [] }, null).empty).toBe(
      "No machine reports Rex, so the hub sees no agents."
    );
  });

  test("Rex with no session, or sessions with no agent in them, says which, for one machine or several", () => {
    const shell = { app: null, name: "zsh", status: null };

    expect(empty(machine("edge-7", { rex: rex([]) }))).toBe(
      "Rex reports no open session on edge-7."
    );
    expect(
      empty(
        machine("edge-7", { rex: rex([]) }),
        machine("edge-9", { rex: rex([]) })
      )
    ).toBe("Rex reports no open session on edge-7 and edge-9.");
    expect(
      empty(
        machine("edge-7", {
          rex: rex([{ id: "s1", label: null, programs: [shell] }]),
        }),
        machine("edge-9", { rex: rex([]) })
      )
    ).toBe("Rex reports no agent on edge-7 and edge-9.");
  });

  test("one machine with no Rex and no reason to have one says so", () => {
    expect(
      fleetAgentsView({ machines: [machine("edge-5")] }, "edge-5").empty
    ).toBe("edge-5 reports no Rex, so the hub sees no agents there.");
  });
});

const TEAM = fleetAgents({
  machines: [
    machine("edge-7", {
      rex: rex([
        {
          id: "s1",
          label: "api refactor",
          programs: [program("codex", "blocked"), program("claude", "done")],
        },
      ]),
    }),
    machine("mac-3", {
      rex: rex([
        { id: "s1", label: null, programs: [program("claude", "working")] },
      ]),
    }),
  ],
});

const tabsOf = (current: Parameters<typeof agentTabs>[1]) =>
  agentTabs(TEAM, current).map(({ count, key }) => `${key} ${count}`);

describe("the Agents page's tabs", () => {
  test("offer every agent, then Waiting, Working and Idle always, and another status only while it holds one", () => {
    expect(tabsOf(null)).toEqual([
      "all 3",
      "blocked 1",
      "working 1",
      "done 1",
      "idle 0",
    ]);
  });

  test("keep the tab the address names, though it holds none", () => {
    expect(tabsOf("failed")).toEqual([
      "all 3",
      "blocked 1",
      "failed 0",
      "working 1",
      "done 1",
      "idle 0",
    ]);
  });
});

const found = (query: string) =>
  agentsFound(TEAM, query).map(({ machine: name, name: agent }) =>
    [name, agent].join(" ")
  );

describe("a search of the agents", () => {
  test("finds agents by their name, their session or their machine, whatever the case", () => {
    expect(found(" CLAUDE ")).toEqual([
      "edge-7 Claude Code",
      "mac-3 Claude Code",
    ]);
    expect(found("refactor")).toEqual(["edge-7 Codex", "edge-7 Claude Code"]);
    expect(found("mac")).toEqual(["mac-3 Claude Code"]);
    expect(found("")).toHaveLength(3);
    expect(found("grok")).toEqual([]);
  });
});
