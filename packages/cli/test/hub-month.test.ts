import { describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { Effect, Option, Schema } from "effect";

import { route } from "../src/hub/api.ts";
import type { EdgeHub, Routed } from "../src/hub/api.ts";
import type { Kv } from "../src/hub/enroll.ts";
import { HISTORY_LIMIT } from "../src/hub/history.ts";
import type { Caller, HubRequest } from "../src/hub/login.ts";
import { MONTH_LIMIT, nextMonth } from "../src/hub/month.ts";
import { forget, servedMonth, tick } from "../src/hub/sample.ts";
import type { Attachment } from "../src/hub/sample.ts";
import { readIn, serialize } from "../src/hub/saved.ts";
import { freePort } from "../src/machine/proxy.ts";
import { SIGNED_IN, SIGNED_OUT } from "./support/callers.ts";
import { clockAt } from "./support/clock.ts";
import { githubSettings, signedInCookie } from "./support/github.ts";
import { makeMachine } from "./support/host.ts";
import type { FakeMachine } from "./support/host.ts";
import { readJson } from "./support/json.ts";
import { memoryKv } from "./support/kv.ts";
import { start, statusOf, untilListening } from "./support/run.ts";
import { NOTHING_SET } from "./support/settings.ts";

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const T0 = Date.parse("2026-11-30T12:00:10.000Z");

const at = (hours: number, minutes = 0) => T0 + hours * HOUR + minutes * MINUTE;

const reportOf = (name: string, load: number) => ({
  name,
  trusts: [],
  kind: "computer" as const,
  vitals: {
    load: load / 100,
    memory: { used: 40, total: 100 },
    disk: { used: 60, total: 100 },
    cpu: load,
    network: { received: 3000, sent: 1000 },
  },
  t3: null,
  platform: "linux",
  links: [],
  tailnet: null,
});

const sockets = (when: number, loads: Record<string, number>) =>
  Object.entries(loads).map(
    ([name, load]) =>
      ({
        name,
        latest: { report: reportOf(name, load), receivedAt: when },
      }) satisfies Attachment
  );

const sampleAt = (kv: Kv, when: number, loads: Record<string, number>) => {
  tick(kv, sockets(when, loads), when);
};

const loadOf = (kv: Kv, name: string, when: number) =>
  servedMonth(kv, when).vitals[name]?.load;

const blank = (length: number) => {
  const values: (number | null)[] = Array.from({ length }, () => null);

  return values;
};

describe("a month of usage", () => {
  test("keeps each hour's mean and peak of its samples, skipping a minute with no report", () => {
    const kv = memoryKv();
    sampleAt(kv, at(0, 0), { "edge-7": 10 });
    sampleAt(kv, at(0, 1), { "edge-7": 20 });
    sampleAt(kv, at(0, 2), {});
    sampleAt(kv, at(0, 3), { "edge-7": 61 });

    const month = servedMonth(kv, at(0, 3));
    expect(month.hourAt).toBe("2026-11-30T12:00:00.000Z");
    expect(month.vitals["edge-7"]?.load).toEqual({
      average: [30],
      peak: [61],
    });
    expect(month.vitals["edge-7"]?.memory).toEqual({
      average: [40],
      peak: [40],
    });
    expect(month.vitals["edge-7"]?.network).toEqual({
      average: [4],
      peak: [4],
    });
  });

  test("starts a new row at the hour and keeps the hour before it whole", () => {
    const kv = memoryKv();
    sampleAt(kv, at(0, 58), { "edge-7": 10 });
    sampleAt(kv, at(0, 59), { "edge-7": 30 });
    sampleAt(kv, at(1, 0), { "edge-7": 90 });
    sampleAt(kv, at(1, 1), { "edge-7": 70 });

    expect(servedMonth(kv, at(1, 1)).hourAt).toBe("2026-11-30T13:00:00.000Z");
    expect(loadOf(kv, "edge-7", at(1, 1))).toEqual({
      average: [20, 80],
      peak: [30, 90],
    });
  });

  test("a hub away mid-hour neither loses nor counts twice the samples of that hour", () => {
    const kv = memoryKv();

    for (let minute = 10; minute < 30; minute += 1) {
      sampleAt(kv, at(0, minute), { "edge-7": 10 });
    }

    for (let minute = 40; minute < 50; minute += 1) {
      sampleAt(kv, at(0, minute), { "edge-7": 40 });
    }

    expect(loadOf(kv, "edge-7", at(0, 49))).toEqual({
      average: [20],
      peak: [40],
    });
  });

  test("folding the same samples again changes nothing", () => {
    const kv = memoryKv();
    sampleAt(kv, at(0, 0), { "edge-7": 10 });
    sampleAt(kv, at(0, 1), { "edge-7": 50 });
    const once = servedMonth(kv, at(0, 1));

    const history = {
      sampleSeconds: 60,
      startedAt: new Date(T0).toISOString(),
      states: { "edge-7": "11" },
      latency: {},
      vitals: {
        "edge-7": {
          load: [10, 50],
          cpu: [10, 50],
          memory: [40, 40],
          disk: [60, 60],
          network: [4, 4],
        },
      },
    };

    expect(nextMonth(once, history, at(0, 1))).toEqual(once);
  });

  test("an hour the hub was away is a row of null", () => {
    const kv = memoryKv();
    sampleAt(kv, at(0, 30), { "edge-7": 10 });
    sampleAt(kv, at(3, 30), { "edge-7": 20 });

    expect(loadOf(kv, "edge-7", at(3, 30))).toEqual({
      average: [10, null, null, 20],
      peak: [10, null, null, 20],
    });
  });

  test("outlives a hub away for days, which starts its day again", () => {
    const kv = memoryKv();
    sampleAt(kv, at(0), { "edge-7": 10 });
    sampleAt(kv, at(72), { "edge-7": 20 });

    expect(loadOf(kv, "edge-7", at(72))?.average).toEqual([
      10,
      ...blank(71),
      20,
    ]);
  });

  test("keeps 30 days, and lets go of a machine with no reading left in them", () => {
    const kv = memoryKv();
    sampleAt(kv, at(0), { "edge-7": 10, "edge-8": 50 });

    for (let hour = 1; hour <= MONTH_LIMIT - 1; hour += 1) {
      sampleAt(kv, at(hour), { "edge-7": 20 });
    }

    const full = servedMonth(kv, at(MONTH_LIMIT - 1));
    expect(full.vitals["edge-7"]?.load.average).toHaveLength(MONTH_LIMIT);
    expect(full.vitals["edge-7"]?.load.average[0]).toBe(10);
    expect(full.vitals["edge-8"]?.load.average[0]).toBe(50);

    sampleAt(kv, at(MONTH_LIMIT), { "edge-7": 20 });
    const moved = servedMonth(kv, at(MONTH_LIMIT));
    expect(moved.vitals["edge-7"]?.load.average).toEqual(
      blank(MONTH_LIMIT).map(() => 20)
    );
    expect(Object.keys(moved.vitals)).toEqual(["edge-7"]);
  });

  test("a hub saved before it kept a month starts one from the hour it is in", () => {
    const kv = memoryKv();
    const minute = Math.floor(at(0, 5) / MINUTE);
    const savedAt = new Date(minute * MINUTE).toISOString();

    kv.put(
      "saved",
      `${JSON.stringify({
        savedAt,
        history: {
          sampleSeconds: 60,
          startedAt: savedAt,
          states: { "edge-7": "11" },
          vitals: {
            "edge-7": { load: [70, 80], memory: [1, 1], disk: [1, 1] },
          },
        },
        watch: { announced: {}, pending: {} },
      })}\n`
    );
    kv.put("sampled", String(minute));

    expect(servedMonth(kv, at(0, 5)).vitals).toEqual({});
    sampleAt(kv, at(0, 6), { "edge-7": 30 });
    expect(loadOf(kv, "edge-7", at(0, 6))).toEqual({
      average: [60],
      peak: [80],
    });
  });

  test("forgetting a machine forgets its month", () => {
    const kv = memoryKv();
    sampleAt(kv, at(0), { "edge-7": 10, "edge-8": 20 });
    forget(kv, "EDGE-8");

    expect(Object.keys(servedMonth(kv, at(0)).vitals)).toEqual(["edge-7"]);
  });
});

const hubOn = (kv: Kv, now: number) =>
  ({
    kv,
    now,
    settings: NOTHING_SET,
    attachments: () => [],
    sealed: false,
    saved: { tunnels: {}, cloudflare: null },
    signer: null,
  }) satisfies EdgeHub;

const asked = (method: string, caller: Caller = SIGNED_OUT) =>
  ({
    method,
    caller,
    url: "/api/month",
    headers: { host: "hub.example.com" },
    body: "",
  }) satisfies HubRequest;

const OWNER = SIGNED_IN;

const replyOf = (routed: Routed) => {
  if (!("status" in routed)) {
    throw new Error("expected a reply");
  }

  return routed;
};

const Hours = Schema.Struct({
  average: Schema.Array(Schema.NullOr(Schema.Number)),
  peak: Schema.Array(Schema.NullOr(Schema.Number)),
});

const Answered = Schema.Struct({
  hourAt: Schema.String,
  vitals: Schema.Record(
    Schema.String,
    Schema.Struct({
      load: Hours,
      cpu: Hours,
      memory: Hours,
      disk: Hours,
      network: Hours,
    })
  ),
});

describe("the month the hub on Cloudflare answers with", () => {
  test("is each machine's hours, to an owner only", () => {
    const kv = memoryKv();
    sampleAt(kv, at(0), { "edge-7": 10 });
    sampleAt(kv, at(1), { "edge-7": 30 });

    const answered = replyOf(route(asked("GET", OWNER), hubOn(kv, at(1))));
    expect(answered.status).toBe(200);
    expect(answered.headers["cache-control"]).toBe("no-store");
    expect(readJson(Answered, String(answered.body))).toEqual({
      hourAt: "2026-11-30T13:00:00.000Z",
      vitals: {
        "edge-7": {
          load: { average: [10, 30], peak: [10, 30] },
          cpu: { average: [10, 30], peak: [10, 30] },
          memory: { average: [40, 40], peak: [40, 40] },
          disk: { average: [60, 60], peak: [60, 60] },
          network: { average: [4, 4], peak: [4, 4] },
        },
      },
    });

    expect(replyOf(route(asked("GET"), hubOn(kv, at(1)))).status).toBe(401);
    expect(replyOf(route(asked("POST", OWNER), hubOn(kv, at(1)))).status).toBe(
      405
    );
  });

  test("is empty before the first sample", () => {
    const answered = replyOf(
      route(asked("GET", OWNER), hubOn(memoryKv(), at(0)))
    );

    expect(readJson(Answered, String(answered.body))).toEqual({
      hourAt: "2026-11-30T12:00:00.000Z",
      vitals: {},
    });
  });
});

const stateFile = (home: string) =>
  path.join(home, ".local", "state", "devbox", "hub.json");

const hours = (values: readonly (number | null)[]) => ({
  average: values,
  peak: values,
});

test("the hub on a machine carries its month over a restart, the hours it was away as null", async () => {
  const m = makeMachine();
  const port = await Effect.runPromise(freePort);
  const now = Date.now();
  const hourAt = Math.floor(now / HOUR) * HOUR - 2 * HOUR;
  const savedAt = new Date(hourAt + 30 * MINUTE).toISOString();

  mkdirSync(path.dirname(stateFile(m.home)), { recursive: true });
  writeFileSync(
    stateFile(m.home),
    serialize(
      {
        history: {
          sampleSeconds: 60,
          startedAt: savedAt,
          states: {},
          latency: {},
          vitals: {},
        },
        watch: { announced: {}, pending: {}, down: {} },
        month: {
          hourAt: new Date(hourAt).toISOString(),
          vitals: {
            "edge-7": {
              load: hours([33, 44, 55]),
              cpu: hours([1, 2, 3]),
              memory: hours([40, 40, 40]),
              disk: hours([60, 60, 60]),
              network: hours([4, 4, 4]),
            },
          },
        },
      },
      savedAt
    )
  );

  const origin = `http://127.0.0.1:${port}`;

  const hub = start(
    { HOME: m.home, ...githubSettings(origin) },
    [
      "hub",
      "--port",
      String(port),
      "--ui",
      mkdtempSync(path.join(tmpdir(), "devbox-hub-ui-")),
    ],
    { machine: m }
  );

  try {
    await untilListening(hub);
    const base = `${origin}/api/month`;
    const cookie = await signedInCookie(origin);
    const answered = await fetch(base, { headers: { cookie } });
    const month = readJson(Answered, await answered.text());
    const away = (Date.parse(month.hourAt) - hourAt) / HOUR;

    expect(away).toBeGreaterThanOrEqual(2);
    expect(month.vitals["edge-7"]?.load).toEqual(
      hours([33, 44, 55, ...blank(away)])
    );
    expect(await statusOf(fetch(base))).toBe(401);
  } finally {
    await hub.stop();
  }
});

const spokeSaysLoad = (m: FakeMachine, load: number) => {
  m.pages.set(
    "http://127.0.0.1:3782/api/spoke",
    JSON.stringify({
      kind: "computer",
      vitals: {
        load,
        memory: { used: 1, total: 2 },
        disk: { used: 1, total: 2 },
      },
      trusts: [],
    })
  );
};

const savedOn = (m: FakeMachine, now: number) => {
  const { history, month } = Option.getOrThrow(
    readIn(readFileSync(stateFile(m.home), "utf-8"), now, HISTORY_LIMIT)
  );

  const [name = ""] = Object.keys(history?.states ?? {});

  return { states: history?.states[name], load: month?.vitals[name]?.load };
};

test("the hub started again a minute after its last check keeps every check of the hour, with no minute unknown", async () => {
  const m = makeMachine();
  const port = await Effect.runPromise(freePort);
  const time = clockAt(Date.parse("2026-12-02T10:00:10.000Z"));

  const checkOnce = async (load: number) => {
    spokeSaysLoad(m, load);

    const hub = start({ HOME: m.home }, ["hub", "--port", String(port)], {
      clock: time.clock,
      machine: m,
    });

    await time.pass(0);
    await hub.stop();
    time.skip(MINUTE + 5000);
  };

  await checkOnce(0.9);
  await checkOnce(0.1);
  await checkOnce(0.2);

  expect(savedOn(m, time.now() - MINUTE)).toEqual({
    states: "111",
    load: { average: [40], peak: [90] },
  });
});

test("the hub whose first check ends in the minute after it starts counts no check of the hour before", async () => {
  const m = makeMachine();
  const port = await Effect.runPromise(freePort);
  const time = clockAt(Date.parse("2026-12-02T10:59:10.000Z"));
  let probeMs = 0;

  m.respond = (argv) => {
    if (argv[0] !== "systemd-detect-virt") {
      return;
    }

    time.skip(probeMs);

    return { code: 1, stdout: "", stderr: "" };
  };

  const checkOnce = async (load: number) => {
    spokeSaysLoad(m, load);

    const hub = start({ HOME: m.home }, ["hub", "--port", String(port)], {
      clock: time.clock,
      machine: m,
    });

    await time.pass(0);
    await hub.stop();
  };

  await checkOnce(0.9);
  time.skip(5 * MINUTE + 48_000);
  probeMs = 5000;
  await checkOnce(0.1);

  expect(savedOn(m, time.now() - MINUTE)).toEqual({
    states: "1     1",
    load: { average: [90, 10], peak: [90, 10] },
  });
});

test("the hub on a computer that slept through a night counts no check from before it in the hour it wakes", async () => {
  const m = makeMachine();
  const port = await Effect.runPromise(freePort);
  const time = clockAt(Date.parse("2026-12-02T22:10:00.000Z"));

  spokeSaysLoad(m, 0.9);

  const hub = start({ HOME: m.home }, ["hub", "--port", String(port)], {
    clock: time.clock,
    machine: m,
  });

  try {
    await time.pass(0);
    await time.pass(MINUTE);
    spokeSaysLoad(m, 0.1);
    await time.pass(8 * HOUR + 20 * MINUTE);
  } finally {
    await hub.stop();
  }

  const { load, states } = savedOn(m, time.now());
  expect(load).toEqual(hours([90, ...blank(7), 10]));
  expect(states).toStartWith(`11${" ".repeat(499)}1`);
});
