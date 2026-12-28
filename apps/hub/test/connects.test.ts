import { describe, expect, setSystemTime, test } from "bun:test";
import { setImmediate as settled } from "node:timers/promises";

import type { FetchLike } from "@/lib/auth";
import { createConnects } from "@/lib/connects";
import type { Database, Machine, Snapshot } from "@/lib/machines";

import {
  database,
  databaseMachine,
  failedAt,
  goingAt,
} from "./support/databases";

const DATABASE = { machine: "edge-7", name: "shop-db" };
const ASKED = { env: "DATABASE_URL", project: "shop", replace: false };

const FIRST_REPORT = Date.parse("2026-12-02T10:00:00Z");
const GOING = { image: null, last: goingAt("pull"), running: false };

const snapshotOf = (machines: readonly Machine[]) =>
  ({
    cloudflare: null,
    enroll: false,
    generatedAt: "2026-12-02T10:00:00Z",
    history: {
      latency: {},
      sampleSeconds: 60,
      startedAt: "2026-12-02T10:00:00Z",
      states: {},
      vitals: {},
    },
    key: "pub-key-123",
    latest: { t3: null, t3os: null },
    looping: {},
    machines: [...machines],
    tailscale: true,
  }) satisfies Snapshot;

const hubWith = (first: Partial<Database>, answer = Response.json({})) => {
  const listeners = new Set<() => void>();
  const sent: string[] = [];
  let signedOut = 0;
  let reports = 0;

  let snapshot: Snapshot = snapshotOf([
    databaseMachine("edge-7", [database("shop-db", first)]),
  ]);

  const request: FetchLike = (url) => {
    sent.push(url);

    return answer.clone();
  };

  const connects = createConnects(request, {
    getSnapshot: () => snapshot,
    newestOf: () => "4",
    onSignedOut: () => {
      signedOut += 1;
    },
    refreshProjects: async () => {
      await Promise.resolve();
    },
    subscribe: (listener) => {
      listeners.add(listener);

      return () => {
        listeners.delete(listener);
      };
    },
    until: async () => {
      await Promise.resolve();

      return true;
    },
  });

  const report = async (databases: readonly Database[] | null) => {
    reports += 1;
    snapshot = snapshotOf([
      databaseMachine(
        "edge-7",
        databases,
        undefined,
        new Date(FIRST_REPORT + reports * 1000).toISOString()
      ),
    ]);

    for (const listener of listeners) {
      listener();
    }

    await settled();
  };

  return {
    connects,
    listeners,
    report,
    sent,
    phases: () => connects.getConnects().map(({ phase }) => phase),
    show: async (over: Partial<Database>) => {
      await report([database("shop-db", over)]);
    },
    signedOut: () => signedOut,
  };
};

describe("a project that waits for its new database", () => {
  test("is connected once, when the database is up, and stays listed for its deploy", async () => {
    const hub = hubWith({ image: null, last: goingAt("pull"), running: false });

    hub.connects.connect(DATABASE, ASKED);
    expect(hub.phases()).toEqual(["waiting"]);
    expect(hub.sent).toEqual([]);

    await hub.show({ image: null, last: goingAt("check"), running: true });
    expect(hub.sent).toEqual([]);

    await hub.show({});
    await hub.show({});
    expect(hub.sent).toHaveLength(1);
    expect(hub.phases()).toEqual(["sent"]);
    expect(hub.connects.getConnects().at(0)?.newest).toBe("4");
    expect(hub.listeners.size).toBe(0);
  });

  test("goes on waiting when the database did not start, for a try that works", async () => {
    const hub = hubWith({ image: null, last: goingAt("pull"), running: false });

    hub.connects.connect(DATABASE, ASKED);
    await hub.show({
      image: null,
      last: failedAt("start", "no"),
      running: false,
    });

    expect(hub.phases()).toEqual(["waiting"]);
    expect(hub.sent).toEqual([]);
  });
});

test("a project waits no longer for a database that was removed", async () => {
  const hub = hubWith(GOING);

  hub.connects.connect(DATABASE, ASKED);
  await hub.show(GOING);
  await hub.report([]);

  expect(hub.phases()).toEqual(["refused"]);
  expect(hub.connects.getConnects().at(0)?.message).toBe(
    "edge-7 has no shop-db any more."
  );
  expect(hub.sent).toEqual([]);
});

describe("a project whose database its machine does not list", () => {
  test("waits for as long as it takes, and is connected once it is up", async () => {
    const hub = hubWith(GOING);

    await hub.report([]);
    hub.connects.connect(DATABASE, ASKED);

    try {
      setSystemTime(Date.now() + 600_000);
      await hub.report([]);
      await hub.report([]);
    } finally {
      setSystemTime();
    }

    expect(hub.phases()).toEqual(["waiting"]);

    await hub.show({});

    expect(hub.phases()).toEqual(["sent"]);
    expect(hub.sent).toHaveLength(1);
  });

  test("waits on while the machine sends no list at all", async () => {
    const hub = hubWith(GOING);

    hub.connects.connect(DATABASE, ASKED);
    await hub.show(GOING);
    await hub.report(null);

    expect(hub.phases()).toEqual(["waiting"]);

    await hub.show({});

    expect(hub.phases()).toEqual(["sent"]);
  });
});

test("a connection the machine refused says why, and is asked for again in its place", async () => {
  const error = "shop has a DATABASE_URL already.";
  const hub = hubWith({}, Response.json({ error }, { status: 409 }));

  hub.connects.connect(DATABASE, ASKED);
  await settled();

  expect(hub.connects.getConnects().at(0)?.message).toBe(error);
  expect(hub.phases()).toEqual(["refused"]);

  hub.connects.connect(DATABASE, { ...ASKED, env: "SHOP_URL" });
  await settled();

  expect(hub.phases()).toEqual(["refused"]);
  expect(hub.sent).toHaveLength(2);
});

test("a hub that no longer knows the browser is told, and nothing is kept", async () => {
  const hub = hubWith({}, new Response(null, { status: 401 }));

  hub.connects.connect(DATABASE, ASKED);
  await settled();

  expect(hub.signedOut()).toBe(1);
  expect(hub.phases()).toEqual([]);
});
