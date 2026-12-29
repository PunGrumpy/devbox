import { describe, expect, test } from "bun:test";

import {
  agentsLeftOut,
  fleetAgentsView,
  machineAgents,
  silentSentences,
  waitingCount,
} from "@/lib/agents";
import type { FleetAgent } from "@/lib/agents";
import { appsOf } from "@/lib/apps";
import { agentsAtWork, latelyOf } from "@/lib/home";
import { isTailscaleOnly, snapshotSchema } from "@/lib/machines";
import type { Machine, OtherAgents, Rex } from "@/lib/machines";
import { rowLink, titleOf, whereHere, whereOf, workFound } from "@/lib/work";

import { agentsBesideRex, agentsInEveryApp } from "../dev/other-agents";
import { manyAccounts, threadsAtWork, UNKNOWN_DATABASE } from "../dev/t3-work";
import { machine } from "./support/machine";

const NOW = Date.parse("2026-12-28T09:00:00Z");

type Agent = OtherAgents["agents"][number];

const agent = (over: Partial<Agent> = {}) =>
  ({
    account: null,
    agent: "claude",
    app: "herdr",
    id: "a1",
    place: "Checkout",
    project: "shop",
    status: "waiting",
    title: "Round the totals",
    updatedAt: "2026-12-28T08:56:00Z",
    ...over,
  }) satisfies Agent;

const sent = (over = {}) => {
  const [parsed] = snapshotSchema.parse({
    generatedAt: "2026-12-28T09:00:00Z",
    history: {
      sampleSeconds: 60,
      startedAt: "2026-12-28T08:00:00Z",
      states: {},
    },
    machines: [{ ...machine("edge-7"), ...over }],
    tailscale: true,
  }).machines;

  if (parsed === undefined) {
    throw new Error("the page parsed no machine");
  }

  return parsed satisfies Machine;
};

const running = (agents: readonly unknown[], over = {}) =>
  sent({ otherAgents: { agents, counts: {} }, ...over });

const only = (over: Partial<Agent> = {}, beside = {}) => {
  const [first] = machineAgents(running([agent(over)], beside));

  if (first === undefined) {
    throw new Error("the machine has no agent");
  }

  return first;
};

const said = (each: FleetAgent) => `${titleOf(each)}: ${whereOf(each)}`;

const REX = {
  dnsName: null,
  sessions: [
    {
      id: "s1",
      label: "api",
      programs: [
        { app: "claude", block: "block:1", name: "claude", status: "blocked" },
        { app: "aider", block: "block:2", name: "aider", status: "working" },
      ],
    },
  ],
  startedAt: "2026-12-28T08:00:00Z",
  version: "0.1.0",
} satisfies Rex;

const T3 = {
  environmentId: "env-7",
  label: "edge-7",
  latencyMs: 9,
  link: null,
  url: "https://edge-7.tail1234.ts.net",
  version: "0.1.19",
};

describe("an agent T3 Code does not run", () => {
  test.each([
    [{}, "Round the totals: shop in herdr on edge-7, workspace Checkout"],
    [
      { app: "orca", place: "fix-login" },
      "Round the totals: shop in Orca on edge-7, worktree fix-login",
    ],
    [
      { app: "tmux", place: "night" },
      "Round the totals: shop in tmux on edge-7, session night",
    ],
    [
      { app: "terminal", place: null },
      "Round the totals: shop in a terminal on edge-7",
    ],
    [
      { app: "terminal", place: null, project: null, title: null },
      "Claude Code: A terminal on edge-7",
    ],
    [
      { app: "vscode", place: null, project: null },
      "Round the totals: Claude Code in VS Code on edge-7",
    ],
    [{ app: null, place: null, title: null }, "Claude Code: shop on edge-7"],
    [
      { app: null, place: null, project: null, title: null },
      "Claude Code: On edge-7",
    ],
    [
      { agent: "aider", app: "warp", place: "left", title: " " },
      "aider: shop in warp on edge-7, left",
    ],
  ] as const)("says what it is at and where to find it: %j", (over, text) => {
    expect(said(only(over))).toBe(text);
  });

  test("says where it is without the machine's name on that machine's own page", () => {
    expect(whereHere(only())).toBe("shop in herdr, workspace Checkout");
    expect(whereHere(only({ app: null, place: null, project: null }))).toBe(
      "Claude Code"
    );
  });

  test("leads to its machine, and to T3 Code from a terminal there", () => {
    const onMachine = { href: "#/machines/edge-7", isAway: false };

    expect(rowLink(only({}, { t3: T3 }))).toEqual(onMachine);
    expect(rowLink(only({ app: "t3" }))).toEqual(onMachine);
    expect(rowLink(only({ app: "t3" }, { t3: T3 }))).toEqual({
      href: T3.url,
      isAway: true,
    });
  });

  test("runs on the account T3 Code knows by a name, or on the one its home is named after", () => {
    const accounts = manyAccounts(NOW);

    expect(only({ account: "codex_2" }, { accounts }).account).toBe("Codex 2");
    expect(only({ account: "nights" }, { accounts }).account).toBe("nights");
    expect(only().account).toBeNull();
  });

  test.each(["herdr", "checkout", "SHOP", "nights", "totals", "claude code"])(
    "is found by %s",
    (query) => {
      const agents = [
        only({ account: "nights" }),
        only({
          agent: "codex",
          app: "terminal",
          place: null,
          project: "infra",
          title: "Renew it",
        }),
      ];

      expect(
        workFound(agents, query).map(({ agent: found }) => titleOf(found))
      ).toEqual(["Round the totals"]);
    }
  );
});

