import { describe, expect, test } from "bun:test";

import { latencyBands, latencyPercentiles } from "@/lib/latency";
import { BAR_COUNT, snapshotSchema } from "@/lib/machines";
import type { Machine } from "@/lib/machines";

const sampleMachine: Machine = {
  apps: [],
  devbox: null,
  here: false,
  rex: null,
  kind: "computer",
  name: "edge-7",
  spoke: null,
  state: "online",
  t3: {
    environmentId: "id",
    label: "edge-7",
    latencyMs: 38,
    link: null,
    url: "https://edge-7.example.com",
    version: "0.1.14",
  },
  tailscale: {
    dns: "edge-7.tail1234.ts.net",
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
};

const repeat = <T>(count: number, value: T) =>
  Array.from({ length: count }, () => value);

describe("latencyBands", () => {
  test("pools every machine's answers in a half hour before it takes the percentiles", () => {
    const fast = Array.from({ length: 30 }, (_, index) => index + 1);
    const slow = Array.from({ length: 30 }, () => 1000);
    const bands = latencyBands([fast, slow], 60);

    expect(bands.p50).toHaveLength(BAR_COUNT);
    expect(bands.p50.at(-1)).toBe(515);
    expect(bands.p95.at(-1)).toBe(1000);
    expect(bands.p99.at(-1)).toBe(1000);
  });

  test("a half hour with no answer from any machine is left empty", () => {
    const bands = latencyBands([[null, null], [42]], 60);

    expect(bands.p50.slice(-2)).toEqual([null, 42]);
    expect(bands.p99.slice(0, -1).every((value) => value === null)).toBe(true);
  });

  test("lines up machines whose histories differ in length by their newest sample", () => {
    const long = Array.from({ length: 60 }, (_, index) =>
      index < 30 ? 10 : 20
    );

    const bands = latencyBands([long, [20]], 60);

    expect(bands.p50.slice(-2)).toEqual([10, 20]);
  });
});

describe("latencyPercentiles", () => {
  test("says nothing when fewer than 30 samples answered", () => {
    expect(latencyPercentiles([])).toBeNull();
    expect(latencyPercentiles(repeat(29, 18))).toBeNull();
    expect(
      latencyPercentiles([...repeat(100, null), ...repeat(29, 18)])
    ).toBeNull();
  });

  test("reads p50, p95 and p99 from the answered samples in whole milliseconds", () => {
    const samples = Array.from(
      { length: 100 },
      (_, index) => index + 1
    ).flatMap((value) => [value, null]);

    expect(latencyPercentiles(samples)).toEqual({ p50: 51, p95: 95, p99: 99 });
  });

  test("a machine that always answers in the same time has one number for all three", () => {
    expect(latencyPercentiles(repeat(30, 38))).toEqual({
      p50: 38,
      p95: 38,
      p99: 38,
    });
  });
});

describe("snapshotSchema latency compatibility", () => {
  test("defaults history.latency to an empty object for older snapshots", () => {
    const parsed = snapshotSchema.parse({
      generatedAt: "2026-11-27T00:00:00.000Z",
      history: {
        sampleSeconds: 60,
        startedAt: "2026-11-26T00:00:00.000Z",
        states: { "edge-7": "1" },
      },
      latest: { t3: "0.1.14" },
      machines: [sampleMachine],
      tailscale: true,
    });

    expect(parsed.history.latency).toEqual({});
  });
});
