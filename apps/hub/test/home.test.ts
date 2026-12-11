import { describe, expect, test } from "bun:test";

import type { Item } from "@/lib/attention";
import {
  agentsAtWork,
  greeting,
  homeSentence,
  PERCENT_AXIS,
  topByCpu,
  updatesWaiting,
} from "@/lib/home";
import type { Machine } from "@/lib/machines";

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

const withAgents = (
  name: string,
  statuses: readonly ("blocked" | "working" | "idle")[]
) =>
  machine(name, {
    rex: {
      dnsName: null,
      sessions: [
        {
          id: "s1",
          label: "api",
          programs: statuses.map((status) => ({
            app: "codex",
            name: "codex",
            status,
          })),
        },
      ],
      startedAt: "2026-12-02T08:00:00Z",
      version: "0.1.0",
    },
  });

const offline = (name: string) =>
  ({
    at: null,
    for: "2h",
    kind: "offline",
    machine: name,
    severity: "warning",
  }) satisfies Item;

const restarting = (name: string) =>
  ({
    at: null,
    kind: "unit",
    machine: name,
    severity: "warning",
    unit: "t3code.service",
  }) satisfies Item;

const agentItem = (name: string) =>
  ({
    at: null,
    key: "s1",
    kind: "agent",
    machine: name,
    severity: "urgent",
    sentence: "Codex in api is waiting for you",
  }) satisfies Item;

describe("the Overview's greeting", () => {
  test.each([
    [5, "Good morning"],
    [11, "Good morning"],
    [12, "Good afternoon"],
    [17, "Good afternoon"],
    [18, "Good evening"],
    [23, "Good evening"],
    [0, "Good evening"],
    [4, "Good evening"],
  ])("at %i o'clock says %s", (hour, said) => {
    expect(greeting(hour)).toBe(said);
  });
});

describe("the Overview's one sentence", () => {
  test("says nothing needs you when every machine is online and nothing is raised", () => {
    expect(homeSentence([machine("edge-7"), machine("build-2")], [])).toBe(
      "2 machines, all online. Nothing needs you."
    );
  });

  test("says how many machines are offline, and counts that once", () => {
    const fleet = [
      machine("edge-7"),
      machine("lab-3", { state: "offline" }),
      machine("box-6", { state: "offline" }),
    ];

    expect(homeSentence(fleet, [offline("lab-3"), offline("box-6")])).toBe(
      "3 machines, 2 offline."
    );
  });

  test("says how many agents wait for you, and counts their items once", () => {
    const fleet = [withAgents("edge-7", ["blocked", "working"])];

    expect(homeSentence(fleet, [agentItem("edge-7")])).toBe(
      "1 machine, online. 1 agent is waiting for you."
    );
    expect(
      homeSentence([withAgents("edge-7", ["blocked", "blocked", "idle"])], [])
    ).toBe("1 machine, online. 2 agents are waiting for you.");
  });

  test("counts what else needs a look, as other things after offline machines or waiting agents", () => {
    expect(homeSentence([machine("edge-7")], [restarting("edge-7")])).toBe(
      "1 machine, online. 1 thing needs a look."
    );

    expect(
      homeSentence(
        [machine("edge-7"), machine("lab-3", { state: "offline" })],
        [offline("lab-3"), restarting("edge-7"), restarting("edge-7")]
      )
    ).toBe("2 machines, 1 offline. 2 other things need a look.");
  });

  test("says when every machine is offline", () => {
    expect(
      homeSentence([machine("lab-3", { state: "offline" })], [offline("lab-3")])
    ).toBe("1 machine, offline.");
    expect(
      homeSentence(
        [
          machine("lab-3", { state: "offline" }),
          machine("box-6", { state: "offline" }),
        ],
        []
      )
    ).toBe("2 machines, all offline.");
  });

  test("says the hub knows no machines before any reports", () => {
    expect(homeSentence([], [])).toBe("The hub knows no machines yet.");
  });
});

const GB = 1024 ** 3;

const busy = (name: string, cpu: number | null, over: Partial<Machine> = {}) =>
  machine(name, {
    vitals: {
      cpu,
      disk: { total: 100 * GB, used: 10 * GB },
      load: 0.2,
      memory: { total: 8 * GB, used: 2 * GB },
      network: null,
    },
    ...over,
  });

