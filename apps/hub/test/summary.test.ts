import { describe, expect, test } from "bun:test";

import { storageOf } from "@/lib/disks";
import type { Host, Machine } from "@/lib/machines";
import { summaryOf, t3osText, whatItIs } from "@/lib/summary";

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

const DROPLET = {
  disks: [],
  hardware: { product: "Droplet", vendor: "DigitalOcean" },
  ops: [],
  os: { id: "ubuntu", name: "Ubuntu", version: "24.04" },
  ports: [],
  processes: [],
  receivedAt: "2026-12-02T09:59:30Z",
  root: true,
  services: [],
  swap: null,
  updates: null,
} satisfies Host;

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

describe("whatItIs", () => {
  test("names the system, where it runs and how big, counting one core as one", () => {
    expect(
      whatItIs(
        machine({
          host: DROPLET,
          vitals: { ...VITALS, cores: 1 },
        })
      )
    ).toBe("Ubuntu 24.04 · WSL · DigitalOcean · 1 core · 8.0 GiB");
  });

  test("leaves out the provider when asked, and what the machine did not send", () => {
    expect(whatItIs(machine(), { provider: false })).toBe("Linux · WSL");
    expect(
      whatItIs(machine({ vitals: { ...VITALS, cores: 8 } }), {
        provider: false,
      })
    ).toBe("Linux · WSL · 8 cores · 8.0 GiB");
  });
});

describe("t3osText", () => {
  test("names t3os and its version beside the Ubuntu under it", () => {
    const on = machine({
      host: {
        ...DROPLET,
        os: { id: "ubuntu", name: "Ubuntu", t3os: "0.0.5", version: "26.04" },
      },
    });

    expect(t3osText(on)).toBe("t3os 0.0.5");
    expect(whatItIs(on)).toStartWith("Ubuntu 26.04 · t3os 0.0.5 · ");
  });

  test("is null on a machine without it", () => {
    expect(t3osText(machine())).toBeNull();
  });
});

describe("summaryOf", () => {
  test("gives a daemon's commit at seven characters", () => {
    const facts = summary({
      devbox: { commit: "0123456789abcdef", version: "0.2.0" },
      vitals: { ...VITALS, cores: 1 },
    });

    expect(facts.devbox).toEqual(["0.2.0", "0123456", null]);
    expect(facts["Up for"]).toBeUndefined();
  });

  test("says a machine off the tailnet is not on it where its address would be", () => {
    const facts = summary({});

    const address = summaryOf(machine(), NOW, null).find(
      ({ label }) => label === "Address"
    );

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

  test("leaves the last backup to what needs a look once that says it failed or is late", () => {
    const backup = {
      at: "2026-12-02T09:00:00Z",
      last: "failed",
      workedAt: null,
    } as const;

    const facts = summaryOf(machine({ backup }), NOW, null, [
      {
        at: null,
        kind: "backup",
        machine: "edge-7",
        severity: "warning",
        trouble: "failed",
        worked: null,
      },
    ]);

    expect(facts.map(({ label }) => label)).not.toContain("Backed up");
  });

  test("says whether the machine trusts this hub and whether this hub runs on it", () => {
    expect(summary({})["This hub"]).toEqual(["Trusted", null, null]);
    expect(summary({ here: true })["This hub"]).toEqual([
      "Trusted",
      null,
      "(runs here)",
    ]);
    expect(summary({ spoke: "untrusted" })["This hub"]?.[0]).toBe(
      "Not trusted"
    );
    expect(summary({ spoke: null })["This hub"]).toBeUndefined();
  });

  test("says how T3 Code is linked for agents, its access and the time it has left", () => {
    const linked = (status: string) =>
      summary({
        t3: {
          environmentId: "env-1",
          label: "T3 Code",
          latencyMs: 40,
          link: {
            status,
            access: "full-access",
            expiresAt: "2026-12-11T10:00:00Z",
            urls: [],
          },
          url: null,
          version: "0.9.4",
        },
      })["Agent link"];

    expect(linked("reachable")).toEqual([
      "Linked",
      null,
      "full-access, 9d left",
    ]);
    expect(linked("unreachable")?.[0]).toBe("Linked but unreachable");
    expect(summary({})["Agent link"]).toBeUndefined();
  });

  test("says a Linux machine runs no devboxd, and nothing of it where devboxd is not released", () => {
    expect(summary({}).devboxd?.[0]).toBe("Not installed");
    expect(summary({ kind: "mac" }).devboxd).toBeUndefined();
  });

  test("leaves T3 Code to the Apps section, as one app among the others", () => {
    expect(summary({})["T3 Code"]).toBeUndefined();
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

describe("storageOf", () => {
  test("has every disk devboxd read, the root first, and the swap", () => {
    const storage = storageOf(machine({ host: HOST, vitals: VITALS }));

    expect(
      storage?.disks.map(({ label, meter }) => [
        label,
        meter.value,
        meter.percent,
      ])
    ).toEqual([
      ["/", "29 of 160 GiB", "18%"],
      ["/data", "0.0 of 340 GiB", "0%"],
    ]);
    expect(storage?.swap?.percent).toBe("50%");
  });

  test("falls back to the spoke's home disk without devboxd, with no swap line, and is null with neither", () => {
    const storage = storageOf(machine({ vitals: VITALS }));

    expect(
      storage?.disks.map(({ label, meter }) => [label, meter.value])
    ).toEqual([["Home directory", "410 of 500 GiB"]]);
    expect(storage?.swap).toBeUndefined();
    expect(storageOf(machine())).toBeNull();
  });
});
