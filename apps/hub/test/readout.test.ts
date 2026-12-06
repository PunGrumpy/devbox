import { describe, expect, test } from "bun:test";

import { BAR_COUNT, networkOf, vitalsMeters } from "@/lib/machines";
import type { Machine, Snapshot, Vitals } from "@/lib/machines";
import {
  latencyReadouts,
  networkReadout,
  onlineReadouts,
  readoutText,
  stateReadouts,
  vitalReadout,
} from "@/lib/readout";

const GENERATED_AT = new Date(2026, 11, 2, 14, 32).toISOString();

const machine = (name: string) =>
  ({
    apps: [],
    chosen: null,
    here: false,
    installed: null,
    kind: "vm",
    rex: null,
    runs: null,
    spoke: "trusted",
    state: "t3",
    t3: null,
    tailscale: null,
    tunnel: null,
    vitals: null,
    name,
  }) satisfies Machine;

const snapshotOf = (
  states: Record<string, string>,
  latency: Record<string, (number | null)[]> = {},
  sampleSeconds = 60,
  vitals: Snapshot["history"]["vitals"] = {}
) =>
  ({
    generatedAt: GENERATED_AT,
    history: {
      startedAt: GENERATED_AT,
      latency,
      sampleSeconds,
      states,
      vitals,
    },
    machines: Object.keys(states).map((name) => machine(name)),
  }) satisfies Pick<Snapshot, "generatedAt" | "history" | "machines">;

const repeat = <T>(count: number, value: T) =>
  Array.from({ length: count }, () => value);

describe("stateReadouts", () => {
  test("gives every bar the half hour it covers, on the person's clock, ending when the hub took the snapshot, the chart's now", () => {
    const readouts = stateReadouts(snapshotOf({ "edge-7": "2" }), "edge-7");

    expect(readouts).toHaveLength(BAR_COUNT);
    expect(readouts.at(-1)?.head).toBe("14:02 to 14:32");
    expect(readouts.at(-2)?.head).toBe("13:32 to 14:02");
    expect(readouts[0]?.head).toBe("14:32 to 15:02");
  });

  test("says what share of the half hour was up and how long each state lasted", () => {
    const readouts = stateReadouts(
      snapshotOf({ "edge-7": `${"2".repeat(18)}${"0".repeat(12)}` }),
      "edge-7"
    );

    expect(readouts.at(-1)?.lines).toEqual([
      "Up 60%",
      "T3 Code ready 18 min",
      "Offline 12 min",
    ]);
  });

  test("says a half hour with no sample has none, rather than calling it down", () => {
    const readouts = stateReadouts(
      snapshotOf({ "edge-7": `${" ".repeat(30)}${"1".repeat(30)}` }),
      "edge-7"
    );

    expect(readouts.at(-2)?.lines).toEqual(["No sample"]);
    expect(readouts[0]?.lines).toEqual(["No sample"]);
  });

  test("counts the minutes a half hour has no sample for beside those it has", () => {
    const readouts = stateReadouts(
      snapshotOf({ "edge-7": `${" ".repeat(10)}${"1".repeat(20)}` }),
      "edge-7"
    );

    expect(readouts.at(-1)?.lines).toEqual([
      "Up 100%",
      "T3 Code not ready 20 min",
      "No sample 10 min",
    ]);
  });

  test("says a state lasted under a minute rather than 0 min, at any sample rate", () => {
    const readouts = stateReadouts(
      snapshotOf({ "edge-7": `${"2".repeat(1799)}0` }, {}, 1),
      "edge-7"
    );

    expect(readouts.at(-1)?.lines).toEqual([
      "Up 100%",
      "T3 Code ready 30 min",
      "Offline under 1 min",
    ]);
  });

  test("never counts more minutes than the half hour holds", () => {
    const readouts = stateReadouts(
      snapshotOf(
        { "edge-7": `${"2".repeat(2)}${"1".repeat(2)}${"0".repeat(36)}` },
        {},
        45
      ),
      "edge-7"
    );

    const minutes = (readouts.at(-1)?.lines ?? [])
      .slice(1)
      .map((line) => Number(line.split(" ").at(-2)));

    expect(minutes.reduce((sum, each) => sum + each, 0)).toBe(30);
  });
});

describe("onlineReadouts", () => {
  test("counts the machines online throughout the half hour against the whole fleet, as the chart's axis does, then those offline at some point in it or with no sample", () => {
    const readouts = onlineReadouts(
      snapshotOf({
        a: "2".repeat(30),
        b: `${"1".repeat(29)}0`,
        c: "",
        d: `${"0".repeat(29)}1`,
      })
    );

    expect(readouts).toHaveLength(BAR_COUNT);
    expect(readouts.at(-1)).toEqual({
      head: "14:02 to 14:32",
      lines: [
        "1 of 4 machines online throughout",
        "2 offline at some point",
        "No sample from 1",
      ],
    });
    expect(readouts.at(-2)?.lines).toEqual(["No sample"]);
  });

  test("tells of a one-minute drop as the machine's own strip does", () => {
    const snapshot = snapshotOf({
      blip: `${"2".repeat(10)}0${"2".repeat(19)}`,
      ready: "2".repeat(30),
    });

    expect(stateReadouts(snapshot, "blip").at(-1)?.lines).toContain(
      "Offline 1 min"
    );
    expect(onlineReadouts(snapshot).at(-1)?.lines).toEqual([
      "1 of 2 machines online throughout",
      "1 offline at some point",
    ]);
  });
});

