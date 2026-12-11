import { describe, expect, test } from "bun:test";

import type { Item } from "@/lib/attention";
import { greeting, homeSentence } from "@/lib/home";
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