describe("the Top 5 by CPU chart", () => {
  test("stands the five busiest machines on a 0 to 100% axis, busiest first", () => {
    const fleet = [
      busy("a-1", 12),
      busy("b-2", 64),
      busy("c-3", 3.4),
      busy("d-4", 88),
      busy("e-5", 97),
      busy("f-6", 41),
    ];

    expect(PERCENT_AXIS).toEqual([100, 75, 50, 25, 0]);
    expect(topByCpu(fleet)).toEqual([
      { height: 97, level: "high", name: "e-5", text: "97%" },
      { height: 88, level: "warning", name: "d-4", text: "88%" },
      { height: 64, level: "ok", name: "b-2", text: "64%" },
      { height: 41, level: "ok", name: "f-6", text: "41%" },
      { height: 12, level: "ok", name: "a-1", text: "12%" },
    ]);
  });

  test("leaves out a machine that is offline or reports no CPU, and orders a tie by name", () => {
    const fleet = [
      busy("node-10", 30),
      busy("node-9", 30),
      busy("lab-3", 99, { state: "offline" }),
      busy("old-1", null),
      machine("bare-2"),
    ];

    expect(topByCpu(fleet).map(({ name }) => name)).toEqual([
      "node-9",
      "node-10",
    ]);
  });

  test("keeps a bar on its axis past either end", () => {
    expect(
      topByCpu([busy("hot-1", 104), busy("cold-2", -2)]).map(
        ({ height, text }) => [height, text]
      )
    ).toEqual([
      [100, "104%"],
      [0, "0%"],
    ]);
  });

  test("draws nothing when no machine reports its CPU", () => {
    expect(topByCpu([machine("edge-7"), busy("old-1", null)])).toEqual([]);
  });
});

describe("the Agents panel", () => {
  test("names the agents waiting for you and those working, and none at rest", () => {
    const { waiting, working } = agentsAtWork([
      withAgents("edge-7", ["blocked", "working", "idle"]),
      withAgents("build-2", ["working"]),
      { ...withAgents("lab-3", ["blocked"]), state: "offline" },
    ]);

    expect(waiting.map(({ machine: name }) => name)).toEqual(["edge-7"]);
    expect(working.map(({ machine: name }) => name)).toEqual([
      "build-2",
      "edge-7",
    ]);
  });
});

const updating = (
  name: string,
  updates: { pending: number; reboot?: boolean; security: number } | null
) =>
  machine(name, {
    host: {
      disks: [],
      ports: [],
      processes: [],
      receivedAt: "2026-12-02T10:00:00Z",
      root: true,
      services: [],
      swap: null,
      updates:
        updates === null
          ? null
          : {
              checkedAt: "2026-12-02T09:00:00Z",
              pending: updates.pending,
              rebootRequired: updates.reboot ?? false,
              security: updates.security,
            },
    },
  });

describe("the Updates panel", () => {
  test("lists the machines with updates waiting, the most for security first, and adds them up", () => {
    const view = updatesWaiting([
      updating("edge-7", { pending: 14, security: 0 }),
      updating("build-2", { pending: 6, reboot: true, security: 4 }),
      updating("node-8", { pending: 0, security: 0 }),
      updating("core-4", { pending: 20, security: 4 }),
    ]);

    expect(view.machines.map(({ name }) => name)).toEqual([
      "core-4",
      "build-2",
      "edge-7",
    ]);
    expect(view.machines[1]).toEqual({
      name: "build-2",
      pending: 6,
      reboot: true,
      security: 4,
    });
    expect(view.pending).toBe(40);
    expect(view.security).toBe(8);
    expect(view.reporting).toBe(4);
  });

  test("leaves out a machine that sends no count of its updates", () => {
    const view = updatesWaiting([
      updating("edge-7", null),
      machine("win-1"),
      updating("node-8", { pending: 2, security: 1 }),
    ]);

    expect(view.machines.map(({ name }) => name)).toEqual(["node-8"]);
    expect(view.reporting).toBe(1);
  });
});
