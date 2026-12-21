import { beforeEach, describe, expect, test } from "bun:test";

import { livePage, machine, step } from "./support/live-page";

const { show } = livePage(1280);

const press = async (key: string, on: Element = document.body) => {
  await step(() => {
    on.dispatchEvent(
      new KeyboardEvent("keydown", { bubbles: true, cancelable: true, key })
    );
  });
};

beforeEach(() => {
  location.hash = "";
});

describe("G then a key", () => {
  test("opens that page from anywhere on the page", async () => {
    await show("#/");
    await press("g");
    await press("m");

    expect(location.hash).toBe("#/machines");
  });

  test("opens nothing while the keys are typed into a field", async () => {
    await show("#/machines");

    const field = document.querySelector("main input");

    if (field === null) {
      throw new Error("the machine list has no search field");
    }

    await press("g", field);
    await press("a", field);

    expect(location.hash).toBe("");
  });

  test("is named on the link it stands for", async () => {
    await show("#/");

    expect(
      document
        .querySelector('aside a[href="#/agents"]')
        ?.getAttribute("aria-keyshortcuts")
    ).toBe("G A");
  });
});

const shortcuts = () =>
  document.querySelector('aside nav[aria-label="Quick access"]');

describe("Quick access", () => {
  test("folds its machines away and brings them back", async () => {
    await show("#/");

    const fold = shortcuts()?.querySelector("button");

    const reachable = () =>
      shortcuts()?.querySelector("ul")?.closest("[inert]") === null;

    expect(fold?.getAttribute("aria-expanded")).toBe("true");
    expect(reachable()).toBe(true);

    await step(() => {
      fold?.click();
    });

    expect(fold?.getAttribute("aria-expanded")).toBe("false");
    expect(reachable()).toBe(false);

    await step(() => {
      fold?.click();
    });

    expect(reachable()).toBe(true);
  });
});

const key = async (pressed: string) => {
  const on = document.activeElement;

  if (on === null) {
    throw new Error("nothing has focus");
  }

  await press(pressed, on);
};

const peek = () => document.querySelector('aside[aria-label^="Peek at"]');

describe("the machine table", () => {
  const fleet = [machine("build-2"), machine("edge-7"), machine("lab-3")];

  const focusFirst = async () => {
    await show("#/machines", fleet);

    await step(() => {
      document.querySelector<HTMLElement>("table a[data-row]")?.focus();
    });
  };

  test("moves between machines with J and K", async () => {
    await focusFirst();
    await key("j");
    expect(document.activeElement?.textContent).toBe("edge-7");

    await key("k");
    expect(document.activeElement?.textContent).toBe("build-2");
  });

  test("peeks at the machine on Space, follows the row, and closes on Space or Escape", async () => {
    await focusFirst();
    expect(peek()).toBeNull();

    await key(" ");
    expect(peek()?.getAttribute("aria-label")).toBe("Peek at build-2");
    expect(peek()?.textContent).toContain("Nothing needs a look.");

    await key("j");
    expect(peek()?.getAttribute("aria-label")).toBe("Peek at edge-7");

    await key("Escape");
    expect(peek()).toBeNull();

    await key(" ");
    await key(" ");
    expect(peek()).toBeNull();
  });

  test("closes the peek when focus leaves the table", async () => {
    await focusFirst();
    await key(" ");

    await step(() => {
      document.querySelector<HTMLElement>("main input")?.focus();
    });

    expect(peek()).toBeNull();
  });
});
