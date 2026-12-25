import { describe, expect, test } from "bun:test";

import type { Received, Report } from "@devbox/machine/fleet.ts";
import { fleetSnapshot, nextRoster } from "@devbox/machine/fleet.ts";
import { DateTime, Option } from "effect";

import { enroll, joined, take } from "../src/hub/enroll.ts";
import type { Kv } from "../src/hub/enroll.ts";
import { nextKept } from "../src/hub/fold.ts";
import { HISTORY_LIMIT, SAMPLE_MS } from "../src/hub/history.ts";
import type { History } from "../src/hub/history.ts";
import { forget, served, servedMonth, tick } from "../src/hub/sample.ts";
import type { Attachment } from "../src/hub/sample.ts";
import { keptIn, readIn, serialize } from "../src/hub/saved.ts";
import type { Kept, Resumed } from "../src/hub/saved.ts";
import { sentence } from "../src/hub/watch.ts";
import type { Notice } from "../src/hub/watch.ts";
import { MAX_STORED_BYTES, memoryKv, storedSize } from "./support/kv.ts";

const MINUTE = SAMPLE_MS;
const HOUR = 60 * MINUTE;
const T0 = Date.parse("2026-11-30T23:00:30.000Z");
const SAVED = "saved";
const SAMPLED = "sampled";

const VITALS = {
  load: 1.12,
  memory: { used: 5_100_000_000, total: 16_000_000_000 },
  disk: { used: 61, total: 100 },
  cpu: 23.5,
  network: { received: 48_000, sent: 3200 },
};

const named = (count: number, length: number) =>
  Array.from({ length: count }, (_, index) =>
    `${String(index).padStart(3, "0")}${"e".repeat(length)}`.slice(0, length)
  );

const tailnetOf = (name: string, online = true) => ({
  online,
  ip: `100.64.${Math.floor(name.length / 2)}.${name.length}`,
  dns: `${name}.tail1234.ts.net`,
  os: "linux",
  lastSeen: null,
});

const reportOf = (name: string, peers: readonly string[] = []) =>
  ({
    name,
    trusts: [],
    kind: "computer",
    vitals: VITALS,
    t3: null,
    platform: "linux",
    links: [],
    tailnet: {
      self: tailnetOf(name),
      peers: peers.map((peer) => ({ ...tailnetOf(peer, false), name: peer })),
    },
  }) satisfies Report;

const fleetOf = (names: readonly string[], peers: readonly string[] = []) =>
  names.map((name, index) => reportOf(name, index === 0 ? peers : []));

const atTime = (reports: readonly Report[], now: number) =>
  reports.map(
    (report) =>
      ({
        name: report.name,
        latest: { report, receivedAt: now },
      }) satisfies Attachment
  );

const receivedOf = (reports: readonly Report[], now: number) =>
  reports.map(
    (report) =>
      ({
        report,
        receivedAt: DateTime.makeUnsafe(now),
      }) satisfies Received
  );

const NOTHING_KEPT: Kept = {};

const oldTick = (kv: Kv, attachments: readonly Attachment[], now: number) => {
  const minute = Math.floor(now / MINUTE);

  const before = Option.getOrElse(
    Option.flatMap(Option.fromNullishOr(kv.get(SAVED)), (text) =>
      readIn(text, (minute - 1) * MINUTE, HISTORY_LIMIT)
    ),
    () => NOTHING_KEPT
  );

  const received = receivedOf(
    attachments.flatMap(({ latest }) =>
      latest === null ? [] : [latest.report]
    ),
    now
  );

  const at = DateTime.makeUnsafe(now);
  const roster = nextRoster(before.roster, received, at);

  const { kept, notices } = nextKept(
    before,
    fleetSnapshot(received, at, undefined, roster),
    roster
  );

  kv.put(SAVED, serialize(kept, new Date(minute * MINUTE).toISOString()));
  kv.put(SAMPLED, String(minute));

  return notices;
};

const NO_DAY: History = {
  sampleSeconds: 60,
  startedAt: "",
  states: {},
  latency: {},
  vitals: {},
};

