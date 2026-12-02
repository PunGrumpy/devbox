import { describe, expect, test } from "bun:test";

import type { Machine, Snapshot } from "@/lib/machines";
import {
  DEFAULT_SORT,
  nextSort,
  rowAfter,
  sortRows,
  tableRows,
} from "@/lib/table";
import type { Sort, SortKey } from "@/lib/table";

const GIB = 1024 ** 3;

const machine = (name: string, over: Partial<Machine> = {}) =>
  ({
    apps: [],
    here: false,
    rex: null,
    kind: "computer",
    name,
    spoke: null,
    state: "online",
    t3: null,
    tailscale: {
      dns: `${name}.tail1234.ts.net`,
      ip: "tailscale-ip-21",
      lastSeen: null,
      online: true,
      os: "linux",
    },
    chosen: null,
    installed: null,
    runs: null,
    tunnel: null,
    vitals: null,
    ...over,
  }) satisfies Machine;

const vitals = (load: number, memoryUsed: number, diskUsed: number) => ({
  load,
  disk: { total: 100 * GIB, used: diskUsed * GIB },
  memory: { total: 16 * GIB, used: memoryUsed * GIB },
});

const t3 = (version: string | null) => ({
  environmentId: "env",
  label: "t3",
  latencyMs: 20,
  link: null,
  url: null,
  version,
});

const history = (
  latency: Record<string, (number | null)[]>,
  states: Record<string, string>
) =>
  ({
    latency,
    states,
    sampleSeconds: 60,
    startedAt: "2026-01-01T00:00:00Z",
  }) satisfies Snapshot["history"];

const DAY = 40;

const fleet = [
  machine("edge-10", {
    state: "t3",
    t3: t3("0.1.14"),
    vitals: vitals(0.2, 12, 40),
  }),
  machine("edge-9", {
    state: "t3",
    t3: t3("0.1.9"),
    vitals: vitals(0.9, 4, 95),
  }),
  machine("studio", {
    kind: "mac",
    tailscale: {
      dns: "studio.tail1234.ts.net",
      ip: "tailscale-ip-22",
      lastSeen: null,
      online: true,
      os: "macOS",
    },
    vitals: vitals(0.5, 8, 10),
  }),
  machine("attic", { kind: "wsl", state: "offline" }),
];

const rows = tableRows(
  fleet,
  history(
    {
      "edge-10": Array.from({ length: DAY }, () => 80),
      "edge-9": Array.from({ length: DAY }, () => 30),
    },
    {
      attic: "0".repeat(DAY),
      "edge-10": "2".repeat(DAY),
      "edge-9": `${"0".repeat(DAY / 2)}${"2".repeat(DAY / 2)}`,
    }
  )
);

const order = (sort: Sort) =>
  sortRows(rows, sort).map(({ machine: { name } }) => name);

const by = (key: SortKey, direction: Sort["direction"] = "ascending") =>
  order({ direction, key });

describe("tableRows", () => {
  test("carries each machine's median latency and share of the day online", () => {
    expect(
      rows.map(({ latency, machine: { name }, uptime }) => ({
        latency,
        name,
        uptime,
      }))
    ).toEqual([
      { latency: 80, name: "edge-10", uptime: 100 },
      { latency: 30, name: "edge-9", uptime: 50 },
      { latency: null, name: "studio", uptime: null },
      { latency: null, name: "attic", uptime: 0 },
    ]);
  });
});

describe("tableRows by the hour", () => {
  test("gives each machine 24 hourly medians and 24 hourly states, the newest last", () => {
    const [row] = tableRows(
      [machine("edge-1")],
      history(
        {
          "edge-1": [
            ...Array.from({ length: 60 }, () => 10),
            ...Array.from({ length: 60 }, () => 90),
          ],
        },
        { "edge-1": `${"1".repeat(60)}0${"1".repeat(59)}` }
      )
    );

    expect(row?.hourly).toHaveLength(24);
    expect(row?.hourly.slice(-3)).toEqual([null, 10, 90]);
    expect(row?.strip).toHaveLength(24);
    expect(row?.strip.slice(-3)).toEqual(["unknown", "online", "offline"]);
  });
});

