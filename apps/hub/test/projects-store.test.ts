import { afterAll, describe, expect, test } from "bun:test";

import { GlobalRegistrator } from "@happy-dom/global-registrator";

import { createProjectsStore } from "@/lib/projects-store";

import { project, release } from "./support/projects";

GlobalRegistrator.register({ url: "https://hub.example.com/" });

afterAll(async () => {
  await GlobalRegistrator.unregister();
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

const REST_MS = 5;

const rested = async () => {
  await Bun.sleep(REST_MS * 8);
};

describe("the hub's projects", () => {
  test("are read from the hub, and asked for again after a rest", async () => {
    const hub = inTurn(Response.json(LISTED));
    const store = createProjectsStore(hub.request, { restMs: REST_MS });
    const stop = store.subscribe(heard);

    await rested();
    stop();

    expect(store.getState().phase).toBe("asking");
    expect(hub.asked()).toBeGreaterThan(1);
  });

  test("are absent on a hub without them, which is not asked again", async () => {
    const hub = inTurn(Response.json({ error: "Not here" }, { status: 404 }));
    const store = createProjectsStore(hub.request, { restMs: REST_MS });
    const stop = store.subscribe(heard);

    await rested();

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

  test("take what one machine said of its own project, and no other's", async () => {
    const store = createProjectsStore(inTurn(Response.json(LISTED)).request);
    const { machine, online, ...report } = SHOP;

    const deploying = {
      ...report,
      deployment: { kept: null, live: "1", next: "2" },
      releases: [release("2", { outcome: "deploying" }), release("1")],
    };

    store.heard(SHOP, deploying);
    expect(store.getState().projects).toBeNull();

    await store.refresh();
    store.heard(SHOP, deploying);

    expect(store.getState().projects).toEqual([
      { ...deploying, machine, online },
      project("shop", { machine: "core-4" }),
    ]);
  });

  test("keep what a machine said itself over a list that is behind it", async () => {
    const store = createProjectsStore(inTurn(Response.json(LISTED)).request);
    const { machine: _machine, online: _online, ...report } = SHOP;

    const later = {
      ...report,
      releases: [
        release("2", { askedAt: "2026-12-02T11:00:00Z" }),
        release("1"),
      ],
    };

    await store.refresh();
    store.heard(SHOP, later);
    await store.refresh();

    expect(store.getState().projects?.[0]?.releases).toHaveLength(2);
  });

  test("take the list once it has a deploy the machine had not said", async () => {
    const newer = project("shop", {
      releases: [release("2", { askedAt: "2026-12-02T11:00:00Z" })],
    });

    const store = createProjectsStore(
      inTurn(
        Response.json(LISTED),
        Response.json({ ...LISTED, projects: [newer] })
      ).request
    );

    const { machine: _machine, online: _online, ...report } = SHOP;

    await store.refresh();
    store.heard(SHOP, report);
    await store.refresh();

    expect(store.getState().projects).toEqual([newer]);
  });

  test("leave out one that is gone, though the list still has it", async () => {
    const store = createProjectsStore(inTurn(Response.json(LISTED)).request);

    await store.refresh();
    store.heard(SHOP, null);
    await store.refresh();

    expect(store.getState().projects).toEqual([
      project("shop", { machine: "core-4" }),
    ]);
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
