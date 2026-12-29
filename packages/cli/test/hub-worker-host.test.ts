import { describe, expect, test } from "bun:test";

import type { Inventory } from "@devbox/machine/inventory.ts";
import {
  HostFrame,
  MAX_ATTACHMENT_BYTES,
  MAX_HOST_FRAME_BYTES,
} from "@devbox/machine/wire.ts";
import { Schema } from "effect";

import { heard } from "../src/hub/api.ts";
import { enroll, take } from "../src/hub/enroll.ts";
import type { Kv } from "../src/hub/enroll.ts";
import {
  dropSent,
  forget,
  keepHost,
  passOverHost,
  served,
  tick,
} from "../src/hub/sample.ts";
import type { Attachment } from "../src/hub/sample.ts";
import { sentence } from "../src/hub/watch.ts";
import { memoryKv } from "./support/kv.ts";

const NOW = Date.parse("2026-11-30T12:00:30.000Z");
const MINUTE = 60_000;

const reported = (name: string, receivedAt = NOW) =>
  ({
    name,
    latest: {
      receivedAt,
      report: {
        name,
        trusts: [],
        kind: "computer",
        vitals: {
          load: 0.12,
          memory: { used: 5_100_000_000, total: 16_000_000_000 },
          disk: { used: 61, total: 100 },
          cpu: null,
          network: null,
        },
        t3: null,
        platform: "linux",
        links: [],
        tailnet: null,
      },
    },
  }) satisfies Attachment;

const inventoryWith = (processes: number) =>
  ({
    root: true,
    disks: [
      {
        mount: "/",
        device: "/dev/vda1",
        fs: "ext4",
        total: 100_000_000_000,
        used: 61_000_000_000,
      },
      {
        mount: "/boot/efi",
        device: "/dev/vda15",
        fs: "vfat",
        total: 104_000_000,
        used: 6_000_000,
      },
    ],
    swap: { used: 0, total: 2_000_000_000 },
    processes: Array.from({ length: processes }, (_, i) => ({
      pid: 1000 + i,
      user: i % 3 === 0 ? "root" : "edge",
      name: `worker-${i}`,
      cpu: (i % 17) * 0.5,
      memory: 40_000_000 + i * 1024,
    })),
    services: [
      {
        unit: "ssh.service",
        description: "OpenBSD Secure Shell server",
        active: "active",
        sub: "running",
        since: "2026-11-18T09:00:00.000Z",
        restarts: 0,
      },
      {
        unit: "backup.service",
        description: "Nightly backup",
        active: "failed",
        sub: "failed",
        since: null,
        restarts: 3,
      },
    ],
    ports: [
      { protocol: "tcp", address: "*", port: 22, process: "sshd" },
      { protocol: "udp", address: "*", port: 41_641, process: null },
    ],
    updates: {
      pending: 12,
      security: 3,
      rebootRequired: false,
      checkedAt: "2026-11-30T11:00:00.000Z",
    },
  }) satisfies Inventory;

const BIG = inventoryWith(300);
const SMALL = inventoryWith(2);

const rootUsed = (used: number) =>
  SMALL.disks.map((disk) =>
    disk.mount === "/" ? { ...disk, used, total: 100 } : disk
  );

const usedAt = (used: number, at: number) => {
  const { latest, name } = reported("edge-7", at);
  const { report } = latest;
  const vitals = { ...report.vitals, disk: { used, total: 100 } };

  return {
    name,
    latest: { ...latest, report: { ...report, vitals } },
  } satisfies Attachment;
};

const frameOf = (host: Inventory) =>
  Schema.encodeSync(HostFrame)({ kind: "host", host });

const joinedAs = (kv: Kv, name: string) => {
  take(kv, enroll(kv, name, NOW).code, NOW);
};

const sends = (kv: Kv, name: string, frame: string, at = NOW) => {
  const meant = heard({ name, latest: null }, frame, at);

  if (meant.kind === "host") {
    keepHost(kv, name, meant.host, meant.receivedAt);
  } else if (meant.kind === "host-passed-over") {
    passOverHost(kv, name, meant.receivedAt);
  }

  return meant;
};

const machineOf = (kv: Kv, attachments: readonly Attachment[], at = NOW) =>
  served(kv, attachments, at).machines.find(({ name }) => name === "edge-7");

