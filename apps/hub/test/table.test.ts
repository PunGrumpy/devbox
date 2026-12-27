import { describe, expect, test } from "bun:test";

import { attention, worstOf } from "@/lib/attention";
import type { Machine, Snapshot, Vitals } from "@/lib/machines";
import type { MachineFilter } from "@/lib/route";
import {
  DEFAULT_SORT,
  filterCounts,
  machineLabel,
  nextSort,
  rowAfter,
  rowsIn,
  sortRows,
  tableRows,
  tailnetName,
  usageOf,
} from "@/lib/table";
import type { Sort, SortKey } from "@/lib/table";
import { percentText } from "@/lib/uptime";

const GIB = 1024 ** 3;

const mounted = (mount: string, percent: number, fs = "ext4") => ({
  fs,
  mount,
  device: `/dev/${mount}`,
  total: 200 * GIB,
  used: (percent / 100) * 200 * GIB,
});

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
    expect(by("cpu")).toEqual(["edge-9", "studio", "edge-10", "attic"]);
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

  test("sorts CPU by its percent, with a machine that reports none last", () => {
    expect(by("cpu", "descending")).toEqual([
      "edge-10",
      "studio",
      "edge-9",
      "attic",
    ]);
  });

  test("counts T3 Code among a machine's apps", () => {
    expect(by("apps", "descending")).toEqual([
      "edge-9",
      "edge-10",
      "attic",
      "studio",
    ]);
  });

  test("groups the Platform column by OS, then by kind", () => {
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
    expect(nextSort(DEFAULT_SORT, "cpu")).toEqual({
      direction: "descending",
      key: "cpu",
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

const names = (shown: readonly { machine: Machine }[]) =>
  shown.map(({ machine: { name } }) => name);

describe("the Machines page's tabs and search", () => {
  const marks = worstOf(
    attention(
      {
        cloudflare: null,
        enroll: false,
        generatedAt: "2026-12-02T10:00:00Z",
        history: history({}, {}),
        key: null,
        latest: { t3: null },
        looping: {},
        machines: fleet,
        tailscale: true,
      },
      AT
    )
  );

  const listed = (filter: MachineFilter | null, query = "") =>
    names(rowsIn(rows, { filter, marks, query }));

  test("count every machine, each state, and the machines that need a look", () => {
    expect([...marks.keys()].toSorted()).toEqual(["attic", "edge-9"]);
    expect(filterCounts(rows, marks)).toEqual({
      all: 4,
      look: 2,
      offline: 1,
      online: 3,
    });
  });

  test("list the machines in a state, or those that need a look", () => {
    expect(listed(null)).toEqual(names(rows));
    expect(listed("offline")).toEqual(["attic"]);
    expect(listed("look").toSorted()).toEqual(["attic", "edge-9"]);
  });

  test("count a machine whose devboxd says a service failed among those that need a look", () => {
    const failing = machine("node-8", {
      host: {
        disks: [],
        ops: [],
        ports: [],
        processes: [],
        receivedAt: "2026-12-02T09:59:30Z",
        root: true,
        services: [
          {
            active: "failed",
            description: "",
            restarts: 0,
            since: null,
            sub: "failed",
            unit: "nginx.service",
          },
        ],
        swap: null,
        updates: null,
      },
      state: "online",
    });

    const shot = {
      cloudflare: null,
      enroll: false,
      generatedAt: "2026-12-02T10:00:00Z",
      history: history({}, {}),
      key: null,
      latest: { t3: null },
      looping: {},
      machines: [failing],
      tailscale: true,
    } satisfies Snapshot;

    const found = worstOf(attention(shot, AT));
    const one = tableRows({ machines: [failing] }, AT);

    expect(filterCounts(one, found).look).toBe(1);
    expect(
      names(rowsIn(one, { filter: "look", marks: found, query: "" }))
    ).toEqual(["node-8"]);
  });

  test("find a machine by any part of its name, whatever its case, within the tab", () => {
    expect(listed(null, " EDGE ")).toEqual(["edge-10", "edge-9"]);
    expect(listed("look", "edge")).toEqual(["edge-9"]);
    expect(listed(null, "lab")).toEqual([]);
  });
});

describe("a machine's row", () => {
  test("says memory and disk as used over total in GiB, and CPU as its percent", () => {
    const reported = vitals(0.2, 4.6, 29, 86);

    expect(usageOf({ vitals: reported }, "memory")).toMatchObject({
      total: "/ 16 GiB",
      used: "4.6",
    });
    expect(usageOf({ vitals: reported }, "disk")).toMatchObject({
      total: "/ 100 GiB",
      used: "29",
    });
    expect(usageOf({ vitals: reported }, "cpu")).toMatchObject({
      total: null,
      used: "86%",
    });
    expect(usageOf({ vitals: vitals(0.2, 4, 29) }, "cpu")).toBeNull();
  });

  test("says the fullest disk its devboxd reports, and names it", () => {
    const host = {
      ops: [],
      ports: [],
      processes: [],
      receivedAt: "2026-12-02T09:59:00Z",
      root: true,
      services: [],
      swap: null,
      updates: null,
      disks: [
        mounted("/", 18),
        mounted("/home/example", 95),
        mounted("/media/image", 100, "iso9660"),
      ],
    };

    expect(usageOf({ host, vitals: vitals(0.2, 4, 18) }, "disk")).toMatchObject(
      {
        mount: "/home/example",
        total: "/ 200 GiB",
        used: "190",
      }
    );
  });

  test("colours its bar by the page's level rule", () => {
    const levels = [10, 85, 97].map(
      (disk) => usageOf({ vitals: vitals(0.2, 4, disk) }, "disk")?.meter.level
    );

    expect(levels).toEqual(["ok", "warning", "high"]);
  });

  test("names where the machine answers on the tailnet, or nothing", () => {
    const [edge] = fleet;

    expect(edge === undefined ? null : tailnetName(edge)).toBe(
      "edge-10.tail1234.ts.net"
    );
    expect(tailnetName(machine("lab", { tailscale: null }))).toBeNull();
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

const labelled = (one: Machine) => machineLabel(one, worst(one));

const heard = (load: number, memory: number, disk: number) =>
  labelled(machine("edge-1", { vitals: vitals(load, memory, disk) }));

describe("machineLabel", () => {
  const drifting = {
    chosen: { agents: ["claude", "codex"], apps: [], tools: [], skills: [] },
    installed: { agents: ["claude"], tools: [] },
  } satisfies Partial<Machine>;

  test("is the machine's name alone when nothing more is true of it", () => {
    expect(machineLabel(machine("edge-7"), null)).toBe("edge-7");
  });

  test("says each part apart: how much it needs you and why, what it lacks, then that it is this machine", () => {
    const edge7 = machine("edge-7", {
      ...drifting,
      here: true,
      vitals: vitals(0.5, 4, 97),
    });

    expect(labelled(edge7)).toBe(
      "edge-7, needs you now, Disk is 97% full, missing one thing it chose, this machine"
    );
  });

  test("says what a machine lacks once, when that is why it needs you", () => {
    const edge7 = machine("edge-7", drifting);

    expect(labelled(edge7)).toBe(
      "edge-7, warning, One thing it chose is missing"
    );
  });

  test("names a reading only when Needs a look raises it", () => {
    expect(heard(0.5, 4, 70)).toBe("edge-1");
    expect(heard(0.85, 4, 70)).toBe(
      "edge-1, warning, Load is 85%, close to all of its cores"
    );
    expect(heard(0.5, 4, 86)).toBe("edge-1, warning, Disk is 86% full");
    expect(heard(0.9, 15.5, 86)).toBe(
      "edge-1, needs you now, Memory is 97% used"
    );
    expect(heard(1.5, 4, 70)).toBe(
      "edge-1, needs you now, Load is 150%, more than its cores keep up with"
    );
  });

  test("names an offline machine's outage as its reason", () => {
    const edge15 = machine("edge-15", {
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
    });

    expect(labelled(edge15)).toBe("edge-15, warning, Offline for 2h");
  });

  test("a row is named with no T3 Code version", () => {
    expect(
      labelled(
        machine("edge-7", {
          here: true,
          spoke: "untrusted",
          state: "online",
          t3: t3("0.9.4"),
        })
      )
    ).toBe(
      "edge-7, for your information, Does not trust this hub, so changes from here are off, this machine"
    );
  });
});
