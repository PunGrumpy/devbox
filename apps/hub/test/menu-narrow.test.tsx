import { expect, test } from "bun:test";

import { livePage } from "./support/live-page";
import { step } from "./support/step";

const { show } = livePage(390);

const press = async (key: string, held: KeyboardEventInit = {}) => {
  await step(() => {
    document.activeElement?.dispatchEvent(
      new KeyboardEvent("keydown", { ...held, bubbles: true, key })
    );
  });
};

test("the phone menu gives the keyboard to its button when what had it before is gone", async () => {
  await show("#/machines");

  const item = document.createElement("div");

  item.tabIndex = -1;
  document.body.append(item);
  await step(() => {
    item.focus();
  });
  await press("/");

  expect(
    document.querySelector("#menu")?.contains(document.activeElement)
  ).toBe(true);

  item.remove();
  await press("Escape");

  expect(document.activeElement?.getAttribute("aria-label")).toBe("Open menu");
});

test("the phone menu stays shut behind a dialog, which it would take the keyboard from", async () => {
  await show("#/machines");

  const dialog = document.createElement("dialog");
  const field = document.createElement("textarea");

  dialog.append(field);
  document.querySelector("main")?.append(dialog);
  dialog.showModal();
  field.focus();
  await press("k", { ctrlKey: true });

  expect(document.activeElement).toBe(field);
  expect(document.querySelector("main")?.inert).toBe(false);
});