const bytesOf = (text: string) => new TextEncoder().encode(text).length;

const frameLong = (bytes: number, letter = "x") => {
  const [like] = SMALL.processes;

  if (like === undefined) {
    throw new Error("the inventory has no process");
  }

  const named = (name: string) =>
    frameOf({ ...SMALL, processes: [{ ...like, name }] });

  const room = bytes - bytesOf(named(""));
  const whole = Math.floor(room / bytesOf(letter));

  return named(
    letter.repeat(whole) + "x".repeat(room - whole * bytesOf(letter))
  );
};

describe("a machine's inventory", () => {
  test("longer than a socket keeps is kept and served whole, with when the hub received it", () => {
    const kv = memoryKv();
    joinedAs(kv, "edge-7");
    const frame = frameOf(BIG);
    expect(new TextEncoder().encode(frame).length).toBeGreaterThan(
      MAX_ATTACHMENT_BYTES
    );

    expect(sends(kv, "edge-7", frame)).toMatchObject({ kind: "host" });

    expect(machineOf(kv, [reported("edge-7")])?.host).toEqual({
      ...BIG,
      receivedAt: "2026-11-30T12:00:30.000Z",
    });
  });

  test("is replaced by the next one the machine sends", () => {
    const kv = memoryKv();
    joinedAs(kv, "edge-7");
    sends(kv, "edge-7", frameOf(BIG));
    sends(kv, "edge-7", frameOf(SMALL), NOW + MINUTE);

    expect(machineOf(kv, [reported("edge-7")], NOW + MINUTE)?.host).toEqual({
      ...SMALL,
      receivedAt: "2026-11-30T12:01:30.000Z",
    });
  });

  test("names the ops its machine allows a hub to ask root for, an op newer than the hub too", () => {
    const kv = memoryKv();
    joinedAs(kv, "edge-7");
    const ops = ["restart-unit", "journal", "an-op-from-a-newer-devboxd"];
    sends(kv, "edge-7", frameOf({ ...SMALL, ops }));

    expect(machineOf(kv, [reported("edge-7")])?.host?.ops).toEqual(ops);
  });

  test("serves each service's memory, CPU, main process and ports, the machine's OS and its maker", () => {
    const kv = memoryKv();
    joinedAs(kv, "edge-7");

    const host = {
      ...SMALL,
      os: { id: "ubuntu", name: "Ubuntu", version: "24.04" },
      hardware: { vendor: "DigitalOcean", product: "Droplet" },
      services: [
        {
          unit: "ssh.service",
          description: "OpenBSD Secure Shell server",
          active: "active",
          sub: "running",
          since: "2026-11-18T09:00:00.000Z",
          restarts: 0,
          memory: 5_242_880,
          cpu: 0.25,
          pid: 901,
          ports: [{ protocol: "tcp", port: 22 }],
        },
        {
          unit: "backup.service",
          description: "Nightly backup",
          active: "failed",
          sub: "failed",
          since: null,
          restarts: 3,
          memory: null,
          cpu: null,
          pid: null,
          ports: [],
        },
      ],
    } satisfies Inventory;

    sends(kv, "edge-7", frameOf(host));

    expect(machineOf(kv, [reported("edge-7")])?.host).toEqual({
      ...host,
      receivedAt: "2026-11-30T12:00:30.000Z",
    });
  });

  test("from an agent that sends no usage, OS or maker is kept and served as it came", () => {
    const kv = memoryKv();
    joinedAs(kv, "edge-7");
    sends(kv, "edge-7", frameOf(SMALL));

    const host = machineOf(kv, [reported("edge-7")])?.host;
    expect(host).toEqual({ ...SMALL, receivedAt: "2026-11-30T12:00:30.000Z" });
    expect(host).not.toHaveProperty("os");
    expect(host?.services[0]).not.toHaveProperty("memory");
  });

  test("does not hold a disk at its last figure once it stops coming, while the vitals still do", () => {
    const kv = memoryKv();
    joinedAs(kv, "edge-7");

    const full = {
      ...SMALL,
      disks: rootUsed(96),
    } satisfies Inventory;

    sends(kv, "edge-7", frameOf(full));

    const notices = [96, 96, 20, 20].flatMap((used, minute) => {
      const at = NOW + minute * MINUTE;

      return tick(kv, [usedAt(used, at)], at);
    });

    expect(notices.map(sentence)).toEqual([
      "The disk at / on edge-7 is 96% full",
      "The disk at / on edge-7 is back to 20%",
    ]);

    expect(
      machineOf(kv, [usedAt(20, NOW + 3 * MINUTE)], NOW + 3 * MINUTE)?.host
        ?.disks
    ).toEqual(rootUsed(20));
  });

  test("is absent from a machine that has sent none", () => {
    const kv = memoryKv();
    joinedAs(kv, "edge-7");

    expect(machineOf(kv, [reported("edge-7")])).not.toHaveProperty("host");
  });

  test("over the most a host frame holds is passed over, keeps the socket open, and leaves the one kept before", () => {
    const kv = memoryKv();
    joinedAs(kv, "edge-7");
    sends(kv, "edge-7", frameOf(SMALL));
    const huge = frameOf(inventoryWith(4000));
    expect(new TextEncoder().encode(huge).length).toBeGreaterThan(
      MAX_HOST_FRAME_BYTES
    );

    expect(sends(kv, "edge-7", huge, NOW + MINUTE)).toEqual({
      kind: "host-passed-over",
      receivedAt: NOW + MINUTE,
    });
    expect(machineOf(kv, [reported("edge-7")], NOW + MINUTE)?.host).toEqual({
      ...SMALL,
      receivedAt: "2026-11-30T12:00:30.000Z",
    });
  });

  test("any other frame over the most a host frame holds still closes the socket", () => {
    const kv = memoryKv();
    joinedAs(kv, "edge-7");
    const long = "x".repeat(MAX_HOST_FRAME_BYTES);

    for (const frame of [
      long,
      JSON.stringify({ name: "edge-7", note: long }),
      JSON.stringify({ id: "1", body: long }),
    ]) {
      expect(sends(kv, "edge-7", frame)).toMatchObject({
        kind: "refused",
        code: 1009,
      });
    }
  });

  test("that this hub cannot read is passed over, keeps the socket open, and leaves the one kept before", () => {
    const kv = memoryKv();
    joinedAs(kv, "edge-7");
    sends(kv, "edge-7", frameOf(SMALL));

    for (const frame of [
      JSON.stringify({ kind: "host", host: { ...SMALL, root: "yes" } }),
      JSON.stringify({ kind: "host", host: { ...SMALL, disks: null } }),
      JSON.stringify({ kind: "host", host: "everything" }),
      JSON.stringify({ kind: "host" }),
    ]) {
      expect(sends(kv, "edge-7", frame, NOW + MINUTE)).toEqual({
        kind: "ignored",
      });
    }

    expect(machineOf(kv, [reported("edge-7")])?.host?.receivedAt).toBe(
      "2026-11-30T12:00:30.000Z"
    );
  });

  test("from a socket whose machine holds no join token is not kept", () => {
    const kv = memoryKv();
    sends(kv, "edge-7", frameOf(SMALL));

    expect(machineOf(kv, [reported("edge-7")])).not.toHaveProperty("host");
  });

  test("stays with a machine that stops reporting, with when the hub received it", () => {
    const kv = memoryKv();
    joinedAs(kv, "edge-7");
    tick(kv, [reported("edge-7")], NOW);
    sends(kv, "edge-7", frameOf(SMALL));
    const later = NOW + 10 * MINUTE;
    tick(kv, [], later);

    expect(machineOf(kv, [], later)).toMatchObject({
      state: "offline",
      host: { ...SMALL, receivedAt: "2026-11-30T12:00:30.000Z" },
    });
  });

  test("is gone once its machine is forgotten, whatever the case of its name, and a socket yet to close keeps none", () => {
    const kv = memoryKv();
    joinedAs(kv, "edge-7");
    sends(kv, "Edge-7", frameOf(SMALL));
    expect(machineOf(kv, [reported("edge-7")])?.host).toBeDefined();

    forget(kv, "EDGE-7");
    sends(kv, "edge-7", frameOf(SMALL), NOW + MINUTE);

    expect(
      machineOf(kv, [reported("edge-7")], NOW + MINUTE)
    ).not.toHaveProperty("host");
  });

  test("is served on its own machine alone", () => {
    const kv = memoryKv();
    joinedAs(kv, "edge-7");
    joinedAs(kv, "edge-8");
    sends(kv, "edge-7", frameOf(SMALL));

    const { machines } = served(
      kv,
      [reported("edge-7"), reported("edge-8")],
      NOW
    );

    expect(
      machines.map(({ name, host }) => [name, host === undefined])
    ).toEqual([
      ["edge-7", false],
      ["edge-8", true],
    ]);
  });
});

