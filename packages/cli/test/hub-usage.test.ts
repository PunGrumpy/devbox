import { describe, expect, test } from "bun:test";

import { Option } from "effect";

import { measuredAgain } from "../src/hub/disks.ts";
import type { DiskedSnapshot } from "../src/hub/disks.ts";
import { restore, serialize } from "../src/hub/saved.ts";
import { nextUsage } from "../src/hub/usage.ts";
import type { Usage } from "../src/hub/usage.ts";
import { sentence } from "../src/hub/watch.ts";

interface Mounted {
  readonly mount: string;
  readonly percent: number;
  readonly fs?: string;
  readonly size?: number;
}

type Percents = {
  disk?: number;
  memory?: number;
  load?: number;
  disks?: readonly Mounted[];
} | null;

type Poll = Record<string, Percents>;

const TOTAL = 100;

const vitalsOf = (percents: Percents) =>
  percents === null
    ? null
    : {
        load: (percents.load ?? 0) / TOTAL,
        memory: { used: percents.memory ?? 0, total: TOTAL },
        disk: { used: percents.disk ?? 0, total: TOTAL },
        cpu: null,
        network: null,
      };

const hostOf = (percents: Percents) =>
  percents?.disks === undefined
    ? {}
    : {
        host: {
          disks: percents.disks.map(({ fs, mount, percent, size = TOTAL }) => ({
            mount,
            device: `/dev/${mount}`,
            fs: fs ?? "ext4",
            total: size,
            used: (percent / TOTAL) * size,
          })),
        },
      };

const snapshotOf = (minute: number, poll: Poll) =>
  ({
    generatedAt: new Date(Date.UTC(2026, 10, 27, 0, minute)).toISOString(),
    tailscale: true,
    machines: Object.entries(poll).map(([name, percents]) => ({
      name,
      state: "online",
      here: false,
      kind: "computer",
      tailscale: null,
      latencyMs: null,
      t3: null,
      vitals: vitalsOf(percents),
      spoke: null,
      rex: null,
      apps: [],
      chosen: null,
      installed: null,
      settingUp: false,
      backup: null,
      units: null,
      devbox: null,
      runs: null,
      lastHeard: null,
      ...hostOf(percents),
    })),
  }) satisfies DiskedSnapshot;

const said = (polls: readonly Poll[], from?: Usage) => {
  let usage = from;
  const out: (readonly [number, string])[] = [];

  for (const [minute, poll] of polls.entries()) {
    const next = nextUsage(usage, snapshotOf(minute, poll));
    ({ usage } = next);
    out.push(...next.notices.map((n) => [minute, sentence(n)] as const));
  }

  return { out, usage };
};

const startedAgain = (usage: Usage | undefined) => {
  const at = "2026-11-27T00:02:00.000Z";

  const kept = serialize(
    {
      usage,
      history: {
        sampleSeconds: 60,
        startedAt: at,
        states: { "edge-7": "11" },
        latency: {},
        vitals: {},
      },
      watch: { announced: {}, pending: {}, down: {} },
    },
    at
  );

  return Option.getOrUndefined(restore(kept, Date.parse(at), 1440))?.usage;
};

const on7 = (percents: Percents) => ({ "edge-7": percents }) satisfies Poll;

const times = (count: number, percents: Percents) =>
  Array.from({ length: count }, () => on7(percents));

