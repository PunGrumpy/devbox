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

const shown = (pollMs?: number) => {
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
    { pollMs }
  );

  const stop = store.subscribe(() => {
    answer = Promise.resolve();
  });

  return {
    asked: () => asked,
    answerWith: (next: Promise<void>) => {
      answer = next;
    },
    poll: async () => {
      jest.advanceTimersByTime(POLL_MS);
      await answered();
    },
    stop,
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
