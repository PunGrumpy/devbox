import { afterEach, expect, jest, test } from "bun:test";

import { livePage } from "./support/live-page";
import { machine } from "./support/machine";
import { settledStep } from "./support/step";

const { show } = livePage(1280, 900);

const ANSWERED = Date.parse("2026-12-02T10:00:00Z");
const CHECKED = /Checked \d+[smh] ago/u;

const saidOf = (selector: string) =>
  CHECKED.exec(document.querySelector(selector)?.textContent ?? "")?.[0];

const said = () => ({
  bar: saidOf("main"),
  foot: saidOf("#menu"),
  head: document
    .querySelector(".side button[aria-description]")
    ?.getAttribute("aria-description"),
});

const everywhere = (text: string) => ({ bar: text, foot: text, head: text });

afterEach(() => {
  jest.useRealTimers();
});

test("the seconds since the last answer count on, and nothing else of the page renders for them", async () => {
  jest.useFakeTimers();
  jest.setSystemTime(ANSWERED + 2000);

  let reads = 0;

  const counted = Object.defineProperty(machine("edge-7"), "vitals", {
    enumerable: true,
    get: () => {
      reads += 1;

      return null;
    },
  });

  await show("#/machines/edge-7", [counted]);

  const before = reads;

  expect(before).toBeGreaterThan(0);
  expect(said()).toEqual(everywhere("Checked 2s ago"));

  await settledStep(() => {
    jest.advanceTimersByTime(1000);
  });

  expect(said()).toEqual(everywhere("Checked 3s ago"));
  expect(reads).toBe(before);
});
