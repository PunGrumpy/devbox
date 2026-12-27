import { afterAll, afterEach, beforeEach, expect, jest, test } from "bun:test";
import { setImmediate as answered } from "node:timers/promises";

import { GlobalRegistrator } from "@happy-dom/global-registrator";

import { createListStore } from "@/lib/list-store";

GlobalRegistrator.register({ url: "https://hub.example.com/" });

const POLL_MS = 1000;

beforeEach(() => {
  jest.useFakeTimers();
});

afterEach(() => {
  jest.useRealTimers();
});

afterAll(async () => {
  await GlobalRegistrator.unregister();
});

const shown = (
  pollMs?: number,
  page: EventTarget & Pick<Document, "hidden"> = document
) => {
  let asked = 0;
  let answer = Promise.resolve();

  const store = createListStore(
    async () => {
      asked += 1;
      await answer;

      return { ok: true, value: "read" } as const;
    },
    () => {
      asked = -1;
    },
    { pollMs, page: () => page }
  );

  const stop = store.subscribe(() => {
    answer = Promise.resolve();
  });

  return {
    stop,
    asked: () => asked,
    answerWith: (next: Promise<void>) => {
      answer = next;
    },
    poll: async () => {
      jest.advanceTimersByTime(POLL_MS);
      await answered();
    },
    catchUp: store.catchUp,
    waitWhile: store.waitWhile,
  };
};

const lookAgain = () => document.dispatchEvent(new Event("visibilitychange"));

test("asks again while it is shown and when the page comes back into view, and never after", async () => {
  const list = shown(POLL_MS);

  await answered();
  await list.poll();
  expect(list.asked()).toBe(2);

  lookAgain();
  await answered();
  expect(list.asked()).toBe(3);

  list.stop();
  expect(jest.getTimerCount()).toBe(0);
  lookAgain();
  await list.poll();
  expect(list.asked()).toBe(3);
});

test("asks nothing while the page is hidden", async () => {
  const page = Object.assign(new EventTarget(), { hidden: true });
  const list = shown(POLL_MS, page);

  await answered();
  await list.poll();
  page.dispatchEvent(new Event("visibilitychange"));
  await answered();
  expect(list.asked()).toBe(1);

  page.hidden = false;
  page.dispatchEvent(new Event("visibilitychange"));
  await answered();
  expect(list.asked()).toBe(2);
  list.stop();
});

test("waits by itself while it is in use, and catches up once", async () => {
  const list = shown(POLL_MS);
  let inUse = true;
  const end = list.waitWhile((by) => inUse && by === "poll");

  await answered();
  await list.poll();
  list.catchUp();
  expect(list.asked()).toBe(1);

  lookAgain();
  await answered();
  expect(list.asked()).toBe(2);

  await list.poll();
  inUse = false;
  list.catchUp();
  list.catchUp();
  await answered();
  expect(list.asked()).toBe(3);

  inUse = true;
  end();
  await list.poll();
  expect(list.asked()).toBe(4);
  list.stop();
});

test("leaves out an answer that a newer one overtook", async () => {
  const answers = ["old", "new"].map((value) => ({
    ...Promise.withResolvers<undefined>(),
    value,
  }));

  let asked = 0;

  const list = createListStore(
    async () => {
      const answer = answers[asked];
      asked += 1;
      await answer?.promise;

      return { ok: true, value: answer?.value } as const;
    },
    () => {
      asked = -1;
    }
  );

  const stop = list.subscribe(() => {
    asked += 0;
  });

  const newer = list.refresh();
  answers[1]?.resolve(undefined);
  await newer;
  answers[0]?.resolve(undefined);
  await answered();
  expect(list.getState().rows).toBe("new");
  stop();
});

test("asks once when nothing said how often", async () => {
  const list = shown();

  lookAgain();
  await list.poll();
  expect(list.asked()).toBe(1);
  list.stop();
});

test("a poll waits for the request under way, so a change is read before it", async () => {
  const slow = Promise.withResolvers<undefined>();
  const list = shown(POLL_MS);

  await answered();
  list.answerWith(slow.promise);
  await list.poll();
  await list.poll();
  expect(list.asked()).toBe(2);

  slow.resolve(undefined);
  await answered();
  await list.poll();
  expect(list.asked()).toBe(3);
  list.stop();
});
