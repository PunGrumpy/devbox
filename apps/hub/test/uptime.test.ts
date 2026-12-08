import { describe, expect, test } from "bun:test";

import { snapshotSchema } from "@/lib/machines";
import type { Machine, Outage, Snapshot } from "@/lib/machines";
import {
  dayReadouts,
  fleetStats,
  heldFor,
  percentText,
  uptimeOf,
} from "@/lib/uptime";
import type { Uptime } from "@/lib/uptime";

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const NOW = new Date(2026, 11, 8, 12, 0).getTime();

const iso = (ms: number) => new Date(ms).toISOString();
const ago = (ms: number) => iso(NOW - ms);

const outage = (machine: string, since: number, until: number | null) =>
  ({
    machine,
    since: ago(since),
    until: until === null ? null : ago(until),
  }) satisfies Outage;

const LONG_AGO = { "edge-7": ago(40 * DAY) };

const states = (month: Uptime | null) =>
  month?.days.map(({ state }) => state) ?? [];

const machine = (name: string, over: Partial<Machine> = {}) =>
  ({
    apps: [],
    chosen: null,
    devbox: null,
    here: false,
    installed: null,
    kind: "computer",
    name,
    rex: null,
    runs: null,
    spoke: null,
    state: "online",
    t3: null,
    tailscale: null,
    tunnel: null,
    units: null,
    vitals: null,
    ...over,
  }) satisfies Machine;

describe("a machine's last 30 days", () => {
  test("are 30 days, oldest first, the one with an outage marked down for how long it lasted", () => {
    const month = uptimeOf(
      "edge-7",
      [outage("edge-7", 36 * HOUR, 35 * HOUR)],
      LONG_AGO,
      NOW
    );

    expect(month?.days).toHaveLength(30);
    expect(month?.days.at(-1)?.to).toBe(NOW);
    expect(month?.days[0]?.from).toBe(NOW - 30 * DAY);
    expect(states(month).filter((state) => state === "up")).toHaveLength(29);
    expect(month?.days[28]).toMatchObject({ state: "down", downMs: HOUR });
    expect(month?.outages).toBe(1);
    expect(percentText(month?.percent ?? 0)).toBe("99.86%");
  });

  test("before the hub watched the machine say nothing, and its percent covers only what was watched", () => {
    const month = uptimeOf("edge-7", [], { "edge-7": ago(9 * DAY) }, NOW);

    expect(states(month).join(" ")).toBe(
      `${"none ".repeat(21)}${"up ".repeat(9)}`.trim()
    );
    expect(month?.since).toBe(NOW - 9 * DAY);
    expect(month?.percent).toBe(100);
    expect(month?.outages).toBe(0);
  });

  test("count from an outage older than the time the hub says it began watching", () => {
    const month = uptimeOf(
      "edge-7",
      [outage("edge-7", 5 * DAY, 5 * DAY - HOUR / 2)],
      { "edge-7": ago(2 * DAY) },
      NOW
    );

    expect(month?.since).toBe(NOW - 5 * DAY);
    expect(states(month).slice(24)).toEqual([
      "none",
      "down",
      "up",
      "up",
      "up",
      "up",
    ]);
    expect(percentText(month?.percent ?? 0)).toBe("99.58%");
  });

  test("run an outage still going to now", () => {
    const month = uptimeOf(
      "edge-7",
      [outage("edge-7", 3 * HOUR, null)],
      LONG_AGO,
      NOW
    );

    expect(month?.days.at(-1)).toMatchObject({
      state: "down",
      downMs: 3 * HOUR,
    });
    expect(percentText(month?.percent ?? 0)).toBe("99.58%");
  });

  test("leave out an outage that ended before them, and count one that ran into them", () => {
    const month = uptimeOf(
      "edge-7",
      [
        outage("edge-7", 31 * DAY + HOUR, 30 * DAY + HOUR),
        outage("edge-7", 30 * DAY + HOUR, 30 * DAY - HOUR),
      ],
      LONG_AGO,
      NOW
    );

    expect(month?.outages).toBe(1);
    expect(month?.downMs).toBe(HOUR);
    expect(month?.days[0]).toMatchObject({ state: "down", downMs: HOUR });
  });

  test("tell names apart without their case, as the hub does", () => {
    const month = uptimeOf(
      "edge-7",
      [outage("EDGE-7", 2 * HOUR, HOUR), outage("edge-8", 2 * HOUR, HOUR)],
      { "Edge-7": ago(9 * DAY) },
      NOW
    );

    expect(month?.since).toBe(NOW - 9 * DAY);
    expect(month?.outages).toBe(1);
  });

  test("of a machine the hub has not watched yet are all unwatched, with no percent", () => {
    const month = uptimeOf("edge-9", [], LONG_AGO, NOW);

    expect(new Set(states(month))).toEqual(new Set(["none"]));
    expect(month?.percent).toBeNull();
  });

  test("are unknown from a hub too old to say since when it watched", () => {
    expect(
      uptimeOf("edge-7", [outage("edge-7", 2 * HOUR, HOUR)], undefined, NOW)
    ).toBeNull();
  });
});

