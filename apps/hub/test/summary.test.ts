import { describe, expect, test } from "bun:test";

import type { Host, Machine } from "@/lib/machines";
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

const summary = (over: Partial<Machine>) =>
  Object.fromEntries(
    summaryOf(machine(over), NOW, null).map(({ code, label, note, value }) => [
      label,
      [value, code, note],
    ])
  );

const backedUp = (backup: Machine["backup"]) =>
  summary({ backup })["Backed up"];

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

  test("names the system its kind implies off the tailnet, and says it is not on the tailnet where its address would be", () => {
    const facts = summary({});

    const address = summaryOf(machine(), NOW, null).find(
      ({ label }) => label === "Address"
    );

    expect(facts.System).toEqual(["Linux · WSL", null, null]);
    expect(facts.Address).toEqual(["Not on the tailnet.", null, null]);
    expect(address?.copy).toBe(false);
    expect(facts["Tailnet name"]).toBeUndefined();
  });

  test("gives the address it answers at to copy, on the tailnet or through its link", () => {
    const tailnet = summaryOf(
      machine({
        tailscale: {
          dns: "edge-7.tail1234.ts.net",
          ip: "tailscale-ip-21",
          lastSeen: null,
          online: true,
          os: "linux",
        },
      }),
      NOW,
      null
    ).find(({ label }) => label === "Address");

    expect(tailnet?.value).toBe("tailscale-ip-21");
    expect(tailnet?.copy).toBe(true);
  });

  test("says when the last backup that worked ended, and that a later one failed", () => {
    const worked = "2026-12-02T04:00:00Z";
    const at = "2026-12-02T09:00:00Z";

    expect(backedUp({ at: worked, last: "ok" })).toEqual([
      "6h ago",
      null,
      null,
    ]);
    expect(backedUp({ at, last: "failed", workedAt: worked })).toEqual([
      "6h ago",
      null,
      "(last run failed)",
    ]);
    expect(backedUp({ at, last: "failed", workedAt: null })).toEqual([
      "Not yet",
      null,
      "(last run failed)",
    ]);
  });

  test("tells backups that never ran from none set up", () => {
    expect(summary({ backup: { last: "never" } })["Backed up"]?.[0]).toBe(
      "Not yet"
    );
    expect(summary({ backup: null })["Backed up"]).toBeUndefined();
    expect(summary({})["Backed up"]).toBeUndefined();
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

const HOST: Host = {
  disks: [
    {
      device: "/dev/vdb1",
      fs: "xfs",
      mount: "/data",
      total: 340 * GB,
      used: 0,
    },
    {
      device: "/dev/vda1",
      fs: "ext4",
      mount: "/",
      total: 160 * GB,
      used: 29 * GB,
    },
  ],
  ports: [],
  processes: [
    { cpu: 0.4, memory: 0, name: "sshd", pid: 1, user: "root" },
    { cpu: 42, memory: 0, name: "node", pid: 2, user: "dev" },
  ],
  receivedAt: "2026-12-02T09:59:30Z",
  root: true,
  services: [],
  swap: { total: 2 * GB, used: GB },
  updates: null,
};

describe("liveOf", () => {
  test("gives CPU and memory as rings, then load, network each way with its unit apart, and the busiest process", () => {
    const live = liveOf(machine({ host: HOST, vitals: VITALS }));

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
        { label: "Load", level: "ok", unit: null, value: "40%" },
        { label: "Network in", level: "ok", unit: "B/s", value: "900" },
        { label: "Network out", level: "ok", unit: "kB/s", value: "57" },
        { label: "Busiest", level: "ok", unit: "node", value: "42%" },
      ],
    });
  });

  test("leaves out a reading the machine did not send, never drawing it as a dash", () => {
    const live = liveOf(
      machine({ vitals: { ...VITALS, cpu: null, network: null } })
    );

    expect(
      live.kind === "readings" && live.gauges.map(({ label }) => label)
    ).toEqual(["Memory"]);
    expect(
      live.kind === "readings" && live.readings.map(({ label }) => label)
    ).toEqual(["Load"]);
  });

  test("says why there is nothing to show for a machine with no report", () => {
    expect(liveOf(machine({ state: "offline" }))).toEqual({
      kind: "note",
      note: "Offline, so its daemon sends no readings.",
    });
  });
});

describe("storageOf", () => {
  test("draws every disk devboxd read, the root first, with the share of all of them and the swap", () => {
    const storage = storageOf(machine({ host: HOST, vitals: VITALS }));

    expect(
      storage?.disks.map(({ detail, meter, mount }) => [
        mount,
        detail,
        meter.value,
        meter.percent,
      ])
    ).toEqual([
      ["/", "/dev/vda1 · ext4", "29 of 160 GiB", "18%"],
      ["/data", "/dev/vdb1 · xfs", "0.0 of 340 GiB", "0%"],
    ]);
    expect(storage?.used).toBe("29 / 500 GiB");
    expect(storage?.total.percent).toBe("6%");
    expect(storage?.swap?.percent).toBe("50%");
  });

  test("falls back to the spoke's home disk without devboxd, with no swap line, and is null with neither", () => {
    const storage = storageOf(machine({ vitals: VITALS }));

    expect(
      storage?.disks.map(({ meter, mount }) => [mount, meter.value])
    ).toEqual([["Home directory", "410 of 500 GiB"]]);
    expect(storage?.swap).toBeUndefined();
    expect(storageOf(machine())).toBeNull();
  });
});
