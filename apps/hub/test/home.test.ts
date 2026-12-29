import { describe, expect, test } from "bun:test";

import type { Item, Severity } from "@/lib/attention";
import {
  agentsAtWork,
  homeBands,
  homeFigures,
  homeFleet,
  lastOf,
  latelyOf,
} from "@/lib/home";
import type { Machine } from "@/lib/machines";
import { tableRows, usageOf } from "@/lib/table";
import type { Row } from "@/lib/table";

import { machine } from "./support/machine";

const row = (name: string, over: Partial<Machine> = {}) =>
  ({ held: null, machine: machine(name, over), month: null }) satisfies Row;

const restarting = (name: string, severity: Severity, unit = "a.service") =>
  ({
    at: null,
    journal: false,
    kind: "unit",
    machine: name,
    severity,
    unit,
  }) satisfies Item;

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

  test("puts each machine in one band, those offline after those that answer, and leaves out a band that holds none", () => {
    const bands = homeBands(homeFleet(rows, items));

    expect(bands.map(({ cards, title }) => [title, namesOf(cards)])).toEqual([
      ["Needs a look", ["edge-7", "build-2", "lab-3"]],
      ["Nothing needs a look", ["mini-5"]],
    ]);

    expect(
      homeBands(homeFleet([row("mini-5")], [])).map(({ title }) => title)
    ).toEqual(["Nothing needs a look"]);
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

const run = (id: string, status = "ok", what = "update") => ({
  endedAt: null,
  startedAt: `2026-12-0${id}T08:00:00Z`,
  tail: [],
  id,
  status,
  what,
});

describe("what a machine did last", () => {
  test("is its agents at work, before any run or backup", () => {
    expect(lastOf({ ...withAgents("working"), runs: [run("1")] })).toEqual({
      at: null,
      kind: "agent",
      said: "1 agent working",
    });
  });

  test("is its newest run, and how that went when it did not end well", () => {
    expect(lastOf(machine("edge-7", { runs: [run("1"), run("2")] }))).toEqual({
      at: "2026-12-02T08:00:00Z",
      kind: "run",
      said: "Updated devbox",
    });
    expect(
      lastOf(machine("edge-7", { runs: [run("3", "failed", "tunnel")] }))?.said
    ).toBe("Published: Failed");
  });

  test("is its last backup that worked, for a machine with no run", () => {
    expect(
      lastOf(
        machine("edge-7", {
          backup: {
            at: "2026-12-03T00:00:00Z",
            last: "failed",
            workedAt: "2026-12-01T00:00:00Z",
          },
        })
      )
    ).toEqual({
      at: "2026-12-01T00:00:00Z",
      kind: "backup",
      said: "Backed up",
    });
  });

  test("is nothing for an offline machine, or one that reports none of them", () => {
    expect(
      lastOf(machine("edge-7", { runs: [run("1")], state: "offline" }))
    ).toBeNull();
    expect(lastOf(machine("edge-7"))).toBeNull();
  });
});

describe("what Home's row says a machine did last", () => {
  const backedUp = row("node-8", {
    backup: { at: "2026-12-01T00:00:00Z", last: "ok" },
  });

  const stale = {
    at: null,
    isAskable: true,
    kind: "backup",
    machine: "node-8",
    severity: "warning",
    trouble: "stale",
    why: null,
    worked: "4d",
  } satisfies Item;

  const lastWith = (items: readonly Item[], shown: Row = backedUp) =>
    homeFleet([shown], items)[0]?.last?.said;

  test("is its last backup, but not while its backups need a look, whatever needs one more", () => {
    const urgent = restarting("node-8", "urgent");

    expect(lastWith([urgent])).toBe("Backed up");
    expect(lastWith([urgent, stale])).toBeUndefined();
    expect(lastWith([urgent, { ...stale, machine: "node-9" }])).toBe(
      "Backed up"
    );
  });

  test("is not what the row already says needs a look", () => {
    const ran = row("node-8", { runs: [run("3", "failed")] });

    const failed = {
      at: "2026-12-03T08:00:00Z",
      kind: "run",
      lastLine: null,
      machine: "node-8",
      severity: "urgent",
      what: "update",
    } satisfies Item;

    expect(lastWith([failed], ran)).toBeUndefined();
    expect(lastWith([restarting("node-8", "urgent"), failed], ran)).toBe(
      "Updated devbox: Failed"
    );
  });
});

describe("what a machine's Overview lists beside its facts", () => {
  test("holds its three newest runs, newest first", () => {
    const { runs } = latelyOf(
      machine("edge-7", { runs: [run("1"), run("4"), run("2"), run("3")] })
    );

    expect(runs.map(({ id }) => id)).toEqual(["4", "3", "2"]);
  });

  test("holds the agents that wait before those that work, and none at rest", () => {
    const { agents } = latelyOf(withAgents("idle", "working", "blocked"));

    expect(agents.map(({ status }) => status)).toEqual(["blocked", "working"]);
  });
});

const missing = (name: string) =>
  ({
    at: null,
    count: 1,
    detail: null,
    kind: "missing",
    machine: name,
    retry: true,
    severity: "warning",
  }) satisfies Item;

describe("what Home's row can do about a machine", () => {
  test("is another item the hub can act on, when the most urgent only leads somewhere", () => {
    const [card] = homeFleet(
      [row("edge-7")],
      [restarting("edge-7", "urgent"), missing("edge-7")]
    );

    expect(card?.item?.kind).toBe("unit");
    expect(card?.act?.kind).toBe("missing");
  });

  test("is nothing more when the most urgent item is itself what the hub can act on", () => {
    const [card] = homeFleet([row("edge-7")], [missing("edge-7")]);

    expect(card?.item?.kind).toBe("missing");
    expect(card?.act).toBeNull();
  });
});

const minutes = (value: number | null) =>
  Array.from({ length: 1440 }, () => value);

const rowsWith = (cpu: (number | null)[]) =>
  tableRows(
    {
      history: {
        latency: {},
        sampleSeconds: 60,
        startedAt: "2026-12-01T00:00:00Z",
        states: {},
        vitals: {
          "edge-7": { cpu, disk: [], load: [], memory: [], network: [] },
        },
      },
      machines: [machine("edge-7"), machine("lab-3")],
      outages: [],
      watched: {},
    },
    Date.parse("2026-12-02T00:00:00Z")
  );

describe("a row's last day of readings", () => {
  test("is a point an hour, each the mean of what the hub sampled in it", () => {
    const [edge] = rowsWith([
      ...minutes(20).slice(0, 720),
      ...minutes(60).slice(0, 720),
    ]);

    expect(edge?.day?.cpu).toHaveLength(24);
    expect(edge?.day?.cpu.at(0)).toBe(20);
    expect(edge?.day?.cpu.at(-1)).toBe(60);
  });

  test("is absent for a machine the hub holds no sample of", () => {
    const [edge, lab] = rowsWith(minutes(null));

    expect(edge?.day).toBeUndefined();
    expect(lab?.day).toBeUndefined();
  });
});

const GIB = 1024 ** 3;

const using = (memory: number, disk: number) =>
  ({
    bootedAt: null,
    cores: 4,
    cpu: null,
    disk: { total: 100 * GIB, used: disk * GIB },
    load: 0,
    memory: { total: 100 * GIB, used: memory * GIB },
    network: null,
  }) satisfies Machine["vitals"];

const figureOf = (machines: readonly Machine[], label: string) =>
  homeFigures(machines).find((figure) => figure.label === label);

describe("the figures over Home's rows", () => {
  test("count the machines online, and lead to the one that is not", () => {
    const fleet = [machine("edge-7"), machine("lab-3", { state: "offline" })];

    expect(figureOf(fleet, "Machines")).toMatchObject({
      note: "lab-3 is offline",
      to: { kind: "machines", state: "offline" },
      unit: "of 2 online",
      value: "1",
    });
    expect(figureOf([machine("edge-7")], "Machines")).toMatchObject({
      note: "None is offline",
      to: { kind: "machines", state: null },
    });
  });

  test("count the agents at work, and lead to those that wait for you", () => {
    expect(
      figureOf([withAgents("working", "blocked", "idle")], "Factory")
    ).toMatchObject({
      note: "1 waits for you",
      to: { kind: "agents", status: "blocked" },
      value: "1",
    });
  });

  test("name the machine whose memory and disk are closest to full", () => {
    const fleet = [
      machine("edge-7", { vitals: using(40, 96) }),
      machine("build-2", { vitals: using(85, 10) }),
    ];

    expect(figureOf(fleet, "Fullest memory")).toMatchObject({
      level: "warning",
      note: "build-2",
      to: { kind: "machine", name: "build-2" },
      unit: "of 100 GiB",
      value: "85%",
    });
    expect(figureOf(fleet, "Fullest disk")).toMatchObject({
      level: "high",
      note: "edge-7",
      value: "96%",
    });
  });

  test("name the disk too, on a machine that has more than one", () => {
    const fleet = [
      machine("edge-7", {
        vitals: using(40, 18),
        host: {
          disks: [
            {
              device: "/dev/sda1",
              fs: "ext4",
              mount: "/",
              total: 100 * GIB,
              used: 18 * GIB,
            },
            {
              device: "/dev/sdb1",
              fs: "ext4",
              mount: "/home/example",
              total: 100 * GIB,
              used: 95 * GIB,
            },
          ],
          ops: [],
          ports: [],
          processes: [],
          receivedAt: "2026-12-02T09:59:00Z",
          root: true,
          services: [],
          swap: null,
          updates: null,
        },
      }),
    ];

    expect(figureOf(fleet, "Fullest disk")).toMatchObject({
      level: "high",
      note: "edge-7 · /home/example",
      value: "95%",
    });
  });

  test("say the size of a disk as its row and its own page do", () => {
    const edge = machine("edge-7", {
      vitals: {
        ...using(40, 0),
        disk: { total: 500_107_862_016, used: 451_000_000_000 },
      },
    });

    expect(figureOf([edge], "Fullest disk")?.unit).toBe("of 500 GB");
    expect(usageOf(edge, "disk")).toMatchObject({
      meter: { value: "451 of 500 GB" },
      total: "/ 500 GB",
      used: "451",
    });
  });

  test("pass over the last readings of a machine that is offline", () => {
    const fleet = [
      machine("edge-7", { vitals: using(40, 40) }),
      machine("lab-3", { state: "offline", vitals: using(99, 99) }),
    ];

    expect(figureOf(fleet, "Fullest disk")?.note).toBe("edge-7");
  });

  test("leave out what no machine reports", () => {
    expect(homeFigures([machine("edge-7")]).map(({ label }) => label)).toEqual([
      "Machines",
    ]);
  });
});
