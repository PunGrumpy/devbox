import { afterAll, afterEach, describe, expect, jest, test } from "bun:test";
import { setImmediate as settled } from "node:timers/promises";

import { GlobalRegistrator } from "@happy-dom/global-registrator";

import { isDatabaseMoving } from "@/lib/databases";
import type { Database } from "@/lib/machines";
import { createHubStore } from "@/lib/store";

import { database, databaseMachine, goingAt } from "./support/databases";

GlobalRegistrator.register({ url: "https://hub.example.com/" });

afterAll(async () => {
  await GlobalRegistrator.unregister();
});

afterEach(() => {
  jest.useRealTimers();
});

const MOVING_MS = 5;

const rested = async () => {
  await Bun.sleep(MOVING_MS * 12);
};

const hubShowing = (...shown: readonly Partial<Database>[]) => {
  let asked = 0;

  return {
    asked: () => asked,
    request: async () => {
      const over = shown[Math.min(asked, shown.length - 1)];

      asked += 1;
      await Promise.resolve();

      return Response.json({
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
        latest: { t3: null },
        looping: {},
        machines: [databaseMachine("edge-7", [database("shop-db", over)])],
        tailscale: true,
      });
    },
  };
};

const GOING = { last: goingAt("pull") };

describe("the hub's machines", () => {
  test("are asked for again soon while a database is on its way, and rest once it is up", async () => {
    const hub = hubShowing(GOING, GOING, {});
    const store = createHubStore(hub.request, { movingMs: MOVING_MS });
    const leave = store.subscribe(() => {});

    await rested();
    leave();

    expect(hub.asked()).toBe(3);
  });

  test("are not asked for again once nobody looks", async () => {
    const hub = hubShowing(GOING);
    const store = createHubStore(hub.request, { movingMs: MOVING_MS });
    const leave = store.subscribe(() => {});

    await settled();
    leave();

    const asked = hub.asked();

    await rested();
    expect(hub.asked()).toBe(asked);
  });

  test("are asked for less and less often while the hub does not answer, whatever a database does", async () => {
    jest.useFakeTimers();

    const hub = hubShowing(GOING);
    let down = false;
    let asked = 0;

    const store = createHubStore(async () => {
      asked += 1;

      return down ? Response.error() : await hub.request();
    });

    const pass: (seconds: number) => Promise<null> = async (seconds) => {
      if (seconds === 0) {
        return null;
      }

      jest.advanceTimersByTime(1000);
      await settled();

      return await pass(seconds - 1);
    };

    const askedInAMinute = async () => {
      asked = 0;
      await pass(60);

      return asked;
    };

    const leave = store.subscribe(() => {});

    await settled();
    down = true;
    await store.refreshAfterChange();
    expect(await askedInAMinute()).toBeLessThan(9);

    down = false;
    await store.refreshAfterChange();
    expect(await askedInAMinute()).toBeGreaterThan(25);
    leave();
  });

  test("are asked until they show something, or a few times", async () => {
    const hub = hubShowing({}, {}, GOING);
    const store = createHubStore(hub.request, { untilMs: 1 });

    expect(await store.until(isDatabaseMoving)).toBe(true);
    expect(hub.asked()).toBe(3);

    expect(await store.until(() => false, 2)).toBe(false);
    expect(hub.asked()).toBe(5);
  });
});