const oldDay = (kv: Kv, end: number) =>
  Option.getOrUndefined(
    Option.flatMap(Option.fromNullishOr(kv.get(SAVED)), (text) =>
      readIn(text, end, HISTORY_LIMIT)
    )
  )?.history ?? NO_DAY;

const oldMonth = (kv: Kv) =>
  Option.getOrUndefined(
    Option.flatMap(Option.fromNullishOr(kv.get(SAVED)), keptIn)
  )?.month ?? { hourAt: "", vitals: {} };

const largest = (kv: Kv) =>
  Math.max(0, ...kv.list("").map(([key, value]) => storedSize(key, value)));

const counting = () => {
  const kept = memoryKv();
  let rows = 0;

  const kv: Kv = {
    ...kept,
    put: (key, value) => {
      rows += 1;
      kept.put(key, value);
    },
    delete: (key) => {
      rows += 1;
      kept.delete(key);
    },
  };

  return { kv, rows: () => rows };
};

type Sample = (
  kv: Kv,
  attachments: readonly Attachment[],
  now: number
) => readonly Notice[];

const ranThrough = (
  kv: Kv,
  reports: readonly Report[],
  minutes: number,
  sample: Sample
) => {
  const said: string[] = [];

  for (let minute = 0; minute <= minutes; minute += 1) {
    const now = T0 + minute * MINUTE;

    for (const notice of sample(kv, atTime(reports, now), now)) {
      said.push(`${minute} ${sentence(notice)}`);
    }
  }

  return said;
};

const sampleWith: Sample = (kv, attachments, now) => tick(kv, attachments, now);

const sampleOld: Sample = (kv, attachments, now) =>
  oldTick(kv, attachments, now);

const dayFor = (names: readonly string[], samples: number) => {
  const row = (value: number) => Array.from({ length: samples }, () => value);

  return {
    sampleSeconds: 60,
    startedAt: new Date(T0 - samples * MINUTE).toISOString(),
    states: Object.fromEntries(names.map((n) => [n, "1".repeat(samples)])),
    latency: Object.fromEntries(names.map((n) => [n, row(123)])),
    vitals: Object.fromEntries(
      names.map((n) => [
        n,
        {
          load: row(112),
          cpu: row(234),
          memory: row(345),
          disk: row(456),
          network: row(567),
        },
      ])
    ),
  } satisfies History;
};

const savedWhole = (
  names: readonly string[],
  samples: number,
  savedAt: number
) =>
  serialize(
    {
      history: dayFor(names, samples),
      watch: {
        announced: Object.fromEntries(names.map((n) => [n, "online" as const])),
        pending: {},
        down: {},
      },
      roster: Object.fromEntries(
        names.map((n) => [
          n,
          {
            lastHeard: new Date(savedAt).toISOString(),
            kind: "computer" as const,
            tailnet: tailnetOf(n),
          },
        ])
      ),
    } satisfies Resumed,
    new Date(savedAt).toISOString()
  );

const SAMPLES_THAT_FILL_IT = 1382;

const seeded = (names: readonly string[]) => {
  const { kv, rows } = counting();
  kv.put(SAVED, savedWhole(names, SAMPLES_THAT_FILL_IT, T0 - MINUTE));
  kv.put(SAMPLED, String(Math.floor((T0 - MINUTE) / MINUTE)));

  return { kv, rows };
};

