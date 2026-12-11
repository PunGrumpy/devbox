import { describe, expect, test } from "bun:test";

import type { Machine } from "@/lib/machines";
import { liveOf, servicesOf, storageOf, summaryOf } from "@/lib/summary";

const NOW = Date.parse("2026-12-02T10:00:00Z");
const GB = 1024 ** 3;

const VITALS = {
  bootedAt: "2026-12-01T09:00:00Z",
  cpu: 96,
  disk: { total: 500 * GB, used: 410 * GB },
  load: 0.4,
  memory: { total: 8 * GB, used: 2 * GB },
  network: { received: 900, sent: 57_000 },
};

const machine = (over: Partial<Machine> = {}) =>
  ({
    apps: [],
    chosen: { agents: [], apps: ["t3"], tools: [], skills: [] },
    devbox: null,
    here: false,
    installed: null,
    kind: "wsl",
    latencyMs: 12,
    name: "edge-7",
    rex: null,
    runs: [],
    spoke: "trusted",
    state: "online",
    t3: null,
    tailscale: null,
    tunnel: null,
    units: null,
    vitals: null,
    ...over,
  }) satisfies Machine;

const summary = (over: Partial<Machine>, p50: number | null = null) =>
  Object.fromEntries(
    summaryOf(machine(over), NOW, null, p50).map(
      ({ code, label, note, value }) => [label, [value, code, note]]
    )
  );

describe("summaryOf", () => {
  test("counts one core as one, and gives a daemon's commit at seven characters", () => {
    const facts = summary({
      devbox: { commit: "0123456789abcdef", version: "0.2.0" },
      vitals: { ...VITALS, cores: 1 },
    });

    expect(facts.Size).toEqual(["1 core · 8.0 GiB", null, null]);
    expect(facts.devbox).toEqual(["0.2.0", "0123456", null]);
    expect(facts["Up for"]).toEqual(["25h", null, null]);
  });

  test("names the system its kind implies off the tailnet, and the p50 once the hub has a day of samples", () => {
    const facts = summary({}, 9);

    expect(facts.System).toEqual(["Linux · WSL", null, null]);
    expect(facts.Address).toBeUndefined();
    expect(facts["Hub latency"]).toEqual(["9 ms", null, "p50"]);
  });

  test("says T3 Code in a few words, and leaves it out for an offline machine", () => {
    expect(summary({ chosen: null })["T3 Code"]?.[0]).toBe("None found");
    expect(summary({ state: "offline" })["T3 Code"]).toBeUndefined();
  });
});

describe("servicesOf", () => {
  test("marks each unit running, failed or neither, and counts restarts in words", () => {
    expect(
      servicesOf(
        machine({
          units: [
            { active: "active", restarts: 1, unit: "a.service" },
            { active: "failed", restarts: 0, unit: "b.service" },
            { active: "deactivating", restarts: 2, unit: "c.service" },
          ],
        })
      )
    ).toEqual({
      kind: "rows",
      rows: [
        {
          level: "active",
          restarts: "1 restart",
          state: "active",
          unit: "a.service",
        },
        { level: "failed", restarts: null, state: "failed", unit: "b.service" },
        {
          level: "other",
          restarts: "2 restarts",
          state: "deactivating",
          unit: "c.service",
        },
      ],
    });
  });

  test("tells a daemon that does not say apart from an offline machine, and from one without units", () => {
    expect(servicesOf(machine({ units: null }))).toEqual({
      kind: "note",
      note: "This machine's daemon does not say which units it runs.",
    });
    expect(servicesOf(machine({ state: "offline", units: null }))).toEqual({
      kind: "note",
      note: "Offline, so its daemon does not say which units it runs.",
    });
    expect(servicesOf(machine({ units: [] }))).toEqual({
      kind: "note",
      note: "This machine has no systemd units.",
    });
  });
});

describe("liveOf", () => {
  test("gives each reading with its level, and network each way with its unit apart", () => {
    const live = liveOf(machine({ vitals: VITALS }));

    expect(live).toEqual({
      gauges: [
        { label: "CPU", level: "high", percent: 96, said: "96%", text: "96%" },
        {
          label: "Memory",
          level: "ok",
          percent: 25,
          said: "2.0 of 8.0 GiB, 25%",
          text: "2.0 GiB",
        },
      ],
      kind: "readings",
      readings: [
        { label: "Network in", level: "ok", unit: "B/s", value: "900" },
        { label: "Network out", level: "ok", unit: "kB/s", value: "57" },
        { label: "Load", level: "ok", unit: null, value: "40%" },
        { label: "Disk", level: "warning", unit: null, value: "82%" },
      ],
    });
  });

  test("says why there is nothing to show for a machine with no report", () => {
    expect(liveOf(machine({ state: "offline" }))).toEqual({
      kind: "note",
      note: "Offline, so its daemon sends no readings.",
    });
  });
});

describe("storageOf", () => {
  test("is the disk's size, percent and level, or nothing with no report", () => {
    expect(storageOf(VITALS)).toEqual({
      fill: 82,
      level: "warning",
      percent: "82%",
      size: "410 of 500 GiB",
    });
    expect(storageOf(null)).toBeNull();
  });
});