describe("the agents of a machine, in whatever app", () => {
  test("come once each: Rex's own, the others, then T3 Code's threads", () => {
    const all = machineAgents(
      running([agent({ app: "rex", block: "block:1", place: "api" })], {
        rex: REX,
        t3Work: threadsAtWork(NOW),
      })
    );

    expect(all.slice(0, 3).map(said)).toEqual([
      "api: aider in Rex on edge-7",
      "Round the totals: shop in Rex on edge-7, session api",
      "Choose how invites expire: devbox in T3 Code on edge-7",
    ]);
    expect(all).toHaveLength(10);
    expect(new Set(all.map(({ key }) => key)).size).toBe(10);
  });

  test("keep Rex's name for one in Rex that has none of its own", () => {
    expect(said(only({ app: "rex", place: "api", title: null }))).toBe(
      "api: shop in Rex on edge-7"
    );
  });

  test("count as waiting and as working wherever the hub counts agents", () => {
    const busy = running([
      agent(),
      agent({ id: "a2", status: "running" }),
      agent({ id: "a3", status: "unknown" }),
    ]);

    expect(waitingCount({ machines: [busy] })).toBe(1);
    expect(agentsAtWork(busy)).toBe("1 agent waiting, 1 working");
    expect(latelyOf(busy).agents.map(({ status }) => status)).toEqual([
      "blocked",
      "working",
    ]);
  });

  test("leave what Rex itself needs of a person as it was", () => {
    const both = running([agent({ app: "rex", block: "block:1" })], {
      rex: REX,
    });

    expect(appsOf(both).find(({ id }) => id === "rex")?.attention).toHaveLength(
      1
    );
  });

  test("are none while the machine is offline", () => {
    const gone = running([agent()], { state: "offline" });

    expect(machineAgents(gone)).toEqual([]);
    expect(silentSentences([gone])).toHaveLength(1);
  });
});

describe("a machine and a hub of different ages", () => {
  test("a machine that says nothing of them, or nothing the page can read, is as it was", () => {
    for (const nothing of [undefined, null, "soon", 7]) {
      const parsed = sent({ otherAgents: nothing, rex: REX });

      expect(parsed.otherAgents).toBeUndefined();
      expect(machineAgents(parsed).map(said)).toEqual([
        "api: Claude Code in Rex on edge-7",
        "api: aider in Rex on edge-7",
      ]);
    }
  });

  test("a newer machine's agents show as far as the page knows them", () => {
    const parsed = running([
      { ...agent(), id: 7 },
      { ...agent(), agent: null },
      "later",
      { agent: "claude", id: "a2" },
      { ...agent({ id: "a3" }), app: 3, later: {}, status: "dreaming" },
    ]);

    expect(machineAgents(parsed).map(said)).toEqual([
      "Claude Code: On edge-7",
      "Round the totals: shop on edge-7, Checkout",
    ]);
    expect(machineAgents(parsed).map(({ status }) => status)).toEqual([
      "unknown",
      "unknown",
    ]);
  });

  test("a machine that only says this much is not one Tailscale alone knows", () => {
    const tailscale = {
      dns: "edge-7.tail1234.ts.net",
      ip: "tailscale-ip-7",
      lastSeen: null,
      online: true,
      os: "linux",
    };

    const peer = machine("edge-7", { spoke: null, tailscale });

    expect(isTailscaleOnly(peer)).toBe(true);
    expect(
      isTailscaleOnly({ ...peer, otherAgents: { agents: [], more: 0 } })
    ).toBe(false);
  });
});

describe("a machine whose devbox looks for agents", () => {
  const quiet = running([], {
    installed: { agents: ["claude"], tools: null },
  });

  test("is never named as one that hides its agents, whatever it says of Rex", () => {
    const stopped = {
      ...quiet,
      apps: [{ id: "rex", running: false, version: null }],
    };

    expect(silentSentences([quiet, stopped])).toEqual([]);
  });

  test("says it found none, and whose it looks at", () => {
    const none =
      "devbox finds no agent on edge-7. It looks only at what its own user runs.";

    expect(fleetAgentsView({ machines: [quiet] }, null).empty).toBe(none);
    expect(fleetAgentsView({ machines: [quiet] }, "edge-7").empty).toBe(none);
  });

  test("says T3 Code's threads cannot be read only while it shows no other agent", () => {
    const unread = { t3Work: UNKNOWN_DATABASE };

    expect(silentSentences([running([], unread)])).toEqual([
      "devbox on edge-7 cannot read the threads in T3 Code there, so the hub does not show them.",
    ]);
    expect(silentSentences([running([agent()], unread)])).toEqual([]);
  });
});

const cut = (name: string, waiting: number, state = "online") => ({
  ...sent({
    otherAgents: { agents: [agent()], counts: { idle: 3, waiting } },
    state,
  }),
  name,
});

describe("the agents a machine left out", () => {
  test("are counted in one line, by machine", () => {
    expect(
      agentsLeftOut([cut("edge-7", 1282), cut("edge-9", 1), running([])])
    ).toBe(
      "Not listed here: 1,284 on edge-7 and 3 on edge-9. A machine lists those that wait for you first."
    );
  });

  test("are not mentioned where there are none, or while the machine is offline", () => {
    expect(
      agentsLeftOut([running([agent()]), cut("edge-7", 9, "offline"), sent()])
    ).toBeNull();
  });
});

describe("the fake hub's agents outside T3 Code", () => {
  test("hold every status a machine reports of them, and one that Rex knows too", () => {
    const { agents } = agentsInEveryApp(NOW);

    expect(new Set(agents.map(({ status }) => status))).toEqual(
      new Set(["waiting", "running", "unknown", "idle"])
    );
    expect(
      agentsBesideRex(NOW).agents.filter(({ app }) => app === "rex")
    ).toHaveLength(1);
  });
});
