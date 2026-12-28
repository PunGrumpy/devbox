import { expect, test } from "bun:test";

import type { Machine } from "@/lib/machines";

import { livePage } from "./support/live-page";
import { machine } from "./support/machine";
import { settledStep } from "./support/step";

const { show } = livePage(1280);

type Sent<Whole> = Whole extends undefined ? never : Whole;

type Thread = Sent<Machine["t3Work"]>["threads"][number];

const thread = (id: string, over: Partial<Thread> = {}) =>
  ({
    account: null,
    id,
    model: null,
    parent: null,
    project: "devbox",
    pullRequest: null,
    status: "running",
    title: `Work ${id}`,
    updatedAt: "2026-12-02T09:00:00Z",
    ...over,
  }) satisfies Thread;

const poll = async (...threads: readonly Thread[]) => {
  await show("#/agents", [
    machine("edge-7", {
      t3Work: { counts: {}, more: 0, threads: [...threads], unread: null },
    }),
  ]);
  await settledStep();
};

const stop = (words: string) =>
  [...document.querySelectorAll<HTMLElement>("main a, main button")].find(
    ({ textContent }) => textContent.startsWith(words)
  );

const focused = () => document.activeElement?.textContent;

const focusOn = async (words: string) => {
  await settledStep(() => {
    stop(words)?.focus();
  });
  expect(focused()).toStartWith(words);
};

const press = async (words: string) => {
  await focusOn(words);
  await settledStep(() => {
    stop(words)?.click();
  });
};

test("the keyboard goes with a row to its new group", async () => {
  await poll(thread("1", { status: "waiting" }), thread("2"), thread("3"));
  await focusOn("Work 1");
  await poll(thread("1"), thread("2"), thread("3"));

  expect(focused()).toBe("Work 1");
});

test("the keyboard goes to the row in the place of one that is gone, and to the last where it was the last", async () => {
  await poll(thread("1"), thread("2"), thread("3"));
  await focusOn("Work 2");
  await poll(thread("1"), thread("3"));
  expect(focused()).toBe("Work 3");

  await poll(thread("1"));
  expect(focused()).toBe("Work 1");
});

test("the keyboard stays on the row whose last helper is gone, and goes with a helper that comes to wait", async () => {
  const lead = thread("1");
  const helper = thread("2", { parent: "1" });

  await poll(lead, helper);
  await press("1 helper");
  expect(stop("1 helper")?.getAttribute("aria-expanded")).toBe("true");
  await focusOn("Work 2");
  await poll(lead, { ...helper, status: "waiting" });
  expect(focused()).toBe("Work 2");

  await poll(lead, helper);
  await focusOn("1 helper");
  await poll(lead);
  expect(focused()).toBe("Work 1");
});

test("a tab that goes with its last agent gives the keyboard to the one in its place", async () => {
  await poll(thread("1"), thread("2", { status: "failed" }));
  await focusOn("Failed");
  await poll(thread("1"), thread("2"));

  expect(focused()).toStartWith("Working");
});

test("a poll takes the keyboard from nobody who is elsewhere", async () => {
  await poll(thread("1"), thread("2"));
  await focusOn("Work 1");
  await settledStep(() => {
    document.querySelector<HTMLElement>('main input[type="search"]')?.focus();
  });
  await poll(thread("2"));

  expect(document.activeElement?.tagName).toBe("INPUT");
});
