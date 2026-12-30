import { describe, expect, test } from "bun:test";

import { applyingStore } from "@/lib/applying";
import { NOTHING_PICKED, pickedAt } from "@/lib/places";
import { hrefOf, parseRoute } from "@/lib/route";

import { livePage } from "./support/live-page";
import { machine } from "./support/machine";
import { step } from "./support/step";

const { show } = livePage(1440);

const FLEET = ["edge-10", "edge-9", "edge-7"].map((name) => machine(name));

const list = (level: string) => {
  const found = document.querySelector<HTMLElement>(
    `.side-list[data-level="${level}"]`
  );

  if (found === null) {
    throw new Error(`the sidebar has no ${level}`);
  }

  return found;
};

const rows = (level: string) =>
  [...list(level).querySelectorAll("a")].map(({ textContent }) => textContent);

const row = (level: string, words: string) =>
  [...list(level).querySelectorAll("a")].find(({ textContent }) =>
    textContent.startsWith(words)
  );

const steps = () =>
  [
    ...document.querySelectorAll<HTMLAnchorElement>(
      'main a:is([aria-label^="Next, "], [aria-label^="Previous, "])'
    ),
  ].map((link) => [link.getAttribute("aria-label"), link.hash]);

describe("a machine's places", () => {
  test("take the areas' place in the sidebar, under the way back to Machines and the machine's name", async () => {
    await show("#/machines/edge-7/logs", FLEET);

    expect(list("areas").inert).toBe(true);
    expect(list("places").inert).toBe(false);
    expect(
      list("places").querySelector("nav")?.getAttribute("aria-label")
    ).toBe("edge-7");
    expect(rows("places")).toEqual([
      "Machines",
      "Overview",
      "Users",
      "Services",
      "Processes",
      "Network",
      "Updates",
      "Logs",
      "Activity",
    ]);
    expect(
      list("places").querySelector("[aria-current=page]")?.textContent
    ).toBe("Logs");
  });

  test("are all in a bar over the page too, for a window with no sidebar", async () => {
    await show("#/machines/edge-7", FLEET);

    expect(
      [...document.querySelectorAll('main nav[aria-label="edge-7"] a')].map(
        ({ textContent }) => textContent
      )
    ).toEqual(rows("places").slice(1));
  });

  test("are not there for a machine the hub does not know, and the way back is", async () => {
    await show("#/machines/edge-404", FLEET);

    expect(rows("places")).toEqual(["Machines"]);
  });

  test("give the areas back, with focus on the row of the list they went to", async () => {
    await show("#/machines/edge-7", FLEET);
    await step(() => {
      row("places", "Machines")?.focus();
    });
    await show("#/machines", FLEET);

    expect(list("places").inert).toBe(true);
    expect(document.activeElement).toBe(row("areas", "Machines") ?? null);
  });

  test("stay as they were left when Settings gives them back", async () => {
    await show("#/machines/edge-7/users", FLEET);
    const places = list("places").querySelector("nav");

    await show("#/settings", FLEET);
    expect(list("settings").inert).toBe(false);
    await show("#/machines/edge-7/users", FLEET);

    expect(list("places").querySelector("nav")).toBe(places);
  });

  test("show how a change on Users goes, which only the machine's page follows", async () => {
    await show("#/machines/edge-7/logs", FLEET);
    await step(() => {
      applyingStore.note("edge-7", "failed");
    });

    expect(row("places", "Users")?.textContent).toBe(
      "Users, the last change failed"
    );

    await show("#/machines", FLEET);

    expect(applyingStore.getState().get("edge-7")).toBeNull();
  });
});

describe("the way from one machine to the next", () => {
  test("goes by name, keeps the place, and goes round at the ends", async () => {
    await show("#/machines/edge-7/logs", FLEET);

    expect(steps()).toEqual([
      ["Previous, edge-10", "#/machines/edge-10/logs"],
      ["Next, edge-9", "#/machines/edge-9/logs"],
    ]);
    expect(document.querySelector(".page-top")?.textContent).toContain("1 / 3");
  });

  test("keeps the focus on the button that was pressed, so it can be pressed again", async () => {
    await show("#/machines/edge-7", FLEET);

    const next = document.querySelector<HTMLElement>(
      '[aria-label="Next, edge-9"]'
    );

    await step(() => {
      next?.focus();
      next?.click();
    });
    await show("#/machines/edge-9", FLEET);

    expect(document.activeElement?.getAttribute("aria-label")).toBe(
      "Next, edge-10"
    );
  });

  test("is not there for the only machine", async () => {
    await show("#/machines/edge-7");

    expect(steps()).toEqual([]);
  });
});

const after = (...addresses: string[]) => {
  let picked = NOTHING_PICKED;

  for (const address of addresses) {
    picked = pickedAt(picked, parseRoute(address));
  }

  return picked;
};

describe("what was last picked", () => {
  test("on a machine is kept while its other places show, and let go on another machine", () => {
    const LOGS = "#/machines/edge-7/logs?unit=ssh.service";
    const USERS = "#/machines/edge-7/users?user=mint";

    expect(hrefOf(parseRoute(LOGS))).toBe(LOGS);
    expect(after(LOGS, USERS, "#/machines/edge-7", "#/look")).toEqual({
      machine: "edge-7",
      unit: "ssh.service",
      user: "mint",
    });
    expect(after(LOGS, "#/machines/edge-9")).toEqual({ machine: "edge-9" });
    expect(after(LOGS, "#/machines/edge-7/logs").unit).toBeUndefined();
  });
});