const CASES: [string, Poll[], (readonly [number, string])[]][] = [
  [
    "a disk that passes 80% is said once it has held for two samples",
    [on7({ disk: 70 }), ...times(4, { disk: 81 })],
    [[2, "The disk on edge-7 is 81% full"]],
  ],
  [
    "one sample over the line is not news",
    [on7({ disk: 81 }), on7({ disk: 70 }), on7({ disk: 81 })],
    [],
  ],
  [
    "a disk that goes on to 95% is said again",
    [...times(2, { disk: 85 }), ...times(2, { disk: 96 })],
    [
      [1, "The disk on edge-7 is 85% full"],
      [3, "The disk on edge-7 is 96% full"],
    ],
  ],
  [
    "a disk that goes back and forth over 95% is said once it has held over 80% for two samples",
    [
      on7({ disk: 95 }),
      on7({ disk: 94 }),
      on7({ disk: 95 }),
      on7({ disk: 94 }),
    ],
    [[1, "The disk on edge-7 is 94% full"]],
  ],
  [
    "a disk that sits on the line is said once",
    [
      ...times(2, { disk: 80 }),
      ...times(2, { disk: 79 }),
      ...times(2, { disk: 80 }),
    ],
    [[1, "The disk on edge-7 is 80% full"]],
  ],
  [
    "a disk that falls well under the line is said to be back",
    [...times(2, { disk: 82 }), ...times(2, { disk: 60 })],
    [
      [1, "The disk on edge-7 is 82% full"],
      [3, "The disk on edge-7 is back to 60%"],
    ],
  ],
  [
    "a disk that eases from high to a warning says nothing more",
    [...times(2, { disk: 96 }), ...times(3, { disk: 85 })],
    [[1, "The disk on edge-7 is 96% full"]],
  ],
  [
    "memory is said only when it has been high for ten minutes",
    [
      ...times(9, { memory: 97 }),
      on7({ memory: 50 }),
      ...times(10, { memory: 97 }),
    ],
    [[19, "Memory on edge-7 has been 95% full or more for 10 minutes"]],
  ],
  ["memory at 90% is never said", times(30, { memory: 90 }), []],
  [
    "load past the cores for fifteen minutes is said, and so is its end",
    [...times(15, { load: 140 }), ...times(15, { load: 30 })],
    [
      [14, "edge-7 has had more work than cores for 15 minutes"],
      [29, "Load on edge-7 is back to 30%"],
    ],
  ],
  [
    "a machine that stops reporting keeps what was said, so it is not said twice",
    [...times(2, { disk: 90 }), on7(null), {}, ...times(3, { disk: 90 })],
    [[1, "The disk on edge-7 is 90% full"]],
  ],
  [
    "a machine first seen with a full disk is said",
    times(2, { disk: 99 }),
    [[1, "The disk on edge-7 is 99% full"]],
  ],
];

describe("what the hub says about disk, memory and load", () => {
  test.each(CASES)("%s", (_name, polls, expected) => {
    expect(said(polls).out).toEqual(expected);
  });

  test("a disk that reports no size for a sample is not said twice", () => {
    const first = said(times(2, { disk: 90 }));
    const sizeless = snapshotOf(2, on7({ disk: 0 }));

    const blank = nextUsage(first.usage, {
      ...sizeless,
      machines: sizeless.machines.map((machine) => ({
        ...machine,
        vitals: {
          load: 0,
          memory: { used: 0, total: TOTAL },
          disk: { used: 0, total: 0 },
          cpu: null,
          network: null,
        },
      })),
    });

    expect(blank.notices).toEqual([]);
    expect(said(times(3, { disk: 90 }), blank.usage).out).toEqual([]);
  });

  test("a hub that starts again carries on from what it said", () => {
    const first = said(times(2, { disk: 90 }));

    expect(said(times(3, { disk: 90 }), startedAgain(first.usage)).out).toEqual(
      []
    );
  });
});

const disksOn7 = (disks: readonly Mounted[]) =>
  on7({ disk: 18, disks }) satisfies Poll;

const everyMinute = (count: number, disks: readonly Mounted[]) =>
  Array.from({ length: count }, () => disksOn7(disks));

const ROOT = { mount: "/", percent: 18 } satisfies Mounted;