describe("what each day's popover says", () => {
  test("is the 24 hours it covers, then whether it had an outage", () => {
    const month = uptimeOf(
      "edge-7",
      [outage("edge-7", 2 * HOUR, HOUR)],
      { "edge-7": ago(9 * DAY) },
      NOW
    );

    const readouts = month === null ? [] : dayReadouts(month);

    expect(readouts[0]?.lines).toEqual(["Not watched yet"]);
    expect(readouts[28]?.lines).toEqual(["No outage"]);
    expect(readouts[29]?.lines).toEqual(["Offline for 1h"]);
    expect(readouts[29]?.head).toMatch(/^Dec 7 12:00 to Dec 8 12:00$/u);
  });
});

describe("the share up, as the uptime column writes it", () => {
  test("is 100% with no downtime, else two decimals", () => {
    expect(percentText(100)).toBe("100%");
    expect(percentText(99.96)).toBe("99.96%");
    expect(percentText(99.71)).toBe("99.71%");
    expect(percentText(50)).toBe("50.00%");
  });

  test("never reads 100% for a machine that was down at all", () => {
    const month = uptimeOf(
      "edge-7",
      [
        {
          machine: "edge-7",
          since: ago(HOUR),
          until: iso(NOW - HOUR + 1),
        },
      ],
      LONG_AGO,
      NOW
    );

    expect(month?.downMs).toBe(1);
    expect(percentText(month?.percent ?? 0)).toBe("99.99%");
    expect(percentText(99.999999)).toBe("99.99%");
  });
});

describe("how long a machine has been in its state", () => {
  test("is since its outage began while it is offline", () => {
    expect(
      heldFor(
        machine("edge-7", { state: "offline" }),
        [outage("edge-7", 5 * HOUR, null), outage("edge-7", 3 * DAY, 2 * DAY)],
        LONG_AGO,
        NOW
      )
    ).toBe("5h");
  });

  test("is since its last outage ended while it is online", () => {
    expect(
      heldFor(
        machine("edge-7"),
        [
          outage("edge-7", 13 * DAY, 12 * DAY),
          outage("edge-7", 20 * DAY, 19 * DAY),
        ],
        LONG_AGO,
        NOW
      )
    ).toBe("12d");
  });

  test("is since the hub began watching a machine with no outage, inside the 30 days the hub keeps outages for", () => {
    expect(
      heldFor(machine("edge-7"), [], { "edge-7": ago(9 * DAY) }, NOW)
    ).toBe("9d");
  });

  test("is 30d+ for a machine watched longer than the hub keeps outages, since one may have ended before then", () => {
    expect(heldFor(machine("edge-7"), [], LONG_AGO, NOW)).toBe("30d+");
  });

  test("is unknown when the hub cannot say", () => {
    expect(heldFor(machine("edge-7"), [], undefined, NOW)).toBeNull();
    expect(
      heldFor(machine("edge-7", { state: "offline" }), [], LONG_AGO, NOW)
    ).toBeNull();
  });
});

