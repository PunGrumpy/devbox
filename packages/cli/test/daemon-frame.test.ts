import { describe, expect, test } from "bun:test";

import { hostFrameOf } from "@devbox/daemon/host/frame.ts";
import { inventoryReader } from "@devbox/daemon/host/inventory.ts";
import { MOST_PORTS } from "@devbox/daemon/host/ports.ts";
import { TOP } from "@devbox/daemon/host/processes.ts";
import { MOST_SERVICES } from "@devbox/daemon/host/services.ts";
import type { Inventory } from "@devbox/machine/inventory.ts";
import { HostFrame, MAX_HOST_FRAME_BYTES } from "@devbox/machine/wire.ts";
import { Effect, Schema } from "effect";

import { makeMachine } from "./support/host.ts";
import { PASSWD, writeProcesses, writeRoot } from "./support/proc.ts";
import type { FakeProcess } from "./support/proc.ts";
import { runWith } from "./support/run.ts";

const UNITS = 250;
const PORTS_EACH = 9;

const unitOf = (i: number) => `worker-${String(i).padStart(3, "0")}.service`;

const shown = (round: number) =>
  Array.from({ length: UNITS }, (_, i) =>
    [
      `Id=${unitOf(i)}`,
      `Description=A worker that drains queue ${i} of the nightly import, and writes what it finds`,
      "LoadState=loaded",
      "ActiveState=active",
      "SubState=running",
      "ActiveEnterTimestamp=Wed 2026-11-18 09:00:00 UTC",
      `NRestarts=${i % 4}`,
      `MainPID=${20_000 + i}`,
      `MemoryCurrent=${123_456_789 + i * 7919}`,
      `CPUUsageNSec=${(round + 1) * 1_234_567_891 * (i + 1)}`,
      `InvocationID=${i.toString(16).padStart(32, "0")}`,
      "",
    ].join("\n")
  ).join("\n");

const LISTENING = Array.from({ length: UNITS * PORTS_EACH }, (_, n) => {
  const i = Math.floor(n / PORTS_EACH);

  return `tcp   LISTEN 0      511      0.0.0.0:${10_000 + n}       0.0.0.0:*    users:(("worker-${i}",pid=${20_000 + i},fd=${n}))`;
}).join("\n");

const MANY = TOP * 4;

const PROCESSES = Array.from(
  { length: MANY },
  (_, i) =>
    ({
      pid: 1000 + i,
      name: `worker-${i}`,
      uid: i % 2 === 0 ? 0 : 1000,
      utime: 0,
      stime: 0,
      start: 5000 + i,
      rssKib: MANY - i,
    }) satisfies FakeProcess
);

const LONG = "\n".repeat(8192);

describe("devboxd's host frame", () => {
  test("for a machine with longer names than the hub reads, leaves out whole lists, says which, and keeps the rest", () => {
    const host = {
      root: true,
      swap: null,
      updates: null,
      ports: [],
      services: [],
      processes: Array.from({ length: TOP }, (_, pid) => ({
        pid,
        user: "root",
        name: LONG,
        cpu: 0,
        memory: 0,
      })),
      disks: [
        { mount: LONG, device: "/dev/vda1", fs: "ext4", total: 1, used: 0 },
      ],
      ops: ["journal"],
      unread: ["ports"],
    } satisfies Inventory;

    const frame = hostFrameOf(host);

    expect(Buffer.byteLength(frame)).toBeLessThanOrEqual(MAX_HOST_FRAME_BYTES);
    expect(Schema.decodeUnknownSync(HostFrame)(frame).host).toEqual({
      ...host,
      processes: [],
      unread: ["ports", "processes"],
    });
  });

  test("for a machine with more services, ports and processes than it sends, each service measured, fits in what the hub reads", async () => {
    const m = makeMachine({ systemd: true });
    let round = 0;

    m.respond = (argv) => {
      if (argv[0] === "systemctl" && argv[1] === "show") {
        return { code: 0, stdout: shown(round), stderr: "" };
      }

      return argv.join(" ") === "ss -H -ltnup"
        ? { code: 0, stdout: LISTENING, stderr: "" }
        : undefined;
    };

    writeRoot(m, "etc/passwd", PASSWD);
    writeRoot(
      m,
      "etc/os-release",
      'NAME="Ubuntu"\nID=ubuntu\nVERSION_ID="24.04"\n'
    );
    writeRoot(m, "sys/class/dmi/id/sys_vendor", "DigitalOcean\n");
    writeRoot(m, "sys/class/dmi/id/product_name", "Droplet\n");
    writeProcesses(m, 1000, PROCESSES);

    for (let i = 0; i < UNITS; i += 1) {
      writeRoot(
        m,
        `proc/${20_000 + i}/cgroup`,
        `0::/system.slice/${unitOf(i)}\n`
      );
    }

    const read = inventoryReader();

    const { value: host } = await runWith(
      m,
      Effect.gen(function* () {
        yield* read;
        round = 1;
        writeProcesses(
          m,
          1061.37,
          PROCESSES.map((p, i) => ({ ...p, utime: i * 3 }))
        );

        return yield* read;
      })
    );

    const frame = Schema.encodeSync(HostFrame)({
      kind: "host",
      host: { ...host, ops: ["restart-unit", "reboot", "updates", "journal"] },
    });

    expect(host.services).toHaveLength(MOST_SERVICES);
    expect(host.ports).toHaveLength(MOST_PORTS);
    expect(host.services.every(({ ports }) => ports?.length === 8)).toBe(true);
    expect(host.services.filter(({ cpu }) => cpu === null)).toEqual([]);
    expect(Buffer.byteLength(frame)).toBeLessThan(MAX_HOST_FRAME_BYTES);
  });
});
