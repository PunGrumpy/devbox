import { describe, expect, test } from "bun:test";

import { attention, worstOf } from "@/lib/attention";
import type { Machine, Snapshot, Vitals } from "@/lib/machines";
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
import { percentText } from "@/lib/uptime";

const GIB = 1024 ** 3;

const machine = (name: string, over: Partial<Machine> = {}) =>
  ({
    apps: [],
    devbox: null,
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
    units: null,
    vitals: null,
    ...over,
  }) satisfies Machine;

const vitals = (
  load: number,
  memoryUsed: number,
  diskUsed: number,
  cpu: number | null = null,
  network: Vitals["network"] = null
) => ({
  cpu,
  load,
  network,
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
    vitals: {},
  }) satisfies Snapshot["history"];

const fleet = [
  machine("edge-10", {
    state: "online",
    t3: t3("0.1.14"),
    vitals: vitals(0.2, 12, 40, 70, { received: 40_000, sent: 10_000 }),
  }),
  machine("edge-9", {
    state: "online",
    t3: t3("0.1.9"),
    vitals: vitals(0.9, 4, 95, 20, { received: 20_000, sent: 2_000_000 }),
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
    vitals: vitals(0.5, 8, 10, 35),
  }),
  machine("attic", { kind: "wsl", state: "offline" }),
];

const AT = Date.parse("2026-12-02T10:00:00Z");
const HOUR_MS = 3_600_000;
const ago = (hours: number) => new Date(AT - hours * HOUR_MS).toISOString();
const LONG_AGO = ago(40 * 24);

const rows = tableRows(
  {
    machines: fleet,
    outages: [
      { machine: "attic", since: ago(15 * 24), until: null },
      { machine: "edge-9", since: ago(36), until: ago(24) },
    ],
    watched: { attic: LONG_AGO, "edge-10": LONG_AGO, "edge-9": LONG_AGO },
  },
  AT
);

const order = (sort: Sort) =>
  sortRows(rows, sort).map(({ machine: { name } }) => name);

const by = (key: SortKey, direction: Sort["direction"] = "ascending") =>
  order({ direction, key });

