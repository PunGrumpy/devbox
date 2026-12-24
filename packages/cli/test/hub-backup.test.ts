import { describe, expect, test } from "bun:test";

import { fleetSnapshot } from "@devbox/machine/fleet.ts";
import type { Report } from "@devbox/machine/fleet.ts";
import type { Backup } from "@devbox/machine/vitals.ts";
import { DateTime, Option } from "effect";

import { nextBackups } from "../src/hub/backups.ts";
import type { Backups } from "../src/hub/backups.ts";
import { HISTORY_LIMIT } from "../src/hub/history.ts";
import { forget, served, tick } from "../src/hub/sample.ts";
import type { Attachment } from "../src/hub/sample.ts";
import { readIn, serialize } from "../src/hub/saved.ts";
import { sentence } from "../src/hub/watch.ts";
import { memoryKv } from "./support/kv.ts";

const T0 = Date.parse("2026-12-10T00:00:00.000Z");
const MINUTE = 60_000;
const HOUR = 60;
const DAY = 24 * HOUR;

const isoAt = (minute: number) => new Date(T0 + minute * MINUTE).toISOString();

const NEVER: Backup = { last: "never" };

const ok = (minute: number) =>
  ({ last: "ok", at: isoAt(minute) }) satisfies Backup;

const failed = (minute: number, worked: number | null) =>
  ({
    last: "failed",
    at: isoAt(minute),
    workedAt: worked === null ? null : isoAt(worked),
  }) satisfies Backup;

const reportOf = (backup: Backup | undefined, name = "edge-7") =>
  ({
    name,
    backup,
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
  }) satisfies Report;

const ROSTER = {
  "edge-7": {
    lastHeard: isoAt(0),
    kind: "computer",
    tailnet: null,
  },
} as const;

const snapshotAt = (minute: number, report: Report | null) => {
  const now = DateTime.makeUnsafe(T0 + minute * MINUTE);

  return fleetSnapshot(
    report === null ? [] : [{ report, receivedAt: now }],
    now,
    undefined,
    ROSTER
  );
};

type Spell = readonly [
  from: number,
  to: number,
  report: Report | null | undefined,
];

const said = (spells: readonly Spell[], from?: Backups) => {
  let backups = from;
  const out: (readonly [number, string])[] = [];

  for (const [start, end, report] of spells) {
    for (let minute = start; minute < end; minute += 1) {
      const next = nextBackups(backups, snapshotAt(minute, report ?? null));
      ({ backups } = next);
      out.push(...next.notices.map((n) => [minute, sentence(n)] as const));
    }
  }

  return { out, backups };
};

const savedAndRead = (backups: Backups | undefined) => {
  const text = serialize(
    {
      history: {
        sampleSeconds: 60,
        startedAt: isoAt(0),
        states: {},
        latency: {},
        vitals: {},
      },
      watch: { announced: {}, pending: {}, down: {} },
      backups,
    },
    isoAt(0)
  );

  return Option.getOrThrow(readIn(text, Date.parse(isoAt(0)), HISTORY_LIMIT))
    .backups;
};

const FAILED = "The last backup on edge-7 failed";
const STALE = "No backup on edge-7 has worked for 2 days";
const AGAIN = "Backups on edge-7 work again";

const OFFLINE = null;

const CASES: [string, Spell[], (readonly [number, string])[]][] = [
  [
    "a backup that fails is said once, through a second night that fails too, and once more when one works",
    [
      [0, 10, reportOf(ok(0))],
      [10, 20, reportOf(failed(10, 0))],
      [20, 30, reportOf(failed(20, 0))],
      [30, 40, reportOf(ok(30))],
    ],
    [
      [10, FAILED],
      [30, AGAIN],
    ],
  ],
  [
    "backups that stop are said once, an hour after 48 hours without one, and once when they work again",
    [
      [0, 4 * DAY, reportOf(ok(0))],
      [4 * DAY, 4 * DAY + 10, reportOf(ok(4 * DAY))],
    ],
    [
      [2 * DAY + HOUR, STALE],
      [4 * DAY, AGAIN],
    ],
  ],
  [
    "backups set up that never ran are said once 48 hours after the hub first saw them",
    [[0, 3 * DAY, reportOf(NEVER)]],
    [[2 * DAY + HOUR, "No backup on edge-7 has worked yet"]],
  ],
  [
    "a run that fails after backups went stale is not a second notice",
    [
      [0, 3 * DAY, reportOf(ok(0))],
      [3 * DAY, 3 * DAY + 10, reportOf(failed(3 * DAY, 0))],
    ],
    [[2 * DAY + HOUR, STALE]],
  ],
  [
    "backups that already fail when the hub first hears of them are said, so their recovery makes sense",
    [
      [0, 10, reportOf(failed(0, null))],
      [10, 20, reportOf(ok(10))],
    ],
    [
      [0, FAILED],
      [10, AGAIN],
    ],
  ],
  [
    "an offline machine does not go stale, nor does one back online that makes up its backup",
    [
      [0, 2 * DAY + 50, reportOf(ok(0))],
      [2 * DAY + 50, 5 * DAY, OFFLINE],
      [5 * DAY, 5 * DAY + 30, reportOf(ok(0))],
      [5 * DAY + 30, 5 * DAY + 200, reportOf(ok(5 * DAY + 30))],
    ],
    [],
  ],
  [
    "a machine that goes offline after a failure is not said twice",
    [
      [0, 5, reportOf(ok(0))],
      [5, 10, reportOf(failed(5, 0))],
      [10, 20, OFFLINE],
      [20, 30, reportOf(failed(5, 0))],
    ],
    [[5, FAILED]],
  ],
  [
    "a machine with no backups set up, or whose backups are turned off, is never mentioned",
    [
      [0, 3 * DAY, reportOf(undefined)],
      [3 * DAY, 3 * DAY + 5, reportOf(ok(3 * DAY))],
      [3 * DAY + 5, 6 * DAY, reportOf(undefined)],
    ],
    [],
  ],
];

