import { describe, expect, test } from "bun:test";

import { hubLinkLines, jumpRows, usageRows } from "@/lib/aside";
import type { Host, Machine } from "@/lib/machines";

const NOW = Date.parse("2026-12-02T10:00:00Z");
const GB = 1024 ** 3;

const service = (unit: string, active: string) => ({
  description: "",
  restarts: 0,
  since: null,
  sub: active === "active" ? "running" : "dead",
  active,
  unit,
});

const HOST: Host = {
  disks: [
    {
      device: "/dev/vda1",
      fs: "ext4",
      mount: "/",
      total: 160 * GB,
      used: 29 * GB,
    },
  ],
  ports: [{ address: "0.0.0.0", port: 22, process: "sshd", protocol: "tcp" }],
  processes: [],
  receivedAt: "2026-12-02T09:59:30Z",
  root: true,
  services: [
    service("ssh.service", "active"),
    service("nginx.service", "failed"),
    service("cron.service", "active"),
  ],
  swap: null,
  updates: {
    checkedAt: "2026-12-02T09:00:00Z",
    pending: 14,
    rebootRequired: true,
    security: 4,
  },
};

const machine = (over: Partial<Machine> = {}) =>
  ({
    apps: [],
    chosen: null,
    devbox: null,
    here: false,
    installed: null,
    kind: "vm",
    name: "edge-7",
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

const tailnet = (os: string) => ({
  os,
  dns: "edge-7.tail1234.ts.net",
  ip: "tailscale-ip-21",
  lastSeen: null,
  online: true,
});

const VITALS = {
  cores: 4,
  cpu: 42,
  disk: { total: 160 * GB, used: 29 * GB },
  load: 0.3,
  memory: { total: 8 * GB, used: 4.6 * GB },
  network: null,
};

describe("usageRows", () => {
  test("says CPU against its cores, memory and disk against their size", () => {
    expect(
      usageRows(machine({ vitals: VITALS })).map(({ label, percent, text }) => [
        label,
        percent,
        text,
      ])
    ).toEqual([
      ["CPU", 42, "42% of 4 cores"],
      ["Memory", 57, "4.6 of 8.0 GiB"],
      ["Disk", 18, "29 of 160 GiB"],
    ]);
  });

  test("leaves out a reading the machine did not send", () => {
    const rows = usageRows(
      machine({
        vitals: {
          cpu: null,
          disk: VITALS.disk,
          load: VITALS.load,
          memory: VITALS.memory,
          network: null,
        },
      })
    );

    expect(rows.map(({ label }) => label)).toEqual(["Memory", "Disk"]);
    expect(usageRows(machine())).toEqual([]);
  });

  test("reads the disk from devboxd's root disk without a spoke's report", () => {
    expect(
      usageRows(machine({ host: HOST })).map(({ label, text }) => [label, text])
    ).toEqual([["Disk", "29 of 160 GiB"]]);
  });
});

const byKey = (m: Machine) =>
  new Map(jumpRows(m, NOW).map((row) => [row.key, row]));

describe("jumpRows", () => {
  test("says each tab's state in a few words, and what needs a look there", () => {
    const rows = byKey(
      machine({
        host: HOST,
        runs: [
          {
            endedAt: "2026-12-02T09:50:00Z",
            id: "20261202T094000000Z-a",
            startedAt: "2026-12-02T09:40:00Z",
            status: "failed",
            tail: [],
            what: "apply",
          },
        ],
      })
    );

    expect(rows.get("services")?.state).toBe("2 of 3");
    expect(rows.get("services")?.note).toEqual({
      text: "1 failed",
      tone: "urgent",
    });
    expect(rows.get("network")?.state).toBe("1 listening");
    expect(rows.get("updates")?.state).toBe("14 waiting");
    expect(rows.get("updates")?.note).toEqual({
      text: "4 security, reboot",
      tone: "warning",
    });
    expect(rows.get("activity")?.state).toBe("20m ago");
    expect(rows.get("activity")?.note?.tone).toBe("urgent");
    expect(rows.get("logs")?.href).toBe("#/machines/edge-7/logs");
    expect(rows.get("agents")?.href).toBe("#/agents?machine=edge-7");
  });

  test("leaves out a state the machine did not send, and keeps the way to its tab", () => {
    const rows = jumpRows(machine(), NOW);

    expect(rows.map(({ state }) => state)).toEqual([
      null,
      null,
      null,
      null,
      null,
      null,
      null,
    ]);
    expect(rows.map(({ label }) => label)).toEqual([
      "Services",
      "Network",
      "Updates",
      "Agents",
      "Logs",
      "Activity",
      "Workspace",
    ]);
  });

  test("says Up to date when nothing waits", () => {
    const host: Host = {
      ...HOST,
      updates: {
        checkedAt: "2026-12-02T09:00:00Z",
        pending: 0,
        rebootRequired: false,
        security: 0,
      },
    };

    expect(byKey(machine({ host })).get("updates")?.state).toBe("Up to date");
    expect(byKey(machine({ host })).get("updates")?.note).toBeNull();
  });
});

describe("hubLinkLines", () => {
  test("says whether devbox trusts this hub, whether it is linked for agents, and its latency", () => {
    const lines = hubLinkLines(
      machine({
        devbox: { commit: null, version: "0.1.0" },
        host: HOST,
        latencyMs: 9,
        spoke: "untrusted",
        t3: {
          environmentId: "env-1",
          label: "T3 Code",
          latencyMs: 40,
          link: null,
          url: null,
          version: null,
        },
      }),
      NOW,
      8
    );

    expect(lines.map(({ off, text }) => [text, off])).toEqual([
      ["devbox 0.1.0 does not trust this hub", true],
      ["Not linked for agents", true],
      ["8 ms to the hub, p50", false],
    ]);
  });

  test("says an offline machine is not linked for agents, as for an online one, and that it runs no devboxd", () => {
    expect(
      hubLinkLines(
        machine({ state: "offline", tailscale: tailnet("linux") }),
        NOW,
        null
      ).map(({ text }) => text)
    ).toEqual(["Not linked for agents", "Runs no devboxd"]);
  });

  test("names devbox as the one that trusts this hub, or not, when the machine sends no version", () => {
    expect(
      hubLinkLines(machine({ spoke: "untrusted" }), NOW, null).find(
        ({ key }) => key === "trust"
      )?.text
    ).toBe("devbox does not trust this hub");
    expect(
      hubLinkLines(machine({ spoke: "trusted" }), NOW, null).find(
        ({ key }) => key === "trust"
      )?.text
    ).toBe("devbox trusts this hub");
  });

  test("says nothing of devboxd on Windows or macOS, where it is not released, and leaves out what nothing told the hub", () => {
    const daemon = (over: Partial<Machine>) =>
      hubLinkLines(machine(over), NOW, null).some(
        ({ key }) => key === "daemon"
      );

    expect(daemon({ kind: "windows", tailscale: tailnet("windows") })).toBe(
      false
    );
    expect(daemon({ kind: "mac", tailscale: tailnet("macOS") })).toBe(false);
    expect(daemon({ kind: "wsl" })).toBe(true);
    expect(daemon({ tailscale: tailnet("linux") })).toBe(true);
    expect(daemon({ host: HOST, tailscale: tailnet("linux") })).toBe(false);
    expect(hubLinkLines(machine(), NOW, null)).toEqual([]);
  });
});
