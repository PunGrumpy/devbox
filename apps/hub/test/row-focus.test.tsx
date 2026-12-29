import { beforeAll, expect, test } from "bun:test";

import { factoryPart } from "@/components/factory-part";

import { livePage } from "./support/live-page";
import { machine } from "./support/machine";
import { settledStep } from "./support/step";
import { thread } from "./support/work";
import type { Thread } from "./support/work";

const { show } = livePage(1280);

beforeAll(factoryPart.ask);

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

test("the keyboard goes with a row to its new place in the list", async () => {
  await poll(thread("1", { status: "waiting" }), thread("2"), thread("3"));
  await focusOn("Work 1,");
  await poll(
    thread("1", { status: "idle" }),
    thread("2", { status: "waiting" }),
    thread("3")
  );

  expect(focused()).toStartWith("Work 1,");
});

test("the keyboard goes to the row in the place of one that is gone, and to the last where it was the last", async () => {
  await poll(thread("1"), thread("2"), thread("3"));
  await focusOn("Work 2,");
  await poll(thread("1"), thread("3"));
  expect(focused()).toStartWith("Work 3,");

  await poll(thread("1"));
  expect(focused()).toStartWith("Work 1,");
});

test("the keyboard stays on a row whose helper comes to wait and gets a row of its own", async () => {
  const lead = thread("1");
  const helper = thread("2", { parent: "1" });

  await poll(lead, helper);
  await press("Work 1,");
  expect(stop("Work 1,")?.getAttribute("aria-expanded")).toBe("true");
  expect(stop("Work 2,")).toBeUndefined();

  await poll(lead, { ...helper, status: "waiting" });
  expect(stop("Work 2,")).toBeDefined();
  expect(focused()).toStartWith("Work 1,");
});

const pieceOf = (title: string) =>
  document.querySelector<HTMLElement>(`[data-piece][aria-label^="${title},"]`);

const pieceInFocus = () => document.activeElement?.getAttribute("aria-label");

test("the keyboard goes with a piece on the floor, and to the one in its place when it is gone", async () => {
  await poll(thread("1"), thread("2"), thread("3"));
  await settledStep(() => {
    pieceOf("Work 2")?.focus();
  });
  await poll(thread("1"), thread("2", { status: "waiting" }), thread("3"));
  expect(pieceInFocus()).toStartWith("Work 2, Waiting for you");

  await poll(thread("1"), thread("3"));
  expect(pieceInFocus()).toStartWith("Work 1,");
});

test("a poll takes the keyboard from nobody who is elsewhere", async () => {
  await poll(thread("1"), thread("2"));
  await focusOn("Work 1,");
  await settledStep(() => {
    document.querySelector<HTMLElement>('main input[type="search"]')?.focus();
  });
  await poll(thread("2"));

  expect(document.activeElement?.tagName).toBe("INPUT");
});