describe("a day of checks for 240 machines", () => {
  test("is one check away from more than a key and its value hold", () => {
    const text = savedWhole(named(240, 8), SAMPLES_THAT_FILL_IT, T0 - MINUTE);

    expect(storedSize(SAVED, text)).toBeLessThan(MAX_STORED_BYTES);
    expect(storedSize(SAVED, text)).toBeGreaterThan(
      MAX_STORED_BYTES - 64 * 1024
    );
  });

  test("goes on being taken, in rows beside what the hub saves", () => {
    const names = named(240, 8);
    const { kv, rows } = seeded(names);
    const before = rows();
    tick(kv, atTime(fleetOf(names), T0), T0);

    expect(rows() - before).toBeLessThanOrEqual(26);
    expect(largest(kv)).toBeLessThan(2_000_000);
  });

  test("still shows every machine its whole day of bars", () => {
    const names = named(240, 8);
    const { kv } = seeded(names);
    tick(kv, atTime(fleetOf(names), T0), T0);

    const { history } = served(kv, atTime(fleetOf(names), T0), T0);

    expect(Object.keys(history.states)).toHaveLength(240);
    expect(history.states[names[0] ?? ""]).toHaveLength(
      SAMPLES_THAT_FILL_IT + 1
    );
    expect(history.vitals[names[239] ?? ""]?.load).toHaveLength(
      SAMPLES_THAT_FILL_IT + 1
    );
  });
});

describe("the day and the month the page shows", () => {
  test("are what one value held before, across two hours and a UTC day", () => {
    const reports = fleetOf(named(3, 12), named(2, 9));
    const fresh = memoryKv();
    const old = memoryKv();
    ranThrough(fresh, reports, 130, sampleWith);
    ranThrough(old, reports, 130, sampleOld);
    const now = T0 + 130 * MINUTE;
    const end = Math.floor(now / MINUTE) * MINUTE;

    expect(served(fresh, atTime(reports, now), now).history).toEqual(
      oldDay(old, end)
    );
    expect(servedMonth(fresh, now)).toEqual(oldMonth(old));
  });

  test("say the same things while they are taken", () => {
    const reports = fleetOf(named(3, 12));

    expect(ranThrough(memoryKv(), reports, 70, sampleWith)).toEqual(
      ranThrough(memoryKv(), reports, 70, sampleOld)
    );
  });
});

describe("a hub of 240 machines on a tailnet of 300", () => {
  test("writes two rows for a check, and two more when the hour and the day turn", () => {
    const names = named(240, 63);
    const peers = named(60, 63).map((peer) => `s${peer}`.slice(0, 63));
    const reports = fleetOf(names, peers);
    const { kv, rows } = counting();
    const each: number[] = [];

    for (let minute = 54; minute <= 65; minute += 1) {
      const now = T0 + minute * MINUTE;
      const before = rows();
      tick(kv, atTime(reports, now), now);
      each.push(rows() - before);
    }

    expect(each.filter((written) => written !== 2)).toEqual([4]);
    expect(largest(kv)).toBeLessThan(2_000_000);
  });
});

describe("a hub that reads what the hub before it saved whole", () => {
  test("keeps its day, its month, what it announced and its join tokens", () => {
    const names = named(2, 10);
    const reports = fleetOf(names);
    const upgraded = memoryKv();
    const stayed = memoryKv();
    const { code } = enroll(upgraded, names[0] ?? "", T0 - HOUR);

    const { token } = Option.getOrThrow(
      take(upgraded, code, T0 - HOUR, undefined)
    );

    ranThrough(upgraded, reports, 130, sampleOld);
    ranThrough(stayed, reports, 130, sampleOld);
    const now = T0 + 131 * MINUTE;
    const end = Math.floor(now / MINUTE) * MINUTE;

    expect(tick(upgraded, atTime(reports, now), now)).toEqual(
      oldTick(stayed, atTime(reports, now), now)
    );
    expect(served(upgraded, atTime(reports, now), now).history).toEqual(
      oldDay(stayed, end)
    );
    expect(servedMonth(upgraded, now)).toEqual(oldMonth(stayed));
    expect(Option.getOrNull(joined(upgraded, token))).toBe(names[0] ?? "");
  });

  test("leaves what it saved whole when a write is refused", () => {
    const reports = fleetOf(named(2, 10));
    const kv = memoryKv();
    ranThrough(kv, reports, 130, sampleOld);
    const was = kv.get(SAVED);
    let writes = 0;

    const refusing: Kv = {
      ...kv,
      put: (key, value) => {
        writes += 1;

        if (writes === 2) {
          throw new Error("A key and its value cannot be larger than that.");
        }

        kv.put(key, value);
      },
    };

    const now = T0 + 131 * MINUTE;

    expect(() => tick(refusing, atTime(reports, now), now)).toThrow();
    expect(kv.get(SAVED)).toBe(was);
  });
});

