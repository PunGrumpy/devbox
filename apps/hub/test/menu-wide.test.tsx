import { describe, expect, test } from "bun:test";

import { livePage } from "./support/live-page";
import { step } from "./support/step";

const { show } = livePage(1200);

describe("the phone menu, in a window wide enough for the sidebar", () => {
  test("holds nothing, so a menu left open on a phone turned sideways lets the page go", async () => {
    await show("#/machines");
    await step(() => {
      document
        .querySelector<HTMLButtonElement>('button[aria-controls="menu"]')
        ?.click();
    });

    expect(document.querySelector("main")?.inert).toBe(false);
    expect(
      document
        .querySelector('button[aria-controls="menu"]')
        ?.getAttribute("aria-expanded")
    ).toBe("false");
  });

  test("leaves the search key to the sidebar's search", async () => {
    await show("#/machines");
    await step(() => {
      document.body.dispatchEvent(
        new KeyboardEvent("keydown", { bubbles: true, key: "/" })
      );
    });

    expect(document.querySelector("main")?.inert).toBe(false);
    expect(
      document.querySelector("#menu")?.contains(document.activeElement)
    ).toBe(false);
  });
});
