import { describe, expect, test } from "bun:test";

import {
  bootedAtOfStat,
  bootedAtOfSysctl,
  cpuOfStat,
  measure,
  MIN_WINDOW_MS,
  networkOfDev,
  SpokeAnswer,
  vitalsOf,
} from "@devbox/machine/vitals.ts";
import type { Counters, Readings, Vitals } from "@devbox/machine/vitals.ts";
import { Schema } from "effect";

const STAT = `cpu  389452 5 184043 59513261 75932 0 92404 1200 300 0
cpu0 17356 0 17908 2963731 3257 0 65252 0 0 0
cpu1 16333 0 5375 2981571 4652 0 11244 0 0 0
intr 81962946 0 9 0 0 0 0 0 0 0 0 0 0 0 0 0 0
ctxt 160483375
btime 1764990000
processes 104210
procs_running 2
procs_blocked 0
`;

const DEV = `Inter-|   Receive                                                |  Transmit
 face |bytes    packets errs drop fifo frame compressed multicast|bytes    packets errs drop fifo colls carrier compressed
    lo: 108680047   43602    0    0    0     0          0         0 108680047   43602    0    0    0     0       0          0
  eth0: 1240634   14778    0    0    0     0          0         8  7380826   10872    0    0    0     0       0          0
 wlan0: 621715984  563153    0    0    0     0          0      1767 126817954  346639    0    0    0     0       0          0
docker0: 5000 40    0    0    0     0          0         0 9000   50    0    0    0     0       0          0
veth1a2b3c: 7000 60    0    0    0     0          0         0 3000   20    0    0    0     0       0          0
tailscale0: 88000 700    0    0    0     0          0         0 99000   800    0    0    0     0       0          0
loopback0: 239823036  204658    0    0    0     0          0         8 272255554  147750    0    0    0     0       0          0
`;

const readings = (counters: Counters) =>
  ({
    load1: 3,
    cores: 8,
    memory: { total: 16_000, available: 4000 },
    disk: { blocks: 1000, free: 250, blockSize: 4096 },
    counters,
  }) satisfies Readings;

const at = (ms: number, cpu: Counters["cpu"], network: Counters["network"]) =>
  ({ at: ms, cpu, network }) satisfies Counters;

const eth = (received: number, sent: number) => ({
  eth0: { received, sent },
});

describe("vitals", () => {
  test("load is per core, memory in use is what is not available, disk counts its blocks", () => {
    expect(vitalsOf(readings(at(0, null, null)))).toEqual({
      load: 0.375,
      cores: 8,
      cpu: null,
      memory: { used: 12_000, total: 16_000 },
      disk: { used: 750 * 4096, total: 1000 * 4096 },
      network: null,
    });
  });

  test("a machine that reports no cores has no load rather than infinite load", () => {
    const v = vitalsOf({
      ...readings(at(0, null, null)),
      cores: 0,
      memory: { total: 1, available: 2 },
    });

    expect(v.load).toBe(0);
    expect(v.cores).toBeUndefined();
    expect(v.memory.used).toBe(0);
  });

  test("a first reading has no CPU or network, since there is nothing to measure from", () => {
    const v = vitalsOf(
      readings(at(1000, { busy: 500, total: 1000 }, eth(10_000, 2000)))
    );

    expect([v.cpu, v.network]).toEqual([null, null]);
  });

  test("CPU is the share of ticks since the reading before that were not idle", () => {
    const before = at(0, { busy: 1000, total: 4000 }, eth(0, 0));

    const now = at(
      2000,
      { busy: 1000 + 300, total: 4000 + 800 },
      eth(3_000_000, 50_000)
    );

    const v = vitalsOf(readings(now), before);

    expect(v.cpu).toBe(37.5);
    expect(v.network).toEqual({ received: 1_500_000, sent: 25_000 });
  });

  test("a machine with every core busy reads 100%, and an idle one 0%", () => {
    const before = at(0, { busy: 0, total: 0 }, null);

    expect(
      vitalsOf(readings(at(1000, { busy: 400, total: 400 }, null)), before).cpu
    ).toBe(100);
    expect(
      vitalsOf(readings(at(1000, { busy: 0, total: 400 }, null)), before).cpu
    ).toBe(0);
  });

  test("no time between two readings gives no CPU or network rather than a division by nothing", () => {
    const before = at(5000, { busy: 100, total: 200 }, eth(1000, 1000));
    const now = at(5000, { busy: 150, total: 300 }, eth(2000, 2000));

    const v = vitalsOf(readings(now), before);

    expect([v.cpu, v.network]).toEqual([null, null]);
  });

  test("a counter that went back, as after a reboot or a reset interface, gives none, not a negative or huge rate", () => {
    const before = at(0, { busy: 9000, total: 20_000 }, eth(8_000_000, 900));
    const now = at(1000, { busy: 10, total: 50 }, eth(4000, 1000));

    const v = vitalsOf(readings(now), before);

    expect([v.cpu, v.network]).toEqual([null, null]);
  });

  test("an interface that appears or goes adds nothing, so a new one's whole count is not a burst", () => {
    const before = at(0, null, {
      eth0: { received: 1000, sent: 1000 },
      usb0: { received: 50, sent: 50 },
    });

    const now = at(1000, null, {
      eth0: { received: 3000, sent: 1500 },
      wlan0: { received: 900_000_000, sent: 900_000_000 },
    });

    expect(vitalsOf(readings(now), before).network).toEqual({
      received: 2000,
      sent: 500,
    });
  });
});

