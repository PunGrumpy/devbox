import { afterAll, afterEach, describe, expect, jest, test } from "bun:test";
import { setImmediate as settled } from "node:timers/promises";

import { GlobalRegistrator } from "@happy-dom/global-registrator";

import { hasRelease } from "@/lib/projects";
import { createProjectsStore } from "@/lib/projects-store";

import { project, release } from "./support/projects";

GlobalRegistrator.register({ url: "https://hub.example.com/" });

afterAll(async () => {
  await GlobalRegistrator.unregister();
});

afterEach(() => {
  jest.useRealTimers();
});

let changes = 0;

const heard = () => {
  changes += 1;
};

const SHOP = project("shop");

const LISTED = {
  generatedAt: "2026-12-02T10:00:00Z",
  projects: [SHOP, project("shop", { machine: "core-4" })],
};

const inTurn = (...answers: readonly Response[]) => {
  let asked = 0;

  return {
    asked: () => asked,
    request: async () => {
      const answer = answers[Math.min(asked, answers.length - 1)];

      asked += 1;
      await Promise.resolve();

      return answer?.clone() ?? Response.error();
    },
  };
};

const REST_MS = 15_000;

const pass = async (ms: number) => {
  jest.advanceTimersByTime(ms);
  await settled();
};

describe("the hub's projects", () => {
  test("are read from the hub, and asked for again after a rest", async () => {
    jest.useFakeTimers();

    const hub = inTurn(Response.json(LISTED));
    const store = createProjectsStore(hub.request);
    const stop = store.subscribe(heard);

    await settled();
    await pass(REST_MS - 1);
    expect(hub.asked()).toBe(1);

    await pass(1);
    expect(hub.asked()).toBe(2);
    stop();

    expect(store.getState().phase).toBe("asking");
  });

  test("are absent on a hub without them, which is not asked again", async () => {
    jest.useFakeTimers();

    const hub = inTurn(Response.json({ error: "Not here" }, { status: 404 }));
    const store = createProjectsStore(hub.request);
    const stop = store.subscribe(heard);

    await settled();
    await pass(REST_MS);

    expect(store.getState()).toEqual({ phase: "absent", projects: null });
    expect(hub.asked()).toBe(1);
    expect(changes).toBeGreaterThan(0);

    stop();
  });

  test.each([
    ["an error", Response.json({ error: "No" }, { status: 500 })],
    ["an answer of another shape", Response.json({ projects: "none" })],
    ["an answer that is not JSON", new Response("<html>")],
  ])("keep what was read last after %s", async (_, answer) => {
    const hub = inTurn(Response.json(LISTED), answer);
    const store = createProjectsStore(hub.request);

    await store.refresh();
    expect(store.getState()).toEqual({
      phase: "ready",
      projects: LISTED.projects,
    });

    await store.refresh();
    expect(store.getState()).toEqual({
      phase: "failed",
      projects: LISTED.projects,
    });
  });

  test("are asked for until they show what a machine was asked for", async () => {
    const deploying = project("shop", {
      deployment: { kept: null, live: "1", next: "2" },
      releases: [release("2", { outcome: "deploying" }), release("1")],
    });

    const hub = inTurn(
      Response.json(LISTED),
      Response.json(LISTED),
      Response.json({ ...LISTED, projects: [deploying] })
    );

    const store = createProjectsStore(hub.request, { untilMs: 1 });

    expect(await store.until(hasRelease(SHOP, "2"))).toBe(true);
    expect(hub.asked()).toBe(3);
    expect(store.getState().projects).toEqual([deploying]);
  });

  test("are asked for no more once nobody looks at them", async () => {
    jest.useFakeTimers();

    const hub = inTurn(Response.json(LISTED));
    const store = createProjectsStore(hub.request);
    const stop = store.subscribe(heard);
    const shown = store.until(hasRelease(SHOP, "2"));

    await store.refresh();
    stop();
    await pass(REST_MS);

    expect(await shown).toBe(false);
    expect(hub.asked()).toBe(3);
  });

  test("are asked for no more once the session is over", async () => {
    jest.useFakeTimers();

    const hub = inTurn(
      Response.json(LISTED),
      Response.json({ error: "Sign in" }, { status: 401 })
    );

    const store = createProjectsStore(hub.request, { onSignedOut: heard });
    const stop = store.subscribe(heard);

    await settled();
    await store.refresh();
    await pass(REST_MS);
    stop();

    expect(hub.asked()).toBe(2);
  });

  test("are not asked for without end when they never do", async () => {
    const hub = inTurn(Response.json(LISTED));
    const store = createProjectsStore(hub.request, { untilMs: 1 });

    expect(await store.until(hasRelease(SHOP, "2"))).toBe(false);
    expect(hub.asked()).toBe(10);
  });

  test("are forgotten when the hub says the session is over", async () => {
    const hub = inTurn(
      Response.json(LISTED),
      Response.json({ error: "Sign in" }, { status: 401 })
    );

    let signedOut = 0;

    const store = createProjectsStore(hub.request, {
      onSignedOut: () => {
        signedOut += 1;
      },
    });

    await store.refresh();
    await store.refresh();

    expect(signedOut).toBe(1);
    expect(store.getState()).toEqual({ phase: "asking", projects: null });
  });
});
