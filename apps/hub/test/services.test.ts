import { describe, expect, test } from "bun:test";

import { cpuGauge, litOf, SEGMENTS } from "@/lib/gauge";
import { uptimeText } from "@/lib/host";
import type { Service } from "@/lib/host";
import {
  countsOf,
  reportsUsage,
  rowOf,
  serviceRows,
  stateOf,
} from "@/lib/services";
import type { ServiceFilter, ServiceSort } from "@/lib/services";

const NOW = Date.parse("2026-12-09T12:00:00.000Z");
const GIB = 1024 ** 3;
const MIB = 1024 ** 2;

const service = (over: Partial<Service> & Pick<Service, "unit">) =>
  ({
    active: "active",
    description: "",
    restarts: 0,
    since: "2026-12-01T00:00:00.000Z",
    sub: "running",
    ...over,
  }) satisfies Service;

const SERVICES = [
  service({
    cpu: 0.4,
    description: "OpenBSD Secure Shell server",
    memory: 6 * MIB,
    unit: "ssh.service",
  }),
  service({ active: "failed", sub: "failed", unit: "nginx.service" }),
  service({
    cpu: 31,
    description: "Docker",
    memory: 900 * MIB,
    unit: "docker.service",
  }),
  service({ active: "failed", sub: "failed", unit: "backup.service" }),
  service({
    active: "inactive",
    since: null,
    sub: "dead",
    unit: "cups.service",
  }),
  service({
    active: "activating",
    restarts: 7,
    sub: "auto-restart",
    unit: "minio.service",
  }),
  service({
    cpu: 8,
    memory: 380 * MIB,
    ports: [
      { port: 6379, protocol: "tcp" },
      { port: 6379, protocol: "tcp6" },
    ],
    unit: "redis-server.service",
  }),
];

const units = (filter: ServiceFilter, query = "", sort: ServiceSort = "need") =>
  serviceRows(
    SERVICES,
    { filter, query, sort },
    { cores: null, memory: 16 * GIB },
    NOW
  ).map(({ unit }) => unit);

describe("the rows of a Services table", () => {
  test("put the failed ones first, then a service that keeps crashing, then the rest by group and name", () => {
    expect(units("all")).toEqual([
      "backup.service",
      "nginx.service",
      "minio.service",
      "docker.service",
      "redis-server.service",
      "ssh.service",
      "cups.service",
    ]);
  });

  test("keep only the group the person picks, and count each group", () => {
    expect(units("problem")).toEqual([
      "backup.service",
      "nginx.service",
      "minio.service",
    ]);
    expect(units("stopped")).toEqual(["cups.service"]);
    expect(countsOf(SERVICES)).toEqual({
      all: 7,
      problem: 3,
      running: 3,
      stopped: 1,
    });
  });

  test("count every service in exactly one group", () => {
    const { all, problem, running, stopped } = countsOf(SERVICES);

    expect(problem + running + stopped).toBe(all);
  });

  test("find a service by its unit, its description, its brand or its kind, in any case", () => {
    expect(units("all", "SSH")).toEqual(["ssh.service"]);
    expect(units("all", "openssh")).toEqual(["ssh.service"]);
    expect(units("all", "web server")).toEqual(["nginx.service"]);
    expect(units("all", "object storage")).toEqual(["minio.service"]);
    expect(units("all", " docker ")).toEqual(["docker.service"]);
    expect(units("problem", "docker")).toEqual([]);
  });

  test("sort busiest first by CPU or memory, with no reading last and by name", () => {
    expect(units("running", "", "cpu")).toEqual([
      "docker.service",
      "redis-server.service",
      "ssh.service",
    ]);
    expect(units("all", "", "memory").slice(0, 3)).toEqual([
      "docker.service",
      "redis-server.service",
      "ssh.service",
    ]);
    expect(units("all", "", "name")).toEqual([
      "backup.service",
      "cups.service",
      "docker.service",
      "minio.service",
      "nginx.service",
      "redis-server.service",
      "ssh.service",
    ]);
  });
});

const row = (unit: string) => {
  const found = SERVICES.find((each) => each.unit === unit);

  if (found === undefined) {
    throw new Error(unit);
  }

  return rowOf(found, { cores: null, memory: 16 * GIB }, NOW);
};

const memoryOf = (bytes: number) =>
  rowOf(
    service({ memory: bytes, unit: "a.service" }),
    { cores: null, memory: null },
    NOW
  ).memory?.value;