describe("what the hub says about a machine with more than one disk", () => {
  test("warns about the disk that is nearly full, and names it", () => {
    expect(
      said(everyMinute(2, [ROOT, { mount: "/home/example", percent: 95 }])).out
    ).toEqual([[1, "The disk at /home/example on edge-7 is 95% full"]]);
  });

  test("tells about a second disk that fills after the first already was", () => {
    const first = everyMinute(2, [
      { mount: "/", percent: 82 },
      { mount: "/data", percent: 40 },
    ]);

    const second = everyMinute(2, [
      { mount: "/", percent: 82 },
      { mount: "/data", percent: 88 },
    ]);

    expect(said([...first, ...second]).out).toEqual([
      [1, "The disk at / on edge-7 is 82% full"],
      [3, "The disk at /data on edge-7 is 88% full"],
    ]);
  });

  test("says nothing of a read only filesystem, which is full from the moment it is mounted", () => {
    expect(
      said(
        everyMinute(3, [
          ROOT,
          { mount: "/media/image", percent: 100, fs: "iso9660" },
          { mount: "/snap/core/1", percent: 100, fs: "squashfs" },
        ])
      ).out
    ).toEqual([]);
  });

  test("a disk that comes and goes is said once, and forgotten when it has been away an hour", () => {
    const both = [ROOT, { mount: "/data", percent: 90 }];

    const told = said([
      ...everyMinute(2, both),
      ...everyMinute(59, [ROOT]),
      ...everyMinute(3, both),
    ]);

    const away = said(everyMinute(61, [ROOT]), told.usage);

    expect(told.out).toEqual([[1, "The disk at /data on edge-7 is 90% full"]]);
    expect(Object.keys(away.usage?.["edge-7"] ?? {}).toSorted()).toEqual([
      "disk",
      "load",
      "memory",
    ]);
  });

  test("a share that is larger each time it comes back is said once", () => {
    const polls = [100, 110, 121, 133].flatMap((size) => [
      ...everyMinute(3, [ROOT, { size, mount: "/data", percent: 90 }]),
      ...everyMinute(3, [ROOT]),
    ]);

    expect(said(polls).out).toEqual([
      [1, "The disk at /data on edge-7 is 90% full"],
    ]);
  });

  test("a disk that comes back with room is said to be back", () => {
    const { usage } = said([
      ...everyMinute(2, [ROOT, { mount: "/data", percent: 90 }]),
      ...everyMinute(3, [ROOT]),
    ]);

    expect(
      said(
        everyMinute(2, [ROOT, { mount: "/data", percent: 45, size: 200 }]),
        usage
      ).out
    ).toEqual([[1, "The disk at /data on edge-7 is back to 45%"]]);
  });

  test("a disk that is made larger is said to be back", () => {
    const { usage } = said(
      everyMinute(2, [ROOT, { mount: "/data", percent: 90 }])
    );

    expect(
      said(
        everyMinute(2, [ROOT, { mount: "/data", percent: 45, size: 200 }]),
        usage
      ).out
    ).toEqual([[1, "The disk at /data on edge-7 is back to 45%"]]);
  });

  test("the last of two devices mounted at one place is the one that counts", () => {
    expect(
      said(
        everyMinute(2, [
          { mount: "/", percent: 99 },
          { mount: "/", percent: 85 },
        ])
      ).out
    ).toEqual([[1, "The disk on edge-7 is 85% full"]]);
  });

  test("the vitals measure both of two devices at one place", () => {
    const under = {
      device: "/dev/a",
      fs: "ext4",
      mount: "/",
      total: TOTAL,
      used: 96,
    };

    const over = { ...under, device: "/dev/b" };

    expect(measuredAgain([under, over], vitalsOf({ disk: 40 }))).toEqual([
      { ...under, used: 40 },
      { ...over, used: 40 },
    ]);
  });

  test("says nothing of a disk that may be any of several of its size", () => {
    const both = [
      { mount: "/", percent: 97 },
      { mount: "/home", percent: 40 },
    ];

    const { out } = said([
      ...everyMinute(2, both),
      ...times(30, { disk: 40 }),
      ...everyMinute(3, both),
    ]);

    expect(out).toEqual([[1, "The disk at / on edge-7 is 97% full"]]);
  });

  test("knows the one disk a machine still measures by its size", () => {
    const polls = [
      ...everyMinute(2, [ROOT, { mount: "/data", percent: 90, size: 200 }]),
      ...everyMinute(1, [ROOT]),
      ...times(2, { disk: 97 }),
    ];

    expect(said(polls).out).toEqual([
      [1, "The disk at /data on edge-7 is 90% full"],
      [4, "The disk at / on edge-7 is 97% full"],
    ]);
  });

  test("a disk of the home's own keeps what was said of it once the first inventory names it", () => {
    const vitals = { "edge-7": { disk: 96 } };

    const named = {
      "edge-7": {
        disk: 96,
        disks: [
          { mount: "/", percent: 40, size: 50 },
          { mount: "/home", percent: 96 },
        ],
      },
    };

    expect(said([vitals, vitals, named, named, named]).out).toEqual([
      [1, "The disk on edge-7 is 96% full"],
    ]);
  });

  test("warns again of the one disk a machine names no more for an hour", () => {
    const { usage } = said(
      everyMinute(2, [ROOT, { mount: "/data", percent: 40 }])
    );

    expect(said(times(63, { disk: 90 }), usage).out).toEqual([
      [62, "The disk on edge-7 is 90% full"],
    ]);
  });

  test("a hub that starts again still knows a disk by its size", () => {
    const { usage } = said([
      ...everyMinute(2, [ROOT, { mount: "/data", percent: 90 }]),
      ...everyMinute(1, [ROOT]),
    ]);

    expect(usage?.["edge-7"]?.["disk:/data"]).toEqual({
      missed: 1,
      said: "warning",
      size: TOTAL,
    });
    expect(startedAgain(usage)).toEqual(usage);
  });

  test("reads word for word as today where devboxd reports one disk", () => {
    expect(said(everyMinute(2, [{ mount: "/", percent: 90 }])).out).toEqual([
      [1, "The disk on edge-7 is 90% full"],
    ]);
  });

  test("does not say again about the root what a hub before its disks already said", () => {
    const before = said(times(2, { disk: 90 }));

    expect(
      said(everyMinute(3, [{ mount: "/", percent: 90 }]), before.usage).out
    ).toEqual([]);
  });
});
