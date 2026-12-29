import { describe, expect, test } from "bun:test";

import {
  fleetAgentsView,
  machineAgents,
  silentSentences,
  waitingCount,
} from "@/lib/agents";
import { appsOf } from "@/lib/apps";
import { agentsAtWork } from "@/lib/home";
import { isTailscaleOnly, snapshotSchema, threadLink } from "@/lib/machines";
import type { Machine, Rex } from "@/lib/machines";

import { manyAccounts, threadsAtWork, UNKNOWN_DATABASE } from "../dev/t3-work";
import { machine } from "./support/machine";

const NOW = Date.parse("2026-12-28T09:00:00Z");

const REX = {
  dnsName: null,
  sessions: [
    {
      id: "s1",
      label: "api",
      programs: [{ app: "claude", name: "claude", status: "blocked" }],
    },
  ],
  startedAt: "2026-12-28T08:00:00Z",
  version: "0.1.0",
} satisfies Rex;

const sent = (over = {}) => {
  const [parsed] = snapshotSchema.parse({
    generatedAt: "2026-12-28T09:00:00Z",
    history: {
      sampleSeconds: 60,
      startedAt: "2026-12-28T08:00:00Z",
      states: {},
    },
    machines: [
      {
        ...machine("edge-7"),
        t3: {
          environmentId: "env-7",
          label: "edge-7",
          latencyMs: 9,
          link: null,
          url: null,
          version: "0.1.19",
        },
        ...over,
      },
    ],
    tailscale: true,
  }).machines;

  if (parsed === undefined) {
    throw new Error("the page parsed no machine");
  }

  return parsed satisfies Machine;
};

const busy = (over = {}) =>
  sent({ accounts: manyAccounts(NOW), t3Work: threadsAtWork(NOW), ...over });

const withThreads = (threads: readonly object[]) =>
  sent({ t3Work: { counts: { idle: threads.length }, threads } });

const THREAD = {
  account: null,
  id: "t1",
  model: null,
  parent: null,
  project: null,
  pullRequest: null,
  status: "idle",
  title: "Tidy up",
  updatedAt: "2026-12-28T09:00:00Z",
};

describe("T3 Code's threads among the agents", () => {
  test("come after Rex's on the same machine, each with its title, status and the agent its account is for", () => {
    expect(
      machineAgents(busy({ rex: REX })).map(
        ({ name, session, status, thread }) =>
          `${name}, ${session.label}, ${status}, ${thread?.account?.name ?? "in Rex"}`
      )
    ).toEqual([
      "Claude Code, api, blocked, in Rex",
      "Claude Code, Choose how invites expire, blocked, Claude 1",
      "Codex, Sign the staging box in, blocked, Codex 1",
      "Claude Code, Show every agent on one page, working, Claude 3",
      "Codex, Review the agents page, working, Codex 2",
      "Claude Code, Test the agents page, working, Claude 5",
      "Claude Code, Move the site to the new domain, failed, Claude 7",
      "Claude Code, Cut the bundle in half, idle, Claude 2",
      "Claude Code, New thread, idle, Claude 1",
    ]);
  });

  test("count for the sidebar and Home, and not as Rex's own trouble on the machine's page", () => {
    const both = busy({ rex: REX });

    expect(waitingCount({ machines: [both] })).toBe(3);
    expect(agentsAtWork(both)).toBe("3 agents waiting, 3 working");
    expect(appsOf(both).find(({ id }) => id === "rex")?.attention).toHaveLength(
      1
    );
  });

  test("do not show for an offline machine, nor for one that could not read them", () => {
    expect(machineAgents(busy({ state: "offline" }))).toEqual([]);

    const unknown = sent({ t3Work: UNKNOWN_DATABASE });
    expect(machineAgents(unknown)).toEqual([]);
    expect(unknown.t3Work?.unread).toBe("unknown-database");
  });

  test("have an id of their own on each machine, and the link T3 Code opens them with, where it said its id", () => {
    const [agent] = machineAgents(withThreads([{ ...THREAD, id: "a b/c" }]));

    expect(agent?.link).toBe("https://app.t3.codes/threads/env-7/a%20b%2Fc");
    expect(threadLink(machine("edge-7"), THREAD)).toBeNull();
  });

  test("keep the threads the page can read when one is broken or says a status it does not know", () => {
    const parsed = withThreads([
      { ...THREAD, title: 7 },
      { ...THREAD, id: "t2", pullRequest: "214", status: "dreaming" },
      { ...THREAD, account: "cursor", id: "t3" },
    ]);

    expect(
      machineAgents(parsed).map(({ name, status }) => `${name} ${status}`)
    ).toEqual(["An agent in T3 Code unknown", "cursor idle"]);
    expect(parsed.t3Work?.more).toBe(1);
  });

  test("leave a machine as it was when neither is sent, or neither can be read", () => {
    for (const nothing of [undefined, null, "soon"]) {
      const parsed = sent({ t3Work: nothing });
      expect(parsed.t3Work).toBeUndefined();
      expect(parsed.accounts).toBeUndefined();
      expect(machineAgents(parsed)).toEqual([]);
    }
  });

  test("tell a machine from one only Tailscale knows", () => {
    const tailscale = {
      dns: "edge-7.tail1234.ts.net",
      ip: "tailscale-ip-7",
      lastSeen: null,
      online: true,
      os: "linux",
    };

    const peer = machine("edge-7", { spoke: null, tailscale });
    expect(isTailscaleOnly(peer)).toBe(true);
    expect(isTailscaleOnly({ ...peer, accounts: [] })).toBe(false);
  });
});

describe("a machine whose T3 Code answers and has no Rex", () => {
  const quiet = {
    ...sent({ t3Work: { counts: {}, threads: [] } }),
    apps: [{ id: "herdr", running: false, version: null }],
    installed: { agents: ["claude" as const], tools: null },
  };

  test("is not named as one whose agents the hub cannot see", () => {
    expect(silentSentences([quiet])).toEqual([]);
  });

  test("says T3 Code has no open thread when it has none", () => {
    expect(fleetAgentsView({ machines: [quiet] }, null).empty).toBe(
      "T3 Code has no open thread on edge-7."
    );
  });

  test("says no agent is installed when it has T3 Code alone, unless another machine has one", () => {
    const bare = { ...quiet, installed: { agents: [], tools: null } };

    expect(fleetAgentsView({ machines: [bare] }, "edge-7").empty).toBe(
      "No coding agent is installed on edge-7. Add one from the Marketplace."
    );
    expect(
      fleetAgentsView({ machines: [bare, { ...quiet, name: "mac-3" }] }, null)
        .empty
    ).toBe("T3 Code has no open thread on edge-7 and mac-3.");
  });
});

describe("the fake hub's threads and accounts", () => {
  test("hold ten Claude accounts and two Codex, one signed out and one at 96 percent, and a thread at every status", () => {
    const { accounts = [], t3Work } = busy();
    const drivers = accounts.map(({ driver }) => driver);

    expect(drivers.filter((each) => each === "claudeAgent")).toHaveLength(10);
    expect(drivers.filter((each) => each === "codex")).toHaveLength(2);
    expect(accounts.filter(({ signedIn }) => signedIn === false)).toHaveLength(
      1
    );
    expect(
      accounts.flatMap(({ limits }) => limits.map((each) => each.usedPercent))
    ).toContain(96);
    expect(new Set(t3Work?.threads.map(({ status }) => status))).toEqual(
      new Set(["waiting", "running", "failed", "idle"])
    );
    expect(t3Work?.more).toBe(7);
  });
});