describe("Linux's /proc", () => {
  test("/proc/stat gives CPU time, counting iowait as idle and steal as busy", () => {
    const user = 389_452;
    const nice = 5;
    const system = 184_043;
    const idle = 59_513_261;
    const iowait = 75_932;
    const softirq = 92_404;
    const steal = 1200;

    expect(cpuOfStat(STAT)).toEqual({
      busy: user + nice + system + softirq + steal,
      total: user + nice + system + idle + iowait + softirq + steal,
    });
  });

  test("/proc/stat without its cpu line gives no CPU time", () => {
    expect(cpuOfStat("intr 1 2 3\nctxt 4\n")).toBeNull();
    expect(cpuOfStat("cpu  12 x 3 4\n")).toBeNull();
  });

  test("/proc/net/dev gives the bytes of each real interface, leaving out loopback, containers and tunnels", () => {
    expect(networkOfDev(DEV)).toEqual({
      eth0: { received: 1_240_634, sent: 7_380_826 },
      wlan0: { received: 621_715_984, sent: 126_817_954 },
    });
  });

  test("two readings of /proc a second apart give the rate over the real interfaces", () => {
    const later = DEV.replace("  eth0: 1240634 ", "  eth0: 1740634 ").replace(
      " wlan0: 621715984 ",
      " wlan0: 621716984 "
    );

    const v = vitalsOf(
      readings(at(2000, cpuOfStat(STAT), networkOfDev(later))),
      at(1000, cpuOfStat(STAT), networkOfDev(DEV))
    );

    expect(v.network).toEqual({ received: 501_000, sent: 0 });
  });
});

const busy = (ms: number, ticks: number) =>
  readings(at(ms, { busy: ticks, total: ms }, eth(ticks, 0)));

describe("a spoke read by more than one reader", () => {
  test("a reading a moment after another gets the same CPU and network, and the next window is not cut short", () => {
    const first = measure(busy(0, 0), null);
    const second = measure(busy(MIN_WINDOW_MS, 1000), first.last);
    const soon = measure(busy(MIN_WINDOW_MS + 3, 1003), second.last);
    const third = measure(busy(MIN_WINDOW_MS * 2, 3000), soon.last);

    expect(first.vitals.cpu).toBeNull();
    expect(second.vitals.cpu).toBe(20);
    expect([soon.vitals.cpu, soon.vitals.network]).toEqual([
      second.vitals.cpu,
      second.vitals.network,
    ]);
    expect(third.vitals.cpu).toBe(40);
    expect(third.vitals.network).toEqual({ received: 400, sent: 0 });
  });

  test("bonds, bridges and VLANs are left out, so their traffic is counted once", () => {
    const rows = ["bond0", "team0", "vmbr0", "eth0.100", "enp3s0"]
      .map((face) => `${face}: 100 1 0 0 0 0 0 0 200 1 0 0 0 0 0 0`)
      .join("\n");

    expect(networkOfDev(rows)).toEqual({
      enp3s0: { received: 100, sent: 200 },
    });
  });
});

