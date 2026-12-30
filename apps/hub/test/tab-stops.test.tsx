import { expect, test } from "bun:test";

import type { ReactNode } from "react";

import { TabPanel } from "@/components/page-tabs";

import { livePage } from "./support/live-page";
import { machine } from "./support/machine";
import { step } from "./support/step";

const { show } = livePage(1440);

const { createRoot } = await import("react-dom/client");

const panel = () => {
  const found = document.querySelector<HTMLElement>("section:not([hidden])");

  if (found === null) {
    throw new Error("no panel shows");
  }

  return found;
};

const panelOf = () => {
  const host = document.createElement("div");

  document.body.append(host);

  const root = createRoot(host);

  return async (inside: ReactNode) => {
    await step(() => {
      root.render(
        <TabPanel base="setup" current="files" tab="files">
          {inside}
        </TabPanel>
      );
    });
  };
};

test("Tab goes from a machine's places to the first control under them, with no stop on what is around it", async () => {
  await show("#/machines/edge-7/activity", [machine("edge-7")]);

  expect(document.querySelector<HTMLElement>("#place-activity")?.tabIndex).toBe(
    -1
  );
});

test("a panel with nothing in it to press is a stop itself, until it has something", async () => {
  const draw = panelOf();

  await draw(<p>Nothing yet</p>);
  expect(panel().tabIndex).toBe(0);

  await draw(<button type="button">Open</button>);
  await step(() => {});
  expect(panel().tabIndex).toBe(-1);
});

test("a panel that has the keyboard keeps it when something to press arrives", async () => {
  const draw = panelOf();

  await draw(<p>Nothing yet</p>);
  panel().focus();
  await draw(<button type="button">Open</button>);

  expect(panel().hasAttribute("tabindex")).toBe(true);
  expect(document.activeElement).toBe(panel());
});
