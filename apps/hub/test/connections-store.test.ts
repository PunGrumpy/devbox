import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  jest,
  test,
} from "bun:test";
import { setImmediate as answered } from "node:timers/promises";

import { GlobalRegistrator } from "@happy-dom/global-registrator";

import { createConnectionsStore } from "@/lib/connections-store";

import { connection, holder, telling, v4 } from "./support/connections";

const ADDRESS = v4(203, 0, 113, 77);
const MINUTE = 60_000;

const TOLD = telling([
  connection("out", holder("process", "curl"), { address: ADDRESS }, 443),
]);

const EDGE = "/api/machines/edge-7/connections";
const LAB = "/api/machines/lab-1/connections";

beforeAll(() => {
  GlobalRegistrator.register({ url: "https://hub.example.com/#/topology" });
});

afterAll(async () => {
  await GlobalRegistrator.unregister();
});

beforeEach(() => {
  jest.useFakeTimers();
});

afterEach(() => {
  jest.useRealTimers();
});

const later = async (ms = 0) => {
  jest.advanceTimersByTime(ms);
  await answered();
  await answered();
};

const says = () => Response.json(TOLD);

const refuses = (status: number, error: string) =>
  Response.json({ error }, { status });

const opened = (answer: () => Response | Promise<Response> = says) => {
  const asked: string[] = [];
  let outs = 0;

  const store = createConnectionsStore(
    async (input) => {
      asked.push(input);

      return await answer();
    },
    {
      onSignedOut: () => {
        outs += 1;
      },
    }
  );

  store.keepFor("4242");

  return { outs: () => outs, asked, store };
};

describe("what machines talk to", () => {
  test("is asked of each one followed, and again each minute", async () => {
    const { asked, store } = opened();
    const stop = store.follow(["edge-7", "lab-1"]);

    await later();

    expect(asked).toEqual([EDGE, LAB]);
    expect(store.getAnswers().get("lab-1")).toEqual({ told: TOLD, why: null });

    await later(MINUTE - 1);
    expect(asked).toHaveLength(2);

    await later(MINUTE);
    expect(asked).toEqual([EDGE, LAB, EDGE, LAB]);

    stop();
    await later(5 * MINUTE);
    expect(asked).toHaveLength(4);
  });

  test("is not asked again within the minute by who leaves and comes back", async () => {
    const { asked, store } = opened();

    for (const name of ["edge-7", "lab-1", "edge-7", "lab-1"]) {
      store.follow([name])();
    }

    await later();

    const stop = store.follow(["edge-7"]);

    await later(MINUTE / 2);
    expect(asked).toEqual([EDGE, LAB]);

    await later(MINUTE / 2);
    stop();
    expect(asked).toEqual([EDGE, LAB, EDGE]);
  });

  test("is not asked while an answer is still to come", async () => {
    const { promise, resolve } = Promise.withResolvers<Response>();
    const { asked, store } = opened(async () => await promise);
    const stop = store.follow(["edge-7"]);

    await later(3 * MINUTE);
    expect(asked).toEqual([EDGE]);

    resolve(says());
    await later();
    stop();
    expect(store.getAnswers().size).toBe(1);
  });

  test("is asked by no page that nobody sees, and at once when it is seen again", async () => {
    const { asked, store } = opened();

    const page = Object.assign(new EventTarget(), { hidden: true });
    const stop = store.follow(["edge-7"], page);

    await later(5 * MINUTE);
    expect(asked).toEqual([]);

    page.hidden = false;
    page.dispatchEvent(new Event("visibilitychange"));
    await later();
    stop();
    expect(asked).toEqual([EDGE]);
  });

  test("stays as it was told last where a later ask is refused, with the reason", async () => {
    let answer = says;
    const { store } = opened(() => answer());
    const stop = store.follow(["edge-7"]);

    await later();
    answer = () => refuses(504, "edge-7 did not answer in time.");
    await later(MINUTE);

    expect(store.getAnswers().get("edge-7")).toEqual({
      told: TOLD,
      why: "edge-7 did not answer in time.",
    });

    answer = says;
    await later(MINUTE);
    stop();
    expect(store.getAnswers().get("edge-7")).toEqual({ told: TOLD, why: null });
  });

  test("is unknown where the answer is none the page can read", async () => {
    const { store } = opened(() => Response.json({ connections: "none" }));
    const stop = store.follow(["edge-7"]);

    await later();
    stop();

    expect(store.getAnswers().get("edge-7")?.told).toBeNull();
    expect(store.getAnswers().get("edge-7")?.why).toBeString();
  });
});

describe("whose it is", () => {
  test("goes when somebody else signs in, who is then asked for at once", async () => {
    const { asked, store } = opened();
    const stop = store.follow(["edge-7"]);

    await later();
    store.keepFor("4242");
    expect(store.getAnswers().size).toBe(1);

    store.keepFor("77");
    expect(store.getAnswers().size).toBe(0);

    await later();
    stop();
    expect(asked).toEqual([EDGE, EDGE]);
    expect(store.getAnswers().size).toBe(1);
  });

  test("stays, and is asked once, when it becomes known who reads", async () => {
    const { asked, store } = opened();

    store.forget();

    const stop = store.follow(["edge-7"]);

    await later();
    store.keepFor("4242");
    await later();
    stop();

    expect(asked).toEqual([EDGE]);
    expect(store.getAnswers().size).toBe(1);
  });

  test("goes with who signs out, and an answer on its way does not bring it back", async () => {
    const { promise, resolve } = Promise.withResolvers<Response>();
    const { asked, store } = opened(async () => await promise);

    store.follow(["edge-7"])();
    store.forget();
    resolve(says());
    await later();

    expect(asked).toEqual([EDGE]);
    expect(store.getAnswers().size).toBe(0);
  });

  test("goes when the hub says that nobody is signed in", async () => {
    let answer = says;
    const { outs, store } = opened(() => answer());
    const stop = store.follow(["edge-7"]);

    await later();
    answer = () => refuses(401, "Sign in first.");
    await later(MINUTE);
    stop();

    expect(outs()).toBe(1);
    expect(store.getAnswers().size).toBe(0);
  });

  test("is in no storage and not in the address", async () => {
    const { store } = opened();

    store.follow(["edge-7"])();
    await later();

    expect(JSON.stringify([...store.getAnswers()])).toContain(ADDRESS);
    expect(
      JSON.stringify([
        Object.entries(localStorage),
        Object.entries(sessionStorage),
        location.href,
        document.cookie,
      ])
    ).not.toContain(ADDRESS);
  });
});
