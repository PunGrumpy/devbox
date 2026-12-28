import { afterEach, describe, expect, jest, test } from "bun:test";

import { livePage, machine } from "./support/live-page";
import { step } from "./support/step";

const FLEET = 120;
const SCREEN_PX = 900;
const FIRST_SCREEN = 20;

const names = Array.from(
  { length: FLEET },
  (_, index) => `edge-${String(index + 1).padStart(3, "0")}`
);

const fleet = names.map((name) => machine(name));

const { show } = livePage(1280, SCREEN_PX);

const linksIn = () => [
  ...document.querySelectorAll<HTMLElement>(
    "main tbody:not([inert]) a[data-row]"
  ),
];

const shown = () => linksIn().map((link) => link.getAttribute("aria-label"));

const focused = () => document.activeElement?.getAttribute("aria-label");

const passTurn = async () => {
  await step(() => {
    jest.advanceTimersByTime(1);
  });
};

const drawAll: (turns?: number) => Promise<void> = async (turns = 60) => {
  if (shown().length < FLEET && turns > 0) {
    await passTurn();
    await drawAll(turns - 1);
  }
};

const press = async (key: string) => {
  await step(() => {
    (document.activeElement ?? document.body).dispatchEvent(
      new KeyboardEvent("keydown", { bubbles: true, cancelable: true, key })
    );
  });
};

const type = async (text: string) => {
  await step(() => {
    const field = document.querySelector<HTMLInputElement>(
      "main input[data-tool-search], main [data-tool-search] input"
    );

    if (field === null) {
      throw new Error("no search over the list");
    }

    Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      "value"
    )?.set?.call(field, text);
    field.dispatchEvent(new Event("input", { bubbles: true }));
  });
};

const open = async (address: string) => {
  jest.useFakeTimers();
  await show(address, fleet);
};

afterEach(() => {
  jest.useRealTimers();
});

describe("a list of 120 machines", () => {
  test("draws the first screen at once, and every machine in order soon after", async () => {
    await open("#/machines");

    expect(shown()).toEqual(names.slice(0, FIRST_SCREEN));

    await drawAll();

    expect(shown()).toEqual(names);
  });

  test("goes to its last machine on End, drawn yet or not", async () => {
    await open("#/machines");
    await step(() => {
      linksIn()[0]?.focus();
    });
    await press("End");
    await passTurn();

    expect(focused()).toBe(names.at(-1));
  });

  test("puts a person who comes back from a machine far down on its row", async () => {
    await open("#/machines/edge-110");
    await open("#/machines");

    expect(focused()).toBe("edge-110");
    expect(shown()).toEqual(names.slice(0, shown().length));
  });

  test("starts over with the first screen when a search is cleared, and does not when it narrows what is drawn", async () => {
    await open("#/machines");
    await drawAll();
    await type("edge-1");

    expect(shown()).toEqual(names.slice(99));

    await type("");

    expect(shown()).toEqual(names.slice(0, FIRST_SCREEN));

    await drawAll();

    expect(shown()).toEqual(names);
  });
});

const WIDEST = "edge-050-in-the-cupboard-under-the-stairs";

const heldRows = () => [
  ...document.querySelectorAll<HTMLElement>("main tbody[inert] tr"),
];

test("a list holds the room of its widest row from the first draw, out of sight and reach, and draws it once in its place", async () => {
  jest.useFakeTimers();

  const uneven = names.slice(0, 60).with(49, WIDEST);

  await show(
    "#/machines",
    uneven.map((name) => machine(name))
  );

  const held = heldRows();

  expect(held.map(({ textContent }) => textContent).join(" ")).toContain(
    WIDEST
  );
  expect(held.length).toBeLessThan(6);

  expect(
    held[0]?.closest("tbody")?.matches(".collapse[aria-hidden=true]")
  ).toBe(true);

  await drawAll(5);

  expect(shown()).toEqual(uneven);
  expect(heldRows()).toEqual([]);
});

const hits = () => document.querySelectorAll("dialog [role=option]").length;

test("search draws the first screen of what it finds, and the one the arrow keys reach", async () => {
  await open("#/machines");

  await step(() => {
    document
      .querySelector<HTMLElement>('aside button[aria-label="Search"]')
      ?.click();
  });

  const field = document.querySelector<HTMLInputElement>("dialog input");

  await step(() => {
    Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      "value"
    )?.set?.call(field, "edge");
    field?.dispatchEvent(new Event("input", { bubbles: true }));
  });

  expect(hits()).toBe(FIRST_SCREEN);

  await step(() => {
    field?.focus();
  });
  await press("ArrowUp");

  const active = field?.getAttribute("aria-activedescendant") ?? "";

  expect(
    document.querySelector(`#${CSS.escape(active)}`)?.textContent
  ).toContain("edge-120");
});
