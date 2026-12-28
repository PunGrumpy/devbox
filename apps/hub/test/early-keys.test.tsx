import { describe, expect, test } from "bun:test";

import { livePage } from "./support/live-page";
import { step } from "./support/step";

const { load, show } = livePage(1280);

const press = async (key: string, init: KeyboardEventInit = {}) => {
  const event = new KeyboardEvent("keydown", {
    bubbles: true,
    cancelable: true,
    key,
    ...init,
  });

  await step(() => {
    document.body.dispatchEvent(event);
  });

  return event;
};

const search = () =>
  document.querySelector<HTMLDialogElement>(
    'dialog[aria-label="Search the hub"]'
  )?.open;

const menu = () =>
  document
    .querySelector('button[aria-haspopup="menu"][aria-expanded="true"]')
    ?.textContent?.trim() ?? null;

describe("a key pressed while the page still loads", () => {
  test.each([
    ["Ctrl K", "k", { ctrlKey: true }],
    ["Cmd K", "k", { metaKey: true }],
    ["/", "/", {}],
  ])("%s opens search once the page is there", async (_, key, init) => {
    await load();
    const event = await press(key, init);
    expect(event.defaultPrevented).toBe(true);
    await show("#/machines");

    expect(search()).toBe(true);
  });

  test("C opens the New menu once the page is there", async () => {
    await load();
    await press("c");
    await show("#/machines");

    expect(menu()).toBe("New");
  });

  test("opens nothing for a key that leads nowhere, nor a second time", async () => {
    await load();
    await press("x");
    await show("#/machines");

    expect(search()).toBe(false);
    expect(menu()).toBeNull();
  });
});
