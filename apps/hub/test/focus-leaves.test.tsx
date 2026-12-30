import { expect, test } from "bun:test";

import { factoryPart } from "@/components/factory-part";
import type { Rex } from "@/lib/machines";

import { loseFocus } from "./support/focus";
import { livePage } from "./support/live-page";
import { machine } from "./support/machine";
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
  await Bun.sleep(150);

  return document.activeElement?.id;
};

test("the page takes the keyboard from a filter that leaves with the last machine it filters", async () => {
  await factoryPart.ask();
  await show("#/agents?machine=edge-7", [
    machine("edge-7", { rex: REX }),
    machine("edge-9"),
  ]);
  await focusOn(".factory-chips a", "edge-7");
  await show("#/agents?machine=edge-7", [machine("edge-9")]);

  expect(await focusedId()).toBe("content");
});

test("the page takes the keyboard from a machine's page when the machine leaves", async () => {
  await show("#/machines/edge-7", [machine("edge-7"), machine("edge-9")]);
  await focusOn(".page-top a", "Users");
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

test("the page takes the keyboard from what another place hides", async () => {
  await show("#/machines/edge-7");

  const panel = document.querySelector("main section[id^=place-]");
  const link = document.createElement("a");

  link.href = "#/machines";
  link.textContent = "View the log";
  panel?.append(link);
  await focusOn("main a", "View the log");
  await settledStep(() => {
    panel?.setAttribute("hidden", "");
    loseFocus();
  });

  expect(await focusedId()).toBe("content");
});

test("the page takes the keyboard from a menu that stood outside it", async () => {
  await show("#/");

  const popup = document.createElement("div");

  const choice = document.createElement("button");

  choice.textContent = "New project";
  popup.append(choice);
  document.body.append(popup);
  await focusOn("button", "New project");
  await settledStep(() => {
    popup.remove();
  });

  expect(await focusedId()).toBe("content");
});

test("an open dialog takes the keyboard from a row of it that leaves, since the page under it cannot", async () => {
  await show("#/");

  const dialog = document.createElement("dialog");
  const row = document.createElement("button");

  dialog.tabIndex = -1;
  row.textContent = "edge-9";
  dialog.append(row);
  document.body.append(dialog);
  dialog.showModal();
  await focusOn("dialog button", "edge-9");
  await settledStep(() => {
    row.remove();
  });
  await focusedId();

  const isHeld = document.activeElement === dialog;

  dialog.remove();

  expect(isHeld).toBe(true);
  expect(
    document.querySelector("dialog.search")?.getAttribute("tabindex")
  ).toBe("-1");
});

test("the page takes the keyboard from Search when it closes and what had it before is gone", async () => {
  await show("#/machines", [machine("edge-7"), machine("edge-9")]);
  await focusOn("main a", "edge-9");

  const search = document.querySelector<HTMLDialogElement>("dialog.search");

  await settledStep(() => {
    document.activeElement?.dispatchEvent(
      new KeyboardEvent("keydown", { bubbles: true, ctrlKey: true, key: "k" })
    );
  });

  expect(search?.open).toBe(true);

  await settledStep(() => {
    search?.querySelector("input")?.focus();
  });
  await show("#/machines", [machine("edge-7")]);
  await settledStep(() => {
    search?.dispatchEvent(new Event("cancel", { cancelable: true }));
  });

  expect(search?.open).toBe(false);
  expect(await focusedId()).toBe("content");
});
