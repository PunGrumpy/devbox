import { describe, expect, test } from "bun:test";

import type { Machine, Snapshot } from "@/lib/machines";
import {
  DEFAULT_SORT,
  linesOf,
  machineLabel,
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
  test("carries each machine's share of the day online", () => {
    expect(
      rows.map(({ machine: { name }, uptime }) => ({ name, uptime }))
    ).toEqual([
      { name: "edge-10", uptime: 100 },
      { name: "edge-9", uptime: 50 },
      { name: "studio", uptime: null },
      { name: "attic", uptime: 0 },
    ]);
  });
});

describe("tableRows by the hour", () => {
  test("gives each machine 24 hourly states, the newest last", () => {
    const [row] = tableRows(
      [machine("edge-1")],
      history({}, { "edge-1": `${"1".repeat(60)}0${"1".repeat(59)}` })
    );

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
    expect(by("uptime")).toEqual(["attic", "edge-9", "edge-10", "studio"]);
    expect(by("uptime", "descending")).toEqual([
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
    const once = nextSort(DEFAULT_SORT, "disk");

    expect(nextSort(once, "disk")).toEqual({
      direction: "ascending",
      key: "disk",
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

const NOW = Date.parse("2026-12-02T10:00:00Z");

const texts = (lines: ReturnType<typeof linesOf>) =>
  lines.facts.map(({ text }) => text);

describe("linesOf", () => {
  test("a machine with T3 Code says it is ready and which version answers", () => {
    const lines = linesOf(
      machine("edge-7", { state: "t3", t3: t3("0.9.4") }),
      null,
      NOW
    );

    expect(lines).toMatchObject({
      here: false,
      mark: null,
      missing: 0,
      name: "edge-7",
      state: "t3",
    });
    expect(texts(lines)).toEqual(["T3 Code ready", "0.9.4"]);
  });

  test("a machine with no spoke says only its state", () => {
    expect(texts(linesOf(machine("mac-3"), null, NOW))).toEqual(["Online"]);
  });

  test("says Setting up… while a machine sets itself up", () => {
    const lines = linesOf(
      machine("edge-12", { settingUp: true, state: "t3", t3: t3("0.9.4") }),
      null,
      NOW
    );

    expect(texts(lines)).toEqual(["Setting up…", "0.9.4"]);
  });

  test("adds the most worrying reading once one warns, with its level", () => {
    expect(
      linesOf(machine("edge-1", { vitals: vitals(0.5, 4, 70) }), null, NOW)
        .facts
    ).toEqual([{ heard: "Online", level: "ok", text: "Online" }]);

    expect(
      linesOf(machine("edge-2", { vitals: vitals(0.5, 4, 86) }), null, NOW)
        .facts
    ).toEqual([
      { heard: "Online", level: "ok", text: "Online" },
      { heard: "disk 86%, warning", level: "warning", text: "disk 86%" },
    ]);

    expect(
      linesOf(machine("edge-3", { vitals: vitals(0.9, 15.5, 86) }), null, NOW)
        .facts[1]
    ).toEqual({ heard: "memory 97%, high", level: "high", text: "memory 97%" });
  });

  test("an offline machine says when it was last seen and nothing it said before", () => {
    const lines = linesOf(
      machine("edge-15", {
        state: "offline",
        t3: t3("0.9.1"),
        tailscale: {
          dns: "edge-15.tail1234.ts.net",
          ip: "tailscale-ip-21",
          lastSeen: "2026-12-02T08:00:00Z",
          online: false,
          os: "linux",
        },
        vitals: vitals(4, 16, 99),
      }),
      "warning",
      NOW
    );

    expect(texts(lines)).toEqual(["Offline, last seen 2h ago"]);
    expect(lines.mark).toBe("warning");
    expect(
      texts(
        linesOf(
          machine("edge-16", { state: "offline", tailscale: null }),
          null,
          NOW
        )
      )
    ).toEqual(["Offline"]);
  });

  test("counts what a machine chose and lacks, but not while it sets itself up", () => {
    const drifting = {
      chosen: { agents: ["claude", "codex"], apps: [], tools: ["node"] },
      installed: { agents: ["claude"], tools: [] },
    } satisfies Partial<Machine>;

    expect(linesOf(machine("edge-9", drifting), "warning", NOW).missing).toBe(
      2
    );
    expect(
      linesOf(machine("edge-9", { ...drifting, settingUp: true }), null, NOW)
        .missing
    ).toBe(0);
  });
});

describe("machineLabel", () => {
  const drifting = {
    chosen: { agents: ["claude", "codex"], apps: [], tools: [] },
    installed: { agents: ["claude"], tools: [] },
  } satisfies Partial<Machine>;

  test("is the machine's name alone when nothing more is true of it", () => {
    expect(machineLabel(machine("edge-7"), null)).toBe("edge-7");
  });

  test("says each part apart: how much it needs you, what it lacks, that it is this machine, then its facts", () => {
    expect(
      machineLabel(machine("edge-7", { ...drifting, here: true }), "urgent", [
        "T3 Code ready",
        "T3 Code 0.9.4",
      ])
    ).toBe(
      "edge-7, needs you now, missing one thing it chose, this machine, T3 Code ready, T3 Code 0.9.4"
    );
  });

  test("a phone row is named by its facts as heard, with the version as T3 Code's", () => {
    expect(
      linesOf(
        machine("edge-7", { here: true, state: "t3", t3: t3("0.9.4") }),
        "info",
        NOW
      ).label
    ).toBe(
      "edge-7, for your information, this machine, T3 Code ready, T3 Code 0.9.4"
    );
  });
});