const GIB = 1024 ** 3;

const vitals = (cpu: number | null) => ({
  cpu,
  bootedAt: null,
  disk: { total: 100 * GIB, used: 50 * GIB },
  load: 0.3,
  memory: { total: 16 * GIB, used: 8 * GIB },
  network: null,
});

const snapshot = (over: Partial<Snapshot> = {}) =>
  ({
    cloudflare: null,
    enroll: false,
    generatedAt: iso(NOW),
    history: {
      latency: {
        "edge-7": Array.from({ length: 30 }, () => 20),
        "edge-8": Array.from({ length: 30 }, () => 40),
      },
      sampleSeconds: 60,
      startedAt: ago(DAY),
      states: {},
      vitals: {},
    },
    key: null,
    latest: { t3: null },
    looping: {},
    machines: [
      machine("edge-7", { vitals: vitals(30) }),
      machine("edge-8", { vitals: vitals(50) }),
      machine("edge-9", { state: "offline" }),
    ],
    outages: [
      outage("edge-9", 3 * HOUR, null),
      outage("edge-7", 36 * HOUR, 35 * HOUR),
    ],
    tailscale: true,
    ...over,
  }) satisfies Snapshot;

const WATCHED = {
  "edge-7": ago(40 * DAY),
  "edge-8": ago(40 * DAY),
  "edge-9": ago(40 * DAY),
};

const said = (shot: Snapshot) =>
  fleetStats(shot, NOW).map(({ label, note, of, value }) => ({
    label,
    note,
    of,
    value,
  }));

describe("the fleet's headline numbers", () => {
  test("say how many machines are online, how long they were up, their latency and their CPU", () => {
    expect(said(snapshot({ watched: WATCHED }))).toEqual([
      { label: "Machines", value: "2", of: "of 3", note: "1 offline" },
      {
        label: "Uptime, 30 days",
        value: "99.81%",
        of: null,
        note: "2 outages",
      },
      {
        label: "Latency to the hub",
        value: "30 ms",
        of: null,
        note: "p50, last 24 hours",
      },
      {
        label: "Average CPU",
        value: "40%",
        of: null,
        note: "across 2 machines",
      },
    ]);
  });

  test("say since when the hub watched, when that is under 30 days, and that every machine is online", () => {
    const [machines, uptime] = said(
      snapshot({
        machines: [machine("edge-7")],
        outages: [],
        watched: { "edge-7": iso(new Date(2026, 10, 29, 12).getTime()) },
      })
    );

    expect(machines?.note).toBe("All online");
    expect(uptime).toMatchObject({
      note: "No outages since Nov 29",
      value: "100%",
    });
  });

  test("are unknown where the hub cannot say them", () => {
    const [, uptime, latency, cpu] = said(
      snapshot({
        history: { ...snapshot().history, latency: {} },
        machines: [machine("edge-7")],
      })
    );

    expect(uptime?.value).toBeNull();
    expect(latency?.value).toBeNull();
    expect(cpu).toMatchObject({ note: "No machine reports it", value: null });
  });
});

describe("since when the hub watched each machine, as a snapshot holds it", () => {
  const shot = {
    generatedAt: iso(NOW),
    history: { sampleSeconds: 60, startedAt: ago(DAY), states: {} },
    machines: [],
    tailscale: true,
  };

  test("is read as the hub sends it", () => {
    expect(
      snapshotSchema.parse({ ...shot, watched: LONG_AGO }).watched
    ).toEqual(LONG_AGO);
  });

  test("is unknown from a hub too old to send it, or one that sends something else", () => {
    expect(snapshotSchema.parse(shot).watched).toBeUndefined();
    expect(
      snapshotSchema.parse({ ...shot, watched: ["edge-7"] }).watched
    ).toBeUndefined();
  });
});
