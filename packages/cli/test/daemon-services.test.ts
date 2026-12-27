import { describe, expect, test } from "bun:test";

import { MOST_SERVICES, servicesReader } from "@devbox/daemon/host/services.ts";
import { Effect } from "effect";

import { makeMachine } from "./support/host.ts";
import type { FakeMachine } from "./support/host.ts";
import { writeRoot } from "./support/proc.ts";
import { runWith } from "./support/run.ts";

const said = (stdout: string) => ({ stdout, code: 0, stderr: "" });

interface Shown {
  readonly id: string;
  readonly description: string;
  readonly load?: string;
  readonly active: string;
  readonly sub: string;
  readonly since: string;
  readonly restarts: number;
  readonly pid?: number;
  readonly memory?: string;
  readonly cpu?: string;
  readonly invocation?: string;
}

const block = (u: Shown) =>
  [
    `Id=${u.id}`,
    `Description=${u.description}`,
    `LoadState=${u.load ?? "loaded"}`,
    `ActiveState=${u.active}`,
    `SubState=${u.sub}`,
    `ActiveEnterTimestamp=${u.since}`,
    `NRestarts=${u.restarts}`,
    `MainPID=${u.pid ?? 0}`,
    `MemoryCurrent=${u.memory ?? "[not set]"}`,
    `CPUUsageNSec=${u.cpu ?? "[not set]"}`,
    `InvocationID=${u.invocation ?? ""}`,
    "",
  ].join("\n");

const SSH = {
  id: "ssh.service",
  description: "OpenBSD Secure Shell server",
  active: "active",
  sub: "running",
  since: "Wed 2026-11-18 09:00:00 UTC",
  restarts: 0,
} satisfies Shown;

const BACKUP = {
  id: "backup.service",
  description: "Nightly backup = restic to example.com",
  active: "failed",
  sub: "failed",
  since: "",
  restarts: 3,
} satisfies Shown;

const MISSING = {
  id: "plymouth-quit-wait.service",
  description: "plymouth-quit-wait.service",
  load: "not-found",
  active: "inactive",
  sub: "dead",
  since: "",
  restarts: 0,
} satisfies Shown;

const showing = (units: readonly Shown[], systemd = true) => {
  const m = makeMachine({ systemd });
  m.respond = (argv) =>
    argv[0] === "systemctl" && argv[1] === "show"
      ? said(units.map(block).join("\n"))
      : undefined;

  return m;
};

const INFINITY = "18446744073709551615";

const SECOND_NS = 1_000_000_000;

const twoRounds = async (
  first: readonly Shown[],
  second: readonly Shown[],
  uptimeAfter: number
) => {
  let shown = first;
  const m: FakeMachine = makeMachine({ systemd: true });
  m.respond = (argv) =>
    argv[0] === "systemctl" && argv[1] === "show"
      ? said(shown.map(block).join("\n"))
      : undefined;
  writeRoot(m, "proc/uptime", "1000.00 3000.00\n");
  const read = servicesReader();

  const { value } = await runWith(
    m,
    Effect.gen(function* () {
      const before = (yield* read) ?? [];
      shown = second;
      writeRoot(m, "proc/uptime", `${uptimeAfter.toFixed(2)} 3000.00\n`);
      const after = (yield* read) ?? [];

      return [before, after] as const;
    })
  );

  return value;
};

const cpuByUnit = (
  services: readonly { unit: string; cpu?: number | null }[]
) => Object.fromEntries(services.map(({ unit, cpu }) => [unit, cpu]));

const NGINX = {
  id: "nginx.service",
  description: "A high performance web server",
  active: "active",
  sub: "running",
  since: "Wed 2026-11-18 09:00:00 UTC",
  restarts: 0,
  pid: 812,
  memory: "27262976",
  cpu: String(40 * SECOND_NS),
  invocation: "5c1d0e7a9b8f4c2d8e6f1a2b3c4d5e6f",
} satisfies Shown;

