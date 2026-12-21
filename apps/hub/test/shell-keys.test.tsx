import { beforeEach, describe, expect, test } from "bun:test";

import { livePage, step } from "./support/live-page";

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
    const list = shortcuts()?.querySelector("ul");

    expect(fold?.getAttribute("aria-expanded")).toBe("true");
    expect(list?.hidden).toBe(false);

    await step(() => {
      fold?.click();
    });

    expect(fold?.getAttribute("aria-expanded")).toBe("false");
    expect(list?.hidden).toBe(true);

    await step(() => {
      fold?.click();
    });

    expect(list?.hidden).toBe(false);
  });
});
