import { describe, expect, test } from "bun:test";

import { inventoryReader } from "@devbox/daemon/host/inventory.ts";
import { MOST_PORTS } from "@devbox/daemon/host/ports.ts";
import { MAX_HOST_FRAME_BYTES } from "@devbox/machine/wire.ts";

import { makeMachine } from "./support/host.ts";
import type { FakeMachine } from "./support/host.ts";
import { writeRoot } from "./support/proc.ts";
import { runWith } from "./support/run.ts";

const SS = [
  'udp   UNCONN 0      0          127.0.0.53%lo:53         0.0.0.0:*    users:(("systemd-resolve",pid=612,fd=13))',
  "udp   UNCONN 0      0                0.0.0.0:41641      0.0.0.0:*",
  'tcp   LISTEN 0      4096             0.0.0.0:22         0.0.0.0:*    users:(("sshd",pid=901,fd=3),("systemd",pid=1,fd=58))',
  "tcp   LISTEN 0      511            127.0.0.1:3773       0.0.0.0:*",
  'tcp   LISTEN 0      4096                [::]:22            [::]:*    users:(("sshd",pid=901,fd=4))',
  "tcp   LISTEN 0      511                    *:443              *:*",
  "",
].join("\n");

const listing = (m: FakeMachine, listed: string) => {
  const before = m.respond;
  m.respond = (argv) =>
    argv.join(" ") === "ss -H -ltnup"
      ? { code: 0, stdout: listed, stderr: "" }
      : before(argv);
};

const inventoryOf = async (m: FakeMachine) => {
  const { value } = await runWith(m, inventoryReader());

  return value;
};

const listen = (protocol: string, at: string, process: string, pid: number) =>
  `${protocol}   LISTEN 0      511      ${at}       0.0.0.0:*    users:(("${process}",pid=${pid},fd=3))`;

const showing = (m: FakeMachine, units: readonly string[]) => {
  m.respond = (argv) =>
    argv[0] === "systemctl" && argv[1] === "show"
      ? {
          code: 0,
          stderr: "",
          stdout: units
            .map((unit) =>
              [
                `Id=${unit}`,
                `Description=${unit}`,
                "LoadState=loaded",
                "ActiveState=active",
                "SubState=running",
                "",
              ].join("\n")
            )
            .join("\n"),
        }
      : undefined;
};

const servicePorts = (inventory: Awaited<ReturnType<typeof inventoryOf>>) =>
  Object.fromEntries(
    inventory.services.map(({ unit, ports }) => [unit, ports])
  );

describe("devboxd's listening ports", () => {
  test("are each socket ss lists, lowest port first, with the process where ss shows it", async () => {
    const m = makeMachine();
    listing(m, SS);

    const { ports } = await inventoryOf(m);

    expect(ports).toEqual([
      { protocol: "tcp", address: "0.0.0.0", port: 22, process: "sshd" },
      { protocol: "tcp", address: "::", port: 22, process: "sshd" },
      {
        protocol: "udp",
        address: "127.0.0.53%lo",
        port: 53,
        process: "systemd-resolve",
      },
      { protocol: "tcp", address: "*", port: 443, process: null },
      { protocol: "tcp", address: "127.0.0.1", port: 3773, process: null },
      { protocol: "udp", address: "0.0.0.0", port: 41_641, process: null },
    ]);
  });

  test("are the lowest MOST_PORTS of thousands, so the host frame stays small", async () => {
    const listening = Array.from({ length: 3700 }, (_, i) => 60_000 - i * 13);
    const m = makeMachine();
    listing(
      m,
      listening
        .map((port) => listen("tcp", `127.0.0.1:${port}`, "worker", port))
        .join("\n")
    );

    const { ports } = await inventoryOf(m);

    expect(ports.map(({ port }) => port)).toEqual(
      listening.toSorted((a, b) => a - b).slice(0, MOST_PORTS)
    );
    expect(Buffer.byteLength(JSON.stringify(ports))).toBeLessThan(
      MAX_HOST_FRAME_BYTES / 8
    );
  });

  test("are none on a machine with no ss", async () => {
    const { ports } = await inventoryOf(makeMachine());

    expect(ports).toEqual([]);
  });
});

describe("the ports a service listens on", () => {
  test("are those of each socket a process in its control group holds, each once, and none of a process in no service", async () => {
    const m = makeMachine({ systemd: true });

    showing(m, [
      "nginx.service",
      "ssh.service",
      "postgresql.service",
      "user@1000.service",
      "cron.service",
    ]);

    listing(
      m,
      [
        listen("tcp", "0.0.0.0:443", "nginx", 812),
        listen("tcp", "[::]:443", "nginx", 813),
        listen("tcp", "0.0.0.0:80", "nginx", 812),
        listen("udp", "0.0.0.0:443", "nginx", 812),
        'tcp   LISTEN 0      4096             0.0.0.0:22         0.0.0.0:*    users:(("sshd",pid=901,fd=3),("systemd",pid=1,fd=58))',
        listen("tcp", "127.0.0.1:5432", "postgres", 1200),
        listen("tcp", "127.0.0.1:3773", "t3", 7000),
        listen("tcp", "127.0.0.1:5173", "vite", 6000),
        listen("tcp", "127.0.0.1:8080", "gone", 5555),
        "tcp   LISTEN 0      4096       127.0.0.53%lo:53         0.0.0.0:*",
      ].join("\n")
    );

    writeRoot(m, "proc/812/cgroup", "0::/system.slice/nginx.service\n");
    writeRoot(m, "proc/813/cgroup", "0::/system.slice/nginx.service\n");
    writeRoot(m, "proc/901/cgroup", "0::/system.slice/ssh.service\n");
    writeRoot(m, "proc/1/cgroup", "0::/init.scope\n");
    writeRoot(
      m,
      "proc/1200/cgroup",
      "12:pids:/system.slice/postgresql.service\n1:name=systemd:/system.slice/postgresql.service\n"
    );
    writeRoot(
      m,
      "proc/7000/cgroup",
      "0::/user.slice/user-1000.slice/user@1000.service/app.slice/t3code.service\n"
    );
    writeRoot(
      m,
      "proc/6000/cgroup",
      "0::/user.slice/user-1000.slice/session-3.scope\n"
    );

    const inventory = await inventoryOf(m);

    expect(servicePorts(inventory)).toEqual({
      "nginx.service": [
        { protocol: "tcp", port: 80 },
        { protocol: "tcp", port: 443 },
        { protocol: "udp", port: 443 },
      ],
      "ssh.service": [{ protocol: "tcp", port: 22 }],
      "postgresql.service": [{ protocol: "tcp", port: 5432 }],
      "user@1000.service": [{ protocol: "tcp", port: 3773 }],
      "cron.service": [],
    });
    expect(inventory.ports).toHaveLength(10);
  });

  test("are the lowest 8 of a service that listens on more", async () => {
    const m = makeMachine({ systemd: true });
    showing(m, ["dev.service"]);

    const listening = [
      9000, 3000, 8443, 3001, 5000, 4000, 7000, 6000, 3002, 80,
    ];

    listing(
      m,
      listening
        .map((port) => listen("tcp", `0.0.0.0:${port}`, "dev", 4242))
        .join("\n")
    );
    writeRoot(m, "proc/4242/cgroup", "0::/system.slice/dev.service\n");

    const inventory = await inventoryOf(m);

    expect(inventory.services[0]?.ports?.map(({ port }) => port)).toEqual([
      80, 3000, 3001, 3002, 4000, 5000, 6000, 7000,
    ]);
  });
});
