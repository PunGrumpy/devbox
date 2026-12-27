import { describe, expect, test } from "bun:test";

import { processesReader, TOP } from "@devbox/daemon/host/processes.ts";
import type { Process } from "@devbox/machine/inventory.ts";
import { HostFrame, MAX_HOST_FRAME_BYTES } from "@devbox/machine/wire.ts";
import { Effect, Schema } from "effect";

import { makeMachine } from "./support/host.ts";
import type { FakeMachine } from "./support/host.ts";
import { PASSWD, writeProcesses, writeRoot } from "./support/proc.ts";
import type { FakeProcess } from "./support/proc.ts";
import { runWith } from "./support/run.ts";

const SYSTEMD = {
  pid: 1,
  name: "systemd",
  uid: 0,
  utime: 812,
  stime: 455,
  start: 12,
  rssKib: 15_724,
} satisfies FakeProcess;

const KTHREAD = {
  pid: 2,
  name: "kthreadd",
  uid: 0,
  utime: 0,
  stime: 3,
  start: 12,
  rssKib: null,
} satisfies FakeProcess;

const NGINX = {
  pid: 812,
  name: "nginx: worker",
  uid: 33,
  utime: 100,
  stime: 20,
  start: 4100,
  rssKib: 12_345,
} satisfies FakeProcess;

const BUILD = {
  pid: 4242,
  name: "cargo",
  uid: 1000,
  utime: 5000,
  stime: 600,
  start: 90_000,
  rssKib: 812_000,
} satisfies FakeProcess;

const machineWith = (uptime: number, processes: readonly FakeProcess[]) => {
  const m = makeMachine();
  writeRoot(m, "etc/passwd", PASSWD);
  writeProcesses(m, uptime, processes);

  return m;
};

const rounds = async (m: FakeMachine, between: () => void) => {
  const read = processesReader();

  const { value } = await runWith(
    m,
    Effect.gen(function* () {
      const first = yield* read;
      yield* Effect.sync(between);
      const second = yield* read;

      return [first, second] as const;
    })
  );

  return value;
};

const MANY = TOP * 4;

const byPid = (processes: readonly Process[]) =>
  Object.fromEntries(processes.map((p) => [p.pid, p]));

describe("devboxd's processes", () => {
  test("in the first round are each at 0% CPU, with the owner's name and resident bytes", async () => {
    const m = machineWith(1000, [SYSTEMD, KTHREAD, NGINX]);
    writeRoot(m, "proc/9999/cmdline", "");
    writeRoot(m, "proc/self", "");

    const [first] = await rounds(m, () => {});

    expect(byPid(first ?? [])).toEqual({
      1: {
        pid: 1,
        user: "root",
        name: "systemd",
        cpu: 0,
        memory: 15_724 * 1024,
      },
      2: { pid: 2, user: "root", name: "kthreadd", cpu: 0, memory: 0 },
      812: {
        pid: 812,
        user: "www-data",
        name: "nginx: worker",
        cpu: 0,
        memory: 12_345 * 1024,
      },
    });
  });

  test("use the percent of one core each used between two rounds, and a pid reused since counts from 0", async () => {
    const m = machineWith(1000, [SYSTEMD, NGINX, BUILD]);

    const [, second] = await rounds(m, () => {
      writeProcesses(m, 1060, [
        { ...SYSTEMD, utime: SYSTEMD.utime + 6 },
        { ...NGINX, start: 104_000, utime: 1, stime: 0 },
        { ...BUILD, utime: BUILD.utime + 4800, stime: BUILD.stime + 600 },
      ]);
    });

    const cpu = Object.fromEntries(
      (second ?? []).map(({ pid, cpu: used }) => [pid, used])
    );

    expect(cpu[1]).toBeCloseTo(0.1, 6);
    expect(cpu[812]).toBe(0);
    expect(cpu[4242]).toBeCloseTo(90, 6);
  });

  test("of a user who is not in /etc/passwd are owned by the uid", async () => {
    const m = machineWith(1000, [{ ...NGINX, uid: 1234 }]);

    const [first] = await rounds(m, () => {});

    expect(first?.[0]?.user).toBe("1234");
  });

  test("are the busiest and the largest of many more, each once, in a frame the hub reads", async () => {
    const many = Array.from(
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

    const m = machineWith(1000, many);

    const [, second] = await rounds(m, () => {
      writeProcesses(
        m,
        1060,
        many.map((p, i) => ({ ...p, utime: i }))
      );
    });

    const sent = second ?? [];
    const pids = sent.map(({ pid }) => pid);
    const busiest = many.slice(-TOP).map(({ pid }) => pid);
    const largest = many.slice(0, TOP).map(({ pid }) => pid);

    expect(pids.toSorted((a, b) => a - b)).toEqual(
      [...largest, ...busiest].toSorted((a, b) => a - b)
    );
    expect(new Set(pids).size).toBe(pids.length);

    const frame = Schema.encodeSync(HostFrame)({
      kind: "host",
      host: {
        root: true,
        disks: [],
        swap: null,
        processes: sent,
        services: [],
        ports: [],
        updates: null,
      },
    });

    expect(Buffer.byteLength(frame)).toBeLessThan(MAX_HOST_FRAME_BYTES / 10);
  });

  test("busiest and largest at once is sent once", async () => {
    const m = machineWith(1000, [SYSTEMD, BUILD]);

    const [, second] = await rounds(m, () => {
      writeProcesses(m, 1060, [
        SYSTEMD,
        { ...BUILD, utime: BUILD.utime + 3000 },
      ]);
    });

    expect(second?.map(({ pid }) => pid)).toEqual([4242, 1]);
  });

  test("are not told on a machine with no /proc", async () => {
    const m = makeMachine({ platform: "darwin" });

    const [first, second] = await rounds(m, () => {});

    expect([first, second]).toEqual([null, null]);
  });
});
