import { expect, test } from "bun:test";

import { livePage } from "./support/live-page";
import { machine } from "./support/machine";

const { show } = livePage(1440);

const panel = () => {
  const found = document.querySelector<HTMLElement>(
    'section[role="tabpanel"]:not([hidden])'
  );

  if (found === null) {
    throw new Error("no tab panel shows");
  }

  return found;
};

const runs = [
  {
    endedAt: "2026-12-02T09:48:00Z",
    id: "20261202T094600000Z-aaa",
    startedAt: "2026-12-02T09:46:00Z",
    status: "ok",
    tail: ["Done"],
    what: "apply",
  },
];

test("Tab goes from a machine's tabs to the first control under them, with no stop on the panel around it", async () => {
  await show("#/machines/edge-7/activity", [machine("edge-7", { runs })]);

  expect(panel().querySelector("button")).not.toBeNull();
  expect(panel().tabIndex).toBe(-1);
});

test("a panel with nothing in it to press is a stop itself, until it has something", async () => {
  await show("#/machines/edge-7/activity");

  expect(panel().querySelector("a, button, input")).toBeNull();
  expect(panel().tabIndex).toBe(0);

  await show("#/machines/edge-7/activity", [machine("edge-7", { runs })]);

  expect(panel().tabIndex).toBe(-1);
});

test("a panel that has the keyboard keeps it when something to press arrives", async () => {
  await show("#/machines/edge-7/activity");
  panel().focus();
  expect(document.activeElement).toBe(panel());

  await show("#/machines/edge-7/activity", [machine("edge-7", { runs })]);

  expect(panel().hasAttribute("tabindex")).toBe(true);
  expect(document.activeElement).toBe(panel());
});