describe("tableRows", () => {
  test("carries each machine's share of the last 30 days up, and how long its state has held", () => {
    expect(
      rows.map(({ held, machine: { name }, month }) => ({
        held,
        name,
        uptime:
          month?.percent === null || month?.percent === undefined
            ? null
            : percentText(month.percent),
      }))
    ).toEqual([
      { name: "edge-10", held: "30d+", uptime: "100%" },
      { name: "edge-9", held: "24h", uptime: "98.33%" },
      { name: "studio", held: null, uptime: null },
      { name: "attic", held: "15d", uptime: "50.00%" },
    ]);
  });

  test("leave a machine's last 30 days unknown from a hub too old to say since when it watched", () => {
    const [row] = tableRows({ machines: [machine("edge-1")] }, AT);

    expect(row?.month).toBeNull();
    expect(row?.held).toBeNull();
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

  test("puts the machine with the most days down first by its last 30 days", () => {
    expect(by("days", "descending")).toEqual([
      "attic",
      "edge-9",
      "edge-10",
      "studio",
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
    expect(by("state")).toEqual(["attic", "edge-9", "edge-10", "studio"]);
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

  test("sorts CPU by its percent and network by both ways together, with a machine that reports neither last", () => {
    expect(by("cpu", "descending")).toEqual([
      "edge-10",
      "studio",
      "edge-9",
      "attic",
    ]);
    expect(by("network", "descending")).toEqual([
      "edge-9",
      "edge-10",
      "attic",
      "studio",
    ]);
    expect(by("network")).toEqual(["edge-10", "edge-9", "attic", "studio"]);
  });

  test("counts T3 Code among a machine's apps", () => {
    expect(by("apps", "descending")).toEqual([
      "edge-9",
      "edge-10",
      "attic",
      "studio",
    ]);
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

const worst = (one: Machine) =>
  worstOf(
    attention(
      {
        cloudflare: null,
        enroll: false,
        generatedAt: "2026-12-02T10:00:00Z",
        history: history({}, {}),
        key: null,
        latest: { t3: "0.9.4" },
        looping: {},
        machines: [one],
        tailscale: true,
      },
      NOW
    )
  ).get(one.name) ?? null;

const lined = (one: Machine) => linesOf(one, worst(one), NOW);

const shown = (load: number, memory: number, disk: number) => {
  const lines = lined(
    machine("edge-1", { vitals: vitals(load, memory, disk) })
  );

  return [lines.mark, ...texts(lines)];
};

describe("linesOf", () => {
  test("a machine with T3 Code says it is ready, and leaves its version to its apps", () => {
    const lines = lined(
      machine("edge-7", { state: "online", t3: t3("0.9.4") })
    );

    expect(lines).toMatchObject({
      here: false,
      mark: null,
      missing: 0,
      name: "edge-7",
      state: "online",
    });
    expect(texts(lines)).toEqual(["Online"]);
  });

  test("a machine with no spoke says only its state", () => {
    expect(texts(lined(machine("mac-3")))).toEqual(["Online"]);
  });

  test("says Setting up… while a machine sets itself up", () => {
    const lines = lined(
      machine("edge-12", { settingUp: true, state: "online", t3: t3("0.9.4") })
    );

    expect(texts(lines)).toEqual(["Setting up…"]);
  });

  test("says first why a machine needs you, as its most urgent item says it, then its state", () => {
    const lines = lined(
      machine("edge-9", {
        state: "online",
        t3: t3("0.9.2"),
        vitals: vitals(0.5, 4, 97),
      })
    );

    expect(lines.mark).toBe("urgent");
    expect(lines.facts[0]).toEqual({
      heard: "Disk is 97% full",
      severity: "urgent",
      text: "Disk is 97% full",
    });
    expect(texts(lines).slice(1)).toEqual(["Online"]);
    expect(texts(lined(machine("edge-21", { spoke: "untrusted" })))).toEqual([
      "Does not trust this hub, so changes from here are off",
      "Online",
    ]);
  });

  test("warns of a reading only when Needs attention raises it, and then with its mark", () => {
    expect(shown(0.5, 4, 70)).toEqual([null, "Online"]);
    expect(shown(0.85, 4, 70)).toEqual([
      "warning",
      "Load is 85%, close to all of its cores",
      "Online",
    ]);
    expect(shown(0.5, 4, 86)).toEqual([
      "warning",
      "Disk is 86% full",
      "Online",
    ]);
    expect(shown(0.9, 15.5, 86)).toEqual([
      "urgent",
      "Memory is 97% used",
      "Online",
    ]);
    expect(shown(1.5, 4, 70)).toEqual([
      "urgent",
      "Load is 150%, more than its cores keep up with",
      "Online",
    ]);
  });

  test("an offline machine says once that it is offline, for how long, and nothing it said before", () => {
    const lines = lined(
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
      })
    );

    expect(texts(lines)).toEqual(["Offline for 2h"]);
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
      chosen: {
        agents: ["claude", "codex"],
        apps: [],
        tools: ["node"],
        skills: [],
      },
      installed: { agents: ["claude"], tools: [] },
    } satisfies Partial<Machine>;

    expect(lined(machine("edge-9", drifting)).missing).toBe(2);
    expect(
      lined(machine("edge-9", { ...drifting, settingUp: true })).missing
    ).toBe(0);
  });
});

describe("machineLabel", () => {
  const drifting = {
    chosen: { agents: ["claude", "codex"], apps: [], tools: [], skills: [] },
    installed: { agents: ["claude"], tools: [] },
  } satisfies Partial<Machine>;

  test("is the machine's name alone when nothing more is true of it", () => {
    expect(machineLabel(machine("edge-7"), null)).toBe("edge-7");
  });

  test("says each part apart: how much it needs you and why, what it lacks, that it is this machine, then its facts", () => {
    const edge7 = machine("edge-7", {
      ...drifting,
      here: true,
      vitals: vitals(0.5, 4, 97),
    });

    expect(machineLabel(edge7, worst(edge7), ["Online", "Setting up…"])).toBe(
      "edge-7, needs you now, Disk is 97% full, missing one thing it chose, this machine, Online, Setting up…"
    );
  });

  test("says what a machine lacks once, when that is why it needs you", () => {
    const edge7 = machine("edge-7", drifting);

    expect(machineLabel(edge7, worst(edge7))).toBe(
      "edge-7, warning, One thing it chose is missing"
    );
  });

  test("a phone row is named by its facts as heard, with no T3 Code version", () => {
    expect(
      lined(
        machine("edge-7", {
          here: true,
          spoke: "untrusted",
          state: "online",
          t3: t3("0.9.4"),
        })
      ).label
    ).toBe(
      "edge-7, for your information, Does not trust this hub, so changes from here are off, this machine, Online"
    );
  });
});
