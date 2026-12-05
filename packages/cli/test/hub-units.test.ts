import { describe, expect, test } from "bun:test";

import { Option } from "effect";

import type { Report } from "../src/hub/fleet.ts";
import { HISTORY_LIMIT } from "../src/hub/history.ts";
import { forget, served, tick } from "../src/hub/sample.ts";
import type { Attachment } from "../src/hub/sample.ts";
import { restore, serialize } from "../src/hub/saved.ts";
import type { Snapshot } from "../src/hub/snapshot.ts";
import { nextUnits } from "../src/hub/units.ts";
import type { Units } from "../src/hub/units.ts";
import { sentence } from "../src/hub/watch.ts";
import { memoryKv } from "./support/kv.ts";

type Counters = Record<string, number> | null;

type Poll = Record<string, Counters>;

const T0 = Date.parse("2026-11-27T00:00:00.000Z");
const MINUTE = 60_000;

const snapshotOf = (minute: number, poll: Poll) =>
  ({
    generatedAt: new Date(T0 + minute * MINUTE).toISOString(),
    tailscale: true,
    machines: Object.entries(poll).map(([name, counters]) => ({
      name,
      state: "online",
      here: false,
      kind: "computer",
      tailscale: null,
      t3: null,
      vitals: null,
      spoke: null,
      rex: null,
      apps: [],
      chosen: null,
      installed: null,
      settingUp: false,
      runs: null,
      units:
        counters === null
          ? null
          : Object.entries(counters).map(([unit, restarts]) => ({
              unit,
              restarts,
              active: "active",
            })),
    })),
  }) satisfies Snapshot;

const said = (polls: readonly Poll[], from?: Units) => {
  let units = from;
  const out: (readonly [number, string])[] = [];

  for (const [minute, poll] of polls.entries()) {
    const next = nextUnits(units, snapshotOf(minute, poll));
    ({ units } = next);
    out.push(...next.notices.map((n) => [minute, sentence(n)] as const));
  }

  return { out, units };
};

const t3 = (restarts: number) =>
  ({ "edge-7": { "t3code.service": restarts } }) satisfies Poll;

const counting = (...restarts: number[]) => restarts.map(t3);

const times = (count: number, poll: Poll) =>
  Array.from({ length: count }, () => poll);

const LOOPING = "t3code.service on edge-7 has restarted 3 times in 15 minutes";
const STOPPED = "t3code.service on edge-7 has stopped restarting";

const CASES: [string, Poll[], (readonly [number, string])[]][] = [
  [
    "a unit that restarts 3 times within 15 samples is said once",
    counting(0, 1, 2, 3, 4, 5, 6),
    [[3, LOOPING]],
  ],
  [
    "3 restarts spread over more than 15 samples are not news",
    counting(
      ...Array.from({ length: 40 }, (_, minute) => Math.floor((minute + 7) / 8))
    ),
    [],
  ],
  [
    "a unit that then goes 15 samples without a restart is said to have stopped",
    [...counting(0, 1, 2, 3), ...times(15, t3(3))],
    [
      [3, LOOPING],
      [18, STOPPED],
    ],
  ],
  [
    "a unit that loops again after it stopped is said again",
    [...counting(0, 1, 2, 3), ...times(15, t3(3)), ...counting(4, 5, 6)],
    [
      [3, LOOPING],
      [18, STOPPED],
      [21, LOOPING],
    ],
  ],
  [
    "the first sample of a unit only notes its counter",
    [...counting(40, 41, 42), ...times(3, t3(42))],
    [],
  ],
  [
    "several restarts in one sample count as several",
    counting(0, 0, 5),
    [[2, "t3code.service on edge-7 has restarted 5 times in 15 minutes"]],
  ],
  [
    "a counter that goes down is a new count to go from, and no restart",
    counting(5, 6, 2, 3),
    [],
  ],
  [
    "a machine that stops reporting keeps what was said, so it is neither said twice nor lost",
    [...counting(0, 1, 2, 3), { "edge-7": null }, {}, ...times(15, t3(3))],
    [
      [3, LOOPING],
      [20, STOPPED],
    ],
  ],
  [
    "a unit missing from one report keeps the restarts counted before it",
    [...counting(0, 1, 2), { "edge-7": {} }, t3(3)],
    [[4, LOOPING]],
  ],
  [
    "a unit its machine no longer reports is said to have stopped once 15 samples pass",
    [...counting(0, 1, 2, 3), ...times(15, { "edge-7": {} })],
    [
      [3, LOOPING],
      [18, STOPPED],
    ],
  ],
  [
    "each unit and each machine is counted on its own",
    [
      { "edge-7": { "t3code.service": 0, "devbox-spoke.service": 0 } },
      { "edge-7": { "t3code.service": 1, "devbox-spoke.service": 1 } },
      { "edge-7": { "t3code.service": 2 }, "edge-8": { "t3code.service": 9 } },
      { "edge-7": { "t3code.service": 3 }, "edge-8": { "t3code.service": 12 } },
    ],
    [
      [3, LOOPING],
      [3, "t3code.service on edge-8 has restarted 3 times in 15 minutes"],
    ],
  ],
];