describe("one row", () => {
  test("names the unit without .service, and says what kind of thing it is", () => {
    expect(row("redis-server.service")).toMatchObject({
      line: "Redis · cache",
      name: "redis-server",
    });
    expect(row("nginx.service").line).toBe("web server");
    expect(row("ssh.service").line).toBe("ssh");
  });

  test("falls back to systemd's description for a unit the page does not know", () => {
    expect(
      rowOf(
        service({
          description: "Nightly restic backup",
          unit: "backup.service",
        }),
        { cores: null, memory: null },
        NOW
      ).line
    ).toBe("Nightly restic backup");
    expect(
      rowOf(
        service({ unit: "acme.service" }),
        { cores: null, memory: null },
        NOW
      ).line
    ).toBe("systemd service");
  });

  test("says its memory against the machine's, in binary units", () => {
    expect(row("redis-server.service").memory).toEqual({
      of: "of 16 GiB",
      value: "380 MiB",
    });
    expect(
      rowOf(
        service({ memory: 3.3 * GIB, unit: "postgresql.service" }),
        { cores: null, memory: null },
        NOW
      ).memory
    ).toEqual({ of: null, value: "3.3 GiB" });
  });

  test("says memory under half a MiB in KiB, and never 0 for memory a service holds", () => {
    expect(memoryOf(300 * 1024)).toBe("300 KiB");
    expect(memoryOf(200)).toBe("1 KiB");
    expect(memoryOf(0)).toBe("0 KiB");
    expect(memoryOf(MIB / 2)).toBe("1 MiB");
  });

  test("lists each port once, lowest first, and each socket with its protocol", () => {
    expect(row("redis-server.service")).toMatchObject({
      ports: [":6379"],
      sockets: ["6379/tcp", "6379/tcp6"],
    });
    expect(
      rowOf(
        service({ ports: [], unit: "cron.service" }),
        { cores: null, memory: null },
        NOW
      ).ports
    ).toEqual([]);
  });

  test("says nothing of the ports of a service whose devboxd could not list the machine's sockets", () => {
    expect(row("ssh.service")).toMatchObject({ ports: null, sockets: [] });
  });

  test("has no CPU reading for a service that does not run, whatever devboxd sent", () => {
    expect(row("cups.service").cpu).toBeNull();
    expect(
      rowOf(
        service({ active: "failed", cpu: 0, sub: "failed", unit: "x.service" }),
        { cores: null, memory: null },
        NOW
      ).cpu
    ).toBeNull();
  });

  test("says how long a running service has run, and how long a failed one has been down", () => {
    expect(row("ssh.service").since).toEqual({ running: true, text: "8d 12h" });
    expect(row("nginx.service").since).toEqual({
      running: false,
      text: "8d 12h",
    });
    expect(row("cups.service").since).toBeNull();
  });
});

describe("an uptime", () => {
  test.each([
    [37 * 3_600_000, "1d 13h"],
    [(9 * 24 + 2) * 3_600_000 + 500_000, "9d 2h"],
    [5 * 3_600_000, "5h"],
    [3 * 3_600_000 + 20 * 60_000, "3h 20m"],
    [12 * 60_000 + 59_000, "12m"],
    [45_000, "45s"],
    [-1000, "0s"],
  ])("of %d ms is %s", (ms, text) => {
    expect(uptimeText(ms)).toBe(text);
  });
});

describe("a service's state", () => {
  test.each([
    ["active", "running", "running", "ok", "Running"],
    ["active", "exited", "stopped", "idle", "Exited"],
    ["reloading", "reload", "running", "ok", "Reloading"],
    ["activating", "start", "running", "idle", "Starting"],
    ["activating", "auto-restart", "problem", "warning", "Restarting"],
    ["failed", "failed", "problem", "urgent", "Failed"],
    ["inactive", "dead", "stopped", "idle", "Stopped"],
    ["deactivating", "stop", "stopped", "idle", "Deactivating"],
  ])("%s (%s) is %s, drawn %s, said %s", (active, sub, group, tone, word) => {
    expect({ group, tone, word }).toEqual(stateOf({ active, sub }));
  });
});

describe("what devboxd reports of each service", () => {
  test("is nothing from one too old to send CPU, memory or ports, which is not a service with no reading", () => {
    expect(reportsUsage({ services: [service({ unit: "a.service" })] })).toBe(
      false
    );
    expect(
      reportsUsage({ services: [service({ cpu: null, unit: "a.service" })] })
    ).toBe(true);
  });
});

describe("a CPU gauge", () => {
  test("lights one segment in twenty for each 5% of one core, and all of them from one core up", () => {
    expect(litOf(0)).toBe(0);
    expect(litOf(9)).toBe(2);
    expect(litOf(100)).toBe(SEGMENTS);
    expect(litOf(240)).toBe(SEGMENTS);
  });

  test("says the figure as a percent of one core, past 100 on a machine with more", () => {
    expect(cpuGauge(240, null)).toMatchObject({
      level: "high",
      said: "240% of one core",
      text: "240%",
    });
    expect(cpuGauge(0.4, null)).toMatchObject({ level: "ok", text: "0.4%" });
  });

  test("is coloured by the share of the whole machine where its cores are known", () => {
    expect(cpuGauge(240, 8)).toMatchObject({
      level: "ok",
      lit: SEGMENTS,
      said: "240% of one core, 30% of all 8",
      text: "240%",
    });
    expect(cpuGauge(700, 8).level).toBe("warning");
    expect(cpuGauge(790, 8).level).toBe("high");
    expect(cpuGauge(90, 1).level).toBe("warning");
  });
});
