import { expect, test } from "bun:test";

import type { Rex } from "@/lib/machines";

import { livePage, machine } from "./support/live-page";
import { settledStep } from "./support/step";

const { show } = livePage(1280);

const REX: Rex = {
  dnsName: "edge-7-rex.tail1234.ts.net",
  sessions: [
    {
      id: "s1",
      label: "api refactor",
      programs: [{ app: "codex", name: "codex", status: "working" }],
    },
  ],
  startedAt: "2026-12-02T08:00:00Z",
  version: "0.1.0",
};

const focusOn = async (selector: string, words: string) => {
  const target = [...document.querySelectorAll<HTMLElement>(selector)].find(
    ({ textContent }) => textContent.startsWith(words)
  );

  await settledStep(() => {
    target?.focus();
  });

  expect(document.activeElement).toBe(target ?? null);
};

const focusedId = async () => {
  await settledStep();
  await Bun.sleep(5);

  return document.activeElement?.id;
};

test("the page takes the keyboard from a filter that leaves with the last machine it filters", async () => {
  await show("#/agents", [machine("edge-7", { rex: REX }), machine("edge-9")]);
  await focusOn("main a", "Working");
  await show("#/agents", [machine("edge-9")]);

  expect(await focusedId()).toBe("content");
});

test("the page takes the keyboard from a machine's page when the machine leaves", async () => {
  await show("#/machines/edge-7", [machine("edge-7"), machine("edge-9")]);
  await focusOn("[role=tab]", "Workspace");
  await show("#/machines/edge-7", [machine("edge-9")]);

  expect(document.body.textContent).toContain("No such machine");
  expect(await focusedId()).toBe("content");
});

test("the page takes the keyboard from Try again when the answer takes it away", async () => {
  await show("#/", undefined, undefined, "not-answering");
  await focusOn("button", "Try again");
  await show("#/");

  expect(await focusedId()).toBe("content");
});
