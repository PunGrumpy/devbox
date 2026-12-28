import { afterEach, describe, expect, jest, test } from "bun:test";

import { livePage } from "./support/live-page";
import { machine } from "./support/machine";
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

const room = () => {
  let machines = linksIn().length;

  for (const gap of document.querySelectorAll<HTMLElement>("main [data-gap]")) {
    machines += Number(gap.dataset.gap);
  }

  return machines;
};

const focused = () => document.activeElement?.getAttribute("aria-label");

const passTurn = async () => {
  await step(() => {
    jest.advanceTimersByTime(1);
  });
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
  test("draws the first screen at once with room for all, and every machine in order right after", async () => {
    await open("#/machines");

    expect(shown()).toEqual(names.slice(0, FIRST_SCREEN));
    expect(room()).toBe(FLEET);

    await passTurn();

    expect(shown()).toEqual(names);
  });

  test("goes on under Arrow Down past the last one drawn, and to the very last on End", async () => {
    await open("#/machines");
    await step(() => {
      linksIn().at(-1)?.focus();
    });
    await press("ArrowDown");

    expect(focused()).toBe(names[FIRST_SCREEN]);

    await press("End");

    expect(focused()).toBe(names.at(-1));
    expect(room()).toBe(FLEET);

    await passTurn();

    expect(focused()).toBe(names.at(-1));
    expect(shown()).toEqual(names);
  });

  test("puts a person who comes back from a machine far down on its row, among those around it", async () => {
    await open("#/machines/edge-100");
    await open("#/machines");

    expect(focused()).toBe("edge-100");
    expect(shown()).toContain("edge-090");
    expect(shown()).toContain("edge-110");
    expect(room()).toBe(FLEET);
  });

  test("keeps every machine drawn when it is sorted and when a search is cleared", async () => {
    await open("#/machines");
    await passTurn();
    await step(() => {
      document.querySelector<HTMLElement>("main thead button")?.click();
    });

    expect(shown()).toHaveLength(FLEET);

    await type("edge-1");

    expect(new Set(shown())).toEqual(new Set(names.slice(99)));

    await type("");

    expect(new Set(shown())).toEqual(new Set(names));
  });

  test("is printed whole, however little of it is drawn", async () => {
    await open("#/machines");
    await step(() => {
      window.dispatchEvent(new Event("beforeprint"));
    });

    const printed = shown();

    await step(() => {
      window.dispatchEvent(new Event("afterprint"));
    });

    expect(printed).toEqual(names);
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

  await passTurn();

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