describe("latencyReadouts", () => {
  test("gives a half hour's p50, p95 and p99 across the named machines", () => {
    const readouts = latencyReadouts(
      snapshotOf(
        { a: "2".repeat(30), b: "2".repeat(30) },
        { a: repeat(30, 10), b: repeat(30, 50) }
      ),
      ["a", "b"]
    );

    expect(readouts.at(-1)?.lines).toEqual([
      "p50 30 ms",
      "p95 50 ms",
      "p99 50 ms",
    ]);
  });

  test("reads only the machines it is given", () => {
    const readouts = latencyReadouts(
      snapshotOf(
        { a: "2".repeat(30), b: "2".repeat(30) },
        { a: repeat(30, 42), b: repeat(30, 50) }
      ),
      ["a"]
    );

    expect(readouts.at(-1)?.lines).toEqual([
      "p50 42 ms",
      "p95 42 ms",
      "p99 42 ms",
    ]);
  });

  test("tells a half hour T3 Code did not answer in from one the hub has no sample of", () => {
    const readouts = latencyReadouts(
      snapshotOf(
        { a: `${"1".repeat(30)}${"2".repeat(30)}` },
        { a: [...repeat(30, null), ...repeat(30, 40)] }
      ),
      ["a"]
    );

    expect(readouts.at(-2)?.lines).toEqual(["No answer from T3 Code"]);
    expect(readouts.at(-3)?.lines).toEqual(["No sample"]);
  });

  test("says a half hour T3 Code answered in only through a link was not timed, not that T3 Code did not answer", () => {
    const readouts = latencyReadouts(
      snapshotOf(
        { a: `${"2".repeat(30)}${"1".repeat(30)}` },
        { a: repeat(60, null) }
      ),
      ["a"]
    );

    expect(readouts.at(-2)?.lines).toEqual([
      "Answered through a link, which the hub does not time",
    ]);
    expect(readouts.at(-1)?.lines).toEqual(["No answer from T3 Code"]);
  });
});

const GB = 1024 ** 3;

const VITALS: Vitals = {
  cpu: null,
  disk: { total: 100 * GB, used: 50 * GB },
  load: 3.6,
  memory: { total: 32 * GB, used: 26.4 * GB },
  network: null,
};

const readoutOf = (key: "disk" | "load" | "memory") => {
  const meter = vitalsMeters(VITALS).find((each) => each.key === key);

  if (meter === undefined) {
    throw new Error(`no ${key} meter`);
  }

  return vitalReadout(meter, VITALS);
};

describe("vitalReadout", () => {
  test("gives memory in gigabytes as its tile does, with its level and the levels the page marks", () => {
    expect(readoutOf("memory")).toEqual({
      head: "Memory, 83%, warning",
      lines: ["26 of 32 GB used", "Warning from 80%, high from 95%"],
    });
  });

  test("says load is for each core, and that it is high only past all the cores", () => {
    expect(readoutOf("load")).toEqual({
      head: "Load, 360%, high",
      lines: [
        "One-minute load average, 3.60 per core",
        "Warning from 80%, high past 100%",
      ],
    });
  });

  test("names no level for a reading that is fine", () => {
    expect(readoutOf("disk").head).toBe("Disk, 50%");
  });

  test("says CPU is across all cores, with memory's levels", () => {
    const vitals = { ...VITALS, cpu: 81.6 };
    const meter = vitalsMeters(vitals).find((each) => each.key === "cpu");

    expect(meter && vitalReadout(meter, vitals)).toEqual({
      head: "CPU, 82%, warning",
      lines: [
        "Time not idle across all cores",
        "Warning from 80%, high from 95%",
      ],
    });
  });
});

describe("networkReadout", () => {
  test("gives the rate with each way apart, and no level", () => {
    const network = networkOf({
      ...VITALS,
      network: { received: 1_200_000, sent: 57_000 },
    });

    expect(network && networkReadout(network)).toEqual({
      head: "Network, 1.3 MB/s",
      lines: ["Received 1.2 MB/s", "Sent 57 kB/s"],
    });
  });
});

describe("readoutText", () => {
  test("reads a readout as one phrase", () => {
    expect(
      readoutText({
        head: "14:02 to 14:32",
        lines: ["Up 60%", "Offline 12 min"],
      })
    ).toBe("14:02 to 14:32, Up 60%, Offline 12 min");
  });
});