describe("sortRows", () => {
  test("sorts names the way people count, so edge-9 comes before edge-10", () => {
    expect(by("name")).toEqual(["attic", "edge-9", "edge-10", "studio"]);
    expect(by("name", "descending")).toEqual([
      "studio",
      "edge-10",
      "edge-9",
      "attic",
    ]);
  });

  test("puts a machine with no value last in both directions", () => {
    expect(by("latency")).toEqual(["edge-9", "edge-10", "attic", "studio"]);
    expect(by("latency", "descending")).toEqual([
      "edge-10",
      "edge-9",
      "attic",
      "studio",
    ]);
    expect(by("load", "descending")).toEqual([
      "edge-9",
      "studio",
      "edge-10",
      "attic",
    ]);
  });

  test("breaks a tie by name, whichever way the column runs", () => {
    expect(by("state")).toEqual(["attic", "studio", "edge-9", "edge-10"]);
    expect(by("state", "descending")).toEqual([
      "edge-9",
      "edge-10",
      "studio",
      "attic",
    ]);
  });

  test("compares memory and disk as a share of the machine's total", () => {
    expect(by("memory", "descending")).toEqual([
      "edge-10",
      "studio",
      "edge-9",
      "attic",
    ]);
    expect(by("disk", "descending")).toEqual([
      "edge-9",
      "edge-10",
      "studio",
      "attic",
    ]);
  });

  test("reads T3 Code versions by their numbers", () => {
    expect(by("version")).toEqual(["edge-9", "edge-10", "attic", "studio"]);
  });

  test("groups the System column by OS, then by kind", () => {
    expect(by("system")).toEqual(["edge-9", "edge-10", "attic", "studio"]);
  });

  test("leaves the rows it was given in their order", () => {
    sortRows(rows, { direction: "descending", key: "name" });

    expect(rows.map(({ machine: { name } }) => name)).toEqual([
      "edge-10",
      "edge-9",
      "studio",
      "attic",
    ]);
  });
});

describe("nextSort", () => {
  test("starts on names, A to Z", () => {
    expect(DEFAULT_SORT).toEqual({ direction: "ascending", key: "name" });
  });

  test("a new column opens with what needs attention first", () => {
    expect(nextSort(DEFAULT_SORT, "load")).toEqual({
      direction: "descending",
      key: "load",
    });
    expect(nextSort(DEFAULT_SORT, "uptime")).toEqual({
      direction: "ascending",
      key: "uptime",
    });
  });

  test("the same column again flips its direction", () => {
    const once = nextSort(DEFAULT_SORT, "latency");

    expect(nextSort(once, "latency")).toEqual({
      direction: "ascending",
      key: "latency",
    });
    expect(nextSort(DEFAULT_SORT, "name")).toEqual({
      direction: "descending",
      key: "name",
    });
  });
});

describe("rowAfter", () => {
  test("arrows move one row and stop at either end", () => {
    expect(rowAfter("ArrowDown", 0, 3)).toBe(1);
    expect(rowAfter("ArrowUp", 1, 3)).toBe(0);
    expect(rowAfter("ArrowUp", 0, 3)).toBe(0);
    expect(rowAfter("ArrowDown", 2, 3)).toBe(2);
  });

  test("Home and End jump to the first and last row, Page keys ten rows", () => {
    expect(rowAfter("Home", 7, 150)).toBe(0);
    expect(rowAfter("End", 7, 150)).toBe(149);
    expect(rowAfter("PageDown", 7, 150)).toBe(17);
    expect(rowAfter("PageUp", 7, 150)).toBe(0);
    expect(rowAfter("PageDown", 145, 150)).toBe(149);
  });

  test("other keys, and an empty table, move nowhere", () => {
    expect(rowAfter("Enter", 0, 3)).toBeNull();
    expect(rowAfter("a", 0, 3)).toBeNull();
    expect(rowAfter("ArrowDown", 0, 0)).toBeNull();
  });
});