describe("what the hub says about a machine's backups", () => {
  test.each(CASES)("%s", (_name, spells, expected) => {
    expect(said(spells).out).toEqual(expected);
  });

  test("a machine whose workspace stopped answering devboxd does not go stale", () => {
    const workspace = { user: "agent", heardAt: isoAt(0) };

    expect(
      said([
        [
          0,
          10,
          { ...reportOf(ok(0)), workspace: { ...workspace, missing: null } },
        ],
        [
          10,
          4 * DAY,
          {
            ...reportOf(ok(0)),
            workspace: { ...workspace, missing: "the agent disconnected" },
          },
        ],
      ]).out
    ).toEqual([]);
  });

  test("samples five minutes apart, from a hub or a machine that was away, are not in a row", () => {
    const { backups } = said([[0, 2 * DAY + 50, reportOf(ok(0))]]);
    const back = 2 * DAY + 55;

    expect(
      said([[back, back + 2 * HOUR, reportOf(ok(0))]], backups).out.map(
        ([minute]) => minute - back
      )
    ).toEqual([59]);
  });

  test("a hub that starts again, even days later, says a recovery and not the failure again", () => {
    const { backups } = said([[0, 10, reportOf(failed(0, null))]]);
    const back = 3 * DAY;
    const resumed = savedAndRead(backups);

    expect(
      said(
        [
          [back, back + 5, reportOf(failed(0, null))],
          [back + 5, back + 10, reportOf(ok(back + 5))],
        ],
        resumed
      ).out
    ).toEqual([[back + 5, AGAIN]]);
  });

  test("a clock set back starts the row again", () => {
    const { backups } = said([[0, 2 * DAY + 59, reportOf(ok(0))]]);
    const back = 2 * DAY + 49;

    expect(said([[back, back + 5, reportOf(ok(0))]], backups).out).toEqual([]);
  });

  test("a hub that starts again within a minute carries on the count towards stale", () => {
    const { backups } = said([[0, 2 * DAY + 50, reportOf(ok(0))]]);
    const back = 2 * DAY + 50;

    expect(
      said([[back, back + 2 * HOUR, reportOf(ok(0))]], savedAndRead(backups))
        .out
    ).toEqual([[2 * DAY + HOUR, STALE]]);
  });
});

const attached = (minute: number, backup: Backup) =>
  ["edge-7", "edge-8"].map(
    (name) =>
      ({
        name,
        latest: {
          report: reportOf(backup, name),
          receivedAt: T0 + minute * MINUTE,
        },
      }) satisfies Attachment
  );

const ticked = () => {
  const kv = memoryKv();
  const first = tick(kv, attached(0, ok(0)), T0);
  const second = tick(kv, attached(1, failed(1, 0)), T0 + MINUTE);

  return { kv, notices: [...first, ...second].map(sentence) };
};

const servedBy = (kv: ReturnType<typeof memoryKv>) =>
  served(kv, attached(1, failed(1, 0)), T0 + MINUTE + 1000);

describe("the backups the page reads", () => {
  test("are each machine's last run, and what the hub's notices say is wrong", () => {
    const { kv, notices } = ticked();
    const page = servedBy(kv);

    expect(notices).toEqual([FAILED, "The last backup on edge-8 failed"]);
    expect(page.backupTroubles).toEqual({
      "edge-7": "failed",
      "edge-8": "failed",
    });
    expect(page.machines.map(({ backup }) => backup)).toEqual([
      failed(1, 0),
      failed(1, 0),
    ]);
  });

  test("tell backups that never ran from none set up", () => {
    const at = T0 + 1000;

    const backupOf = (backup: Backup | undefined) =>
      served(
        memoryKv(),
        [
          {
            name: "edge-7",
            latest: { report: reportOf(backup), receivedAt: T0 },
          },
        ],
        at
      ).machines[0]?.backup;

    expect(backupOf(NEVER)).toEqual(NEVER);
    expect(backupOf(undefined)).toBeNull();
  });

  test("leave with a machine the hub forgets", () => {
    const { kv } = ticked();
    forget(kv, "edge-8");

    expect(servedBy(kv).backupTroubles).toEqual({ "edge-7": "failed" });
  });
});