describe("a hub that stopped for 26 hours", () => {
  test("keeps the last hour of the month it had, as it did before", () => {
    const reports = fleetOf(named(2, 10));
    const old = memoryKv();
    const fresh = memoryKv();
    ranThrough(old, reports, 130, sampleOld);
    ranThrough(fresh, reports, 130, sampleWith);
    const back = T0 + 130 * MINUTE + 26 * HOUR;
    oldTick(old, atTime(reports, back), back);
    tick(fresh, atTime(reports, back), back);

    expect(servedMonth(fresh, back)).toEqual(oldMonth(old));
  });

  test("shows the day it has taken since, as it did before", () => {
    const reports = fleetOf(named(2, 10));
    const old = memoryKv();
    const fresh = memoryKv();
    ranThrough(old, reports, 130, sampleOld);
    ranThrough(fresh, reports, 130, sampleWith);
    const back = T0 + 130 * MINUTE + 26 * HOUR;
    oldTick(old, atTime(reports, back), back);
    tick(fresh, atTime(reports, back), back);
    const end = Math.floor(back / MINUTE) * MINUTE;

    expect(served(fresh, atTime(reports, back), back).history).toEqual(
      oldDay(old, end)
    );
  });
});

describe("an hour the hub could save for only 20 minutes", () => {
  test("takes no more room once it moves out than it took before", () => {
    const names = named(3, 60);
    const kv = memoryKv();
    const last = T0 + 20 * MINUTE;
    const whole = savedWhole(names, 20, last);
    kv.put(SAVED, whole);
    kv.put(SAMPLED, String(Math.floor(last / MINUTE)));
    const now = T0 + HOUR;
    tick(kv, atTime(fleetOf(names), now), now);
    const rows = kv.list("day:").map(([, row]) => row.length);

    expect(rows).toHaveLength(1);
    expect(Math.max(...rows)).toBeLessThan(whole.length);
  });
});

describe("a machine the owner removed", () => {
  test("stays on the page until every row has let it go", () => {
    const name = "edge-7";
    const kv = memoryKv();
    ranThrough(kv, fleetOf([name]), 130, sampleWith);

    const refusing: Kv = {
      ...kv,
      put: (key, value) => {
        if (key.startsWith("month:")) {
          throw new Error("The storage took no write.");
        }

        kv.put(key, value);
      },
    };

    const now = T0 + 131 * MINUTE;

    expect(() => {
      forget(refusing, name);
    }).toThrow();
    expect(served(kv, [], now).machines.map((m) => m.name)).toEqual([name]);
  });

  test("is left in no row of any hour or any day", () => {
    const names = named(2, 10);
    const kv = memoryKv();
    ranThrough(kv, fleetOf(names), 130, sampleWith);
    forget(kv, names[0] ?? "");

    expect(
      kv
        .list("")
        .flatMap(([key, value]) =>
          value.includes(names[0] ?? "") ? [key] : []
        )
    ).toEqual([]);
  });
});

describe("a hub rolled back to the code before this", () => {
  test("reads what the newer hub saved", () => {
    const names = named(2, 10);
    const kv = memoryKv();
    ranThrough(kv, fleetOf(names), 130, sampleWith);
    const now = T0 + 131 * MINUTE;

    const read = Option.getOrUndefined(
      Option.flatMap(Option.fromNullishOr(kv.get(SAVED)), (text) =>
        readIn(text, now - MINUTE, HISTORY_LIMIT)
      )
    );

    expect(Object.keys(read?.watch?.announced ?? {})).toEqual([...names]);
    expect(Object.keys(read?.roster ?? {})).toEqual([...names]);
    expect(Object.keys(read?.month?.vitals ?? {})).toEqual([...names]);
  });
});