describe("devboxd's services", () => {
  test("are each loaded service with its state, when it became active and its restarts, the failed first", async () => {
    const { value } = await runWith(
      showing([SSH, MISSING, BACKUP]),
      servicesReader()
    );

    expect(value).toEqual([
      {
        unit: "backup.service",
        description: "Nightly backup = restic to example.com",
        active: "failed",
        sub: "failed",
        since: null,
        restarts: 3,
        memory: null,
        cpu: null,
        pid: null,
      },
      {
        unit: "ssh.service",
        description: "OpenBSD Secure Shell server",
        active: "active",
        sub: "running",
        since: "2026-11-18T09:00:00.000Z",
        restarts: 0,
        memory: null,
        cpu: null,
        pid: null,
      },
    ]);
  });

  test("are cut to the most a round sends, and neither the failed nor the running are the ones cut", async () => {
    const stopped = Array.from(
      { length: 250 },
      (_, i) =>
        ({
          ...SSH,
          id: `idle-${String(i).padStart(3, "0")}.service`,
          active: "inactive",
          sub: "dead",
        }) satisfies Shown
    );

    const running = ["zy-1", "zy-2"].map(
      (name) => ({ ...SSH, id: `${name}.service` }) satisfies Shown
    );

    const failed = ["zz-1", "zz-2", "zz-3"].map(
      (name) => ({ ...BACKUP, id: `${name}.service` }) satisfies Shown
    );

    const { value } = await runWith(
      showing([...stopped, ...running, ...failed]),
      servicesReader()
    );

    expect(value).toHaveLength(MOST_SERVICES);
    expect(
      value?.slice(0, 5).map(({ unit, active }) => `${unit} ${active}`)
    ).toEqual([
      "zz-1.service failed",
      "zz-2.service failed",
      "zz-3.service failed",
      "zy-1.service active",
      "zy-2.service active",
    ]);
  });

  test("are not told on a machine with no systemctl, and are none on one without systemd", async () => {
    const noSystemctl = makeMachine({ systemd: true });
    noSystemctl.respond = (argv) =>
      argv[0] === "systemctl"
        ? { code: 127, stdout: "", stderr: "systemctl: not found" }
        : undefined;

    const noSystemd = showing([SSH], false);

    const [withoutSystemctl, withoutSystemd] = await Promise.all([
      runWith(noSystemctl, servicesReader()),
      runWith(noSystemd, servicesReader()),
    ]);

    expect([withoutSystemctl.value, withoutSystemd.value]).toEqual([null, []]);
    expect(noSystemd.calls).toEqual([]);
  });

  test("use the bytes systemd counts for each, and none where it counts none or does not say, with the main process where there is one", async () => {
    const { value } = await runWith(
      showing([
        NGINX,
        { ...SSH, pid: 901, memory: "[not set]" },
        { ...BACKUP, id: "idle.service", memory: INFINITY },
      ]),
      servicesReader()
    );

    expect(
      value?.map(({ unit, memory, pid }) => ({ unit, memory, pid }))
    ).toEqual([
      { unit: "idle.service", memory: null, pid: null },
      { unit: "nginx.service", memory: 27_262_976, pid: 812 },
      { unit: "ssh.service", memory: null, pid: 901 },
    ]);
  });

  test("use none for CPU in the first round, and the percent of one core each used over the seconds that passed in the next", async () => {
    const [first, second] = await twoRounds(
      [NGINX, { ...SSH, cpu: String(2 * SECOND_NS), invocation: "a1" }],
      [
        { ...NGINX, cpu: String(49 * SECOND_NS) },
        { ...SSH, cpu: String(182 * SECOND_NS), invocation: "a1" },
      ],
      1090
    );

    expect(cpuByUnit(first)).toEqual({
      "nginx.service": null,
      "ssh.service": null,
    });

    const used = cpuByUnit(second);
    expect(used["nginx.service"]).toBeCloseTo(10, 6);
    expect(used["ssh.service"]).toBeCloseTo(200, 6);
  });

  test("use none for CPU of a unit that is inactive, failed or waiting to start again, though systemd keeps its count", async () => {
    const stopped = {
      ...SSH,
      id: "apt-daily.service",
      active: "inactive",
      sub: "dead",
      cpu: String(4 * SECOND_NS),
      invocation: "d1",
    } satisfies Shown;

    const failed = {
      ...BACKUP,
      cpu: String(2 * SECOND_NS),
      invocation: "e1",
    } satisfies Shown;

    const waiting = {
      ...SSH,
      id: "minio.service",
      active: "activating",
      sub: "auto-restart",
      cpu: String(3 * SECOND_NS),
      invocation: "f1",
    } satisfies Shown;

    const [, second] = await twoRounds(
      [NGINX, stopped, failed, waiting],
      [{ ...NGINX, cpu: String(46 * SECOND_NS) }, stopped, failed, waiting],
      1060
    );

    const used = cpuByUnit(second);
    expect(used["nginx.service"]).toBeCloseTo(10, 6);
    expect(used["apt-daily.service"]).toBeNull();
    expect(used["backup.service"]).toBeNull();
    expect(used["minio.service"]).toBeNull();
  });

  test("use none for CPU where a unit's count went back, where it started again since, and where systemd does not count it", async () => {
    const [, second] = await twoRounds(
      [
        NGINX,
        { ...SSH, cpu: String(3 * SECOND_NS), invocation: "b1" },
        {
          ...SSH,
          id: "cron.service",
          cpu: String(SECOND_NS),
          invocation: "c1",
        },
      ],
      [
        { ...NGINX, cpu: String(SECOND_NS) },
        { ...SSH, cpu: String(9 * SECOND_NS), invocation: "b2" },
        { ...SSH, id: "cron.service", invocation: "c1" },
      ],
      1060
    );

    expect(cpuByUnit(second)).toEqual({
      "nginx.service": null,
      "ssh.service": null,
      "cron.service": null,
    });
  });
});