describe("an inventory longer than the hub reads", () => {
  test.each(["x", "é", "ห", "🚚"])(
    "is told by its bytes, of %s: one at the most is kept, and one a byte over is passed over",
    (letter) => {
      const kv = memoryKv();
      joinedAs(kv, "edge-7");
      const most = frameLong(MAX_HOST_FRAME_BYTES, letter);
      const over = frameLong(MAX_HOST_FRAME_BYTES + 1, letter);
      expect([bytesOf(most), bytesOf(over)]).toEqual([
        MAX_HOST_FRAME_BYTES,
        MAX_HOST_FRAME_BYTES + 1,
      ]);

      expect(sends(kv, "edge-7", most).kind).toBe("host");
      expect(machineOf(kv, [reported("edge-7")])).not.toHaveProperty(
        "hostPassedOver"
      );

      expect(sends(kv, "edge-7", over, NOW + MINUTE).kind).toBe(
        "host-passed-over"
      );
      expect(machineOf(kv, [reported("edge-7")], NOW + MINUTE)).toMatchObject({
        host: { receivedAt: "2026-11-30T12:00:30.000Z" },
        hostPassedOver: "2026-11-30T12:01:30.000Z",
      });
    }
  );

  test("is told since the first of them, until one that is not comes", () => {
    const kv = memoryKv();
    joinedAs(kv, "edge-7");
    const over = frameLong(MAX_HOST_FRAME_BYTES + 1);

    const since = (minute: number) =>
      machineOf(
        kv,
        [reported("edge-7", NOW + minute * MINUTE)],
        NOW + minute * MINUTE
      )?.hostPassedOver;

    for (const minute of [1, 2, 3]) {
      sends(kv, "EDGE-7", over, NOW + minute * MINUTE);
      expect(since(minute)).toBe("2026-11-30T12:01:30.000Z");
    }

    sends(kv, "edge-7", frameOf(SMALL), NOW + 4 * MINUTE);
    expect(since(4)).toBeUndefined();

    sends(kv, "edge-7", over, NOW + 5 * MINUTE);
    expect(since(5)).toBe("2026-11-30T12:05:30.000Z");
  });

  test("is told of a machine whose inventory the hub never read", () => {
    const kv = memoryKv();
    joinedAs(kv, "edge-7");
    sends(kv, "edge-7", frameLong(MAX_HOST_FRAME_BYTES + 1));

    const machine = machineOf(kv, [reported("edge-7")]);
    expect(machine).not.toHaveProperty("host");
    expect(machine?.hostPassedOver).toBe("2026-11-30T12:00:30.000Z");
  });

  test("is told of its own machine alone, and of none that holds no join token", () => {
    const kv = memoryKv();
    joinedAs(kv, "edge-8");
    const over = frameLong(MAX_HOST_FRAME_BYTES + 1);
    sends(kv, "edge-7", over);
    sends(kv, "edge-8", over);

    expect(
      served(kv, [reported("edge-7"), reported("edge-8")], NOW).machines.map(
        ({ name, hostPassedOver }) => [name, hostPassedOver !== undefined]
      )
    ).toEqual([
      ["edge-7", false],
      ["edge-8", true],
    ]);
  });

  test.each([
    ["is forgotten", forget],
    ["joins again under its name", dropSent],
  ])("is told no more once its machine %s", (_, drops) => {
    const kv = memoryKv();
    joinedAs(kv, "edge-7");
    sends(kv, "edge-7", frameLong(MAX_HOST_FRAME_BYTES + 1));
    drops(kv, "EDGE-7");

    expect(machineOf(kv, [reported("edge-7")])).not.toHaveProperty(
      "hostPassedOver"
    );
  });
});
