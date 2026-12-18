import { describe, expect, test } from "bun:test";

import type { Item, Severity } from "@/lib/attention";
import { agentsAtWork, HOME_SHOWS, homeFleet, homeSentence } from "@/lib/home";
import type { HomeShow } from "@/lib/home";
import type { Machine } from "@/lib/machines";
import type { Row } from "@/lib/table";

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

const row = (name: string, over: Partial<Machine> = {}) =>
  ({ held: null, machine: machine(name, over), month: null }) satisfies Row;

const restarting = (name: string, severity: Severity, unit = "a.service") =>
  ({ at: null, kind: "unit", machine: name, severity, unit }) satisfies Item;

const namesOf = (rows: readonly { row: Row }[]) =>
  rows.map((each) => each.row.machine.name);

describe("the fleet on Home", () => {
  const rows = [
    row("build-2"),
    row("edge-7"),
    row("lab-3", { state: "offline" }),
    row("mini-5"),
  ];

  const items = [
    restarting("edge-7", "urgent"),
    restarting("lab-3", "warning"),
    restarting("build-2", "info"),
    restarting("edge-7", "info", "b.service"),
  ];

  test("gives every machine a card, those that need a look first in the order their worst things come", () => {
    const cards = homeFleet(rows, items);

    expect(namesOf(cards)).toEqual(["edge-7", "lab-3", "build-2", "mini-5"]);
    expect(cards.at(-1)?.item).toBeNull();
  });

  test("says the worst thing about a machine, and how many more there are", () => {
    const cards = homeFleet(rows, items);

    expect(cards[0]?.item).toEqual(restarting("edge-7", "urgent"));
    expect(cards.map(({ more }) => more)).toEqual([1, 0, 0, 0]);
  });

  test("tells apart the cards each of Home's choices shows", () => {
    const cards = homeFleet(rows, items);

    const shownBy = (show: HomeShow) => namesOf(cards.filter(HOME_SHOWS[show]));

    expect(shownBy("all")).toHaveLength(4);
    expect(shownBy("look")).toEqual(["edge-7", "lab-3", "build-2"]);
    expect(shownBy("offline")).toEqual(["lab-3"]);
  });
});

describe("Home's one sentence", () => {
  test("says how many machines need a look", () => {
    expect(homeSentence(0)).toBe("Nothing needs you.");
    expect(homeSentence(1)).toBe("1 machine needs a look.");
    expect(homeSentence(7)).toBe("7 machines need a look.");
  });
});

const withAgents = (...statuses: readonly ("blocked" | "working" | "idle")[]) =>
  machine("edge-7", {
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

describe("what a machine's agents are at", () => {
  test("names those waiting for you before those working", () => {
    expect(agentsAtWork(withAgents("working", "blocked", "working"))).toBe(
      "1 agent waiting, 2 working"
    );
    expect(agentsAtWork(withAgents("blocked", "blocked"))).toBe(
      "2 agents waiting"
    );
    expect(agentsAtWork(withAgents("working"))).toBe("1 agent working");
  });

  test("says nothing of agents at rest, or of a machine with none", () => {
    expect(agentsAtWork(withAgents("idle"))).toBeNull();
    expect(agentsAtWork(machine("edge-7"))).toBeNull();
  });
});
