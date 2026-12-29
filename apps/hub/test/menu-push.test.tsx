import { describe, expect, test } from "bun:test";

import { livePage } from "./support/live-page";
import { settle, step } from "./support/step";

await import("@/lib/push");

const { show } = livePage(390);

const WIDTH = 390;
const FRAME_MS = 16;
const RESTS_MS = 200;

const panel = () => {
  const found = document.querySelector<HTMLElement>("#menu");

  if (found === null) {
    throw new Error("the page has no menu");
  }

  return found;
};

type Kind = "pointercancel" | "pointerdown" | "pointermove" | "pointerup";

let now = 0;

const touch = async (
  kind: Kind,
  clientX: number,
  { clientY = 400, pointerId = 1, pointerType = "touch" } = {}
) => {
  const event = new PointerEvent(kind, {
    clientX,
    clientY,
    pointerId,
    pointerType,
    bubbles: true,
  });

  now += FRAME_MS;
  Object.defineProperty(event, "timeStamp", { value: now });

  await step(() => {
    document.querySelector("#menu a")?.dispatchEvent(event);
  });
};

const openMenu = async () => {
  Object.defineProperty(navigator, "maxTouchPoints", {
    configurable: true,
    value: 5,
  });
  await show("#/");
  Object.defineProperties(panel(), {
    offsetWidth: { configurable: true, value: WIDTH },
    setPointerCapture: { configurable: true, value: () => null },
  });
  await step(() => {
    document
      .querySelector<HTMLElement>('button[aria-controls="menu"]')
      ?.click();
  });
  await settle();
};

const standing = () => [
  panel().dataset.open === undefined ? "shut" : "open",
  panel().style.translate,
];

describe("a finger that pushes the phone's menu", () => {
  test("takes it along, and shuts it once it has gone past a quarter of the window", async () => {
    await openMenu();
    await touch("pointerdown", 100);
    await touch("pointermove", 110);
    await touch("pointermove", 170);

    expect(standing()).toEqual(["open", "60px"]);

    await touch("pointermove", 230);
    now += RESTS_MS;
    await touch("pointerup", 230);

    expect(standing()).toEqual(["shut", ""]);
  });

  test("shuts it with a flick, and lets it back when it went too short a way", async () => {
    await openMenu();
    await touch("pointerdown", 100);
    await touch("pointermove", 110);
    await touch("pointermove", 170);
    now += RESTS_MS;
    await touch("pointerup", 170);

    expect(standing()).toEqual(["open", ""]);

    await touch("pointerdown", 100);
    await touch("pointermove", 115);
    await touch("pointermove", 130);
    await touch("pointermove", 145);
    await touch("pointerup", 145);

    expect(standing()).toEqual(["shut", ""]);
  });

  test("moves it by itself: neither a second finger nor a mouse does", async () => {
    await openMenu();
    await touch("pointerdown", 100);
    await touch("pointermove", 110);
    await touch("pointermove", 170);
    await touch("pointerdown", 300, { pointerId: 2 });
    await touch("pointermove", 380, { pointerId: 2 });
    await touch("pointerup", 380, { pointerId: 2 });

    expect(standing()).toEqual(["open", "60px"]);

    await touch("pointercancel", 170);

    expect(standing()).toEqual(["open", ""]);

    await touch("pointerdown", 100, { pointerType: "mouse" });
    await touch("pointermove", 300, { pointerType: "mouse" });

    expect(standing()).toEqual(["open", ""]);
  });

  test("scrolls its list when it goes down, and pushes nothing however far across it then goes", async () => {
    await openMenu();
    await touch("pointerdown", 100);
    await touch("pointermove", 104, { clientY: 370 });
    await touch("pointermove", 300, { clientY: 370 });
    await touch("pointerup", 300, { clientY: 370 });

    expect(standing()).toEqual(["open", ""]);
  });
});

const listed = () =>
  document.querySelector("#menu nav")?.getAttribute("aria-label");

test("the phone's menu keeps the list it shows while it slides away to Settings", async () => {
  await openMenu();

  await step(() => {
    document
      .querySelector<HTMLElement>('#menu a[href="#/settings"]')
      ?.dispatchEvent(
        new MouseEvent("click", { bubbles: true, cancelable: true })
      );
  });
  await show("#/settings");

  expect(standing()).toEqual(["shut", ""]);
  expect(listed()).toBe("Pages");

  await openMenu();
  await show("#/settings");

  expect(listed()).toBe("Settings");
});