describe("what the hub says about a unit that keeps restarting", () => {
  test.each(CASES)("%s", (_name, polls, expected) => {
    expect(said(polls).out).toEqual(expected);
  });

  test("a hub that starts again carries on from what it said", () => {
    const first = said(counting(0, 1, 2, 3));
    const at = "2026-11-27T00:03:00.000Z";

    const resumed = restore(
      serialize(
        {
          history: {
            sampleSeconds: 60,
            startedAt: at,
            states: { "edge-7": "1111" },
            latency: {},
            vitals: {},
          },
          watch: { announced: {}, pending: {}, down: {} },
          units: first.units,
        },
        at
      ),
      Date.parse(at),
      HISTORY_LIMIT
    );

    expect(
      said(times(15, t3(3)), Option.getOrUndefined(resumed)?.units).out
    ).toEqual([[14, STOPPED]]);
  });
});

const reportOf = (name: string, restarts: number) =>
  ({
    name,
    kind: "computer",
    vitals: {
      load: 0.1,
      memory: { used: 1, total: 2 },
      disk: { used: 1, total: 2 },
      cpu: null,
      network: null,
    },
    trusts: [],
    t3: null,
    platform: "linux",
    links: [],
    tailnet: null,
    units: [{ unit: "t3code.service", active: "activating", restarts }],
  }) satisfies Report;

const attached = (restarts: number, receivedAt: number) =>
  ["edge-7", "edge-8"].map(
    (name) =>
      ({
        name,
        latest: { report: reportOf(name, restarts), receivedAt },
      }) satisfies Attachment
  );

const looped = () => {
  const kv = memoryKv();

  for (const minute of [0, 1, 2, 3]) {
    tick(kv, attached(minute, T0 + minute * MINUTE), T0 + minute * MINUTE);
  }

  return kv;
};

describe("the units the page reads as restarting", () => {
  test("are those the hub said keep restarting, by machine", () => {
    const at = T0 + 3 * MINUTE + 1000;

    expect(served(looped(), attached(3, at), at).looping).toEqual({
      "edge-7": ["t3code.service"],
      "edge-8": ["t3code.service"],
    });
  });

  test("are none before the hub has said so", () => {
    expect(served(memoryKv(), attached(3, T0), T0).looping).toEqual({});
  });

  test("leave with a machine the hub forgets", () => {
    const kv = looped();
    forget(kv, "edge-8");
    const at = T0 + 3 * MINUTE + 1000;

    expect(served(kv, attached(3, at), at).looping).toEqual({
      "edge-7": ["t3code.service"],
    });
  });
});