const BASE = {
  load: 0.2,
  memory: { used: 1, total: 2 },
  disk: { used: 1, total: 2 },
};

const answer = (
  vitals: typeof BASE & Partial<Pick<Vitals, "cpu" | "network" | "bootedAt">>
) => JSON.stringify({ kind: "computer", trusts: [], vitals });

const BOOTED = "2025-12-06T03:00:00.000Z";

describe("when a machine booted", () => {
  test("is the btime of Linux's /proc/stat", () => {
    expect(bootedAtOfStat(STAT)).toBe(BOOTED);
  });

  test("is none when /proc/stat has no btime, or one that is not a time", () => {
    expect(bootedAtOfStat("cpu  1 2 3 4\n")).toBeNull();
    expect(bootedAtOfStat("btime 0\n")).toBeNull();
    expect(bootedAtOfStat("btime soon\n")).toBeNull();
  });

  test("is the seconds of what sysctl -n kern.boottime prints on macOS", () => {
    expect(
      bootedAtOfSysctl(
        "{ sec = 1764990000, usec = 482113 } Sat Dec  6 03:00:00 2025\n"
      )
    ).toBe(BOOTED);
  });

  test("is none when sysctl prints something else", () => {
    expect(bootedAtOfSysctl("")).toBeNull();
    expect(bootedAtOfSysctl("kern.boottime: unknown oid")).toBeNull();
    expect(bootedAtOfSysctl("1764990000")).toBeNull();
  });
});

describe("vitals on the wire", () => {
  test("a spoke too old to send CPU or network reads as one that has none to report", () => {
    expect(Schema.decodeUnknownSync(SpokeAnswer)(answer(BASE)).vitals).toEqual({
      ...BASE,
      cpu: null,
      network: null,
    });
  });

  test("CPU and network come through as the spoke sent them", () => {
    const vitals = {
      ...BASE,
      cpu: 42.5,
      network: { received: 1_200_000, sent: 3400 },
    };

    expect(
      Schema.decodeUnknownSync(SpokeAnswer)(answer(vitals)).vitals
    ).toEqual(vitals);
  });

  test("when the machine booted comes through as the spoke sent it, and is absent from a spoke too old to send it", () => {
    expect(
      Schema.decodeUnknownSync(SpokeAnswer)(
        answer({ ...BASE, bootedAt: BOOTED })
      ).vitals.bootedAt
    ).toBe(BOOTED);
    expect(
      Schema.decodeUnknownSync(SpokeAnswer)(answer({ ...BASE, bootedAt: null }))
        .vitals.bootedAt
    ).toBeNull();
    expect(
      Schema.decodeUnknownSync(SpokeAnswer)(answer(BASE)).vitals
    ).not.toHaveProperty("bootedAt");
  });

  test("a hub from before CPU and network still takes a newer spoke's answer, and reads what it knew", () => {
    const Older = Schema.fromJsonString(
      Schema.Struct({
        kind: Schema.String,
        vitals: Schema.Struct({
          load: Schema.Number,
          memory: Schema.Struct({ used: Schema.Number, total: Schema.Number }),
          disk: Schema.Struct({ used: Schema.Number, total: Schema.Number }),
        }),
        trusts: Schema.Array(Schema.String),
      })
    );

    const newer = Schema.encodeSync(SpokeAnswer)({
      kind: "computer",
      vitals: {
        ...BASE,
        cpu: 42.5,
        network: { received: 10, sent: 20 },
        bootedAt: BOOTED,
      },
      trusts: [],
    });

    expect(Schema.decodeUnknownSync(Older)(newer).vitals).toEqual(BASE);
  });
});
