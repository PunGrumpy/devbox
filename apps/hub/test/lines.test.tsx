import { afterEach, describe, expect, jest, test } from "bun:test";

import { livePage } from "./support/live-page";
import { project, release } from "./support/projects";
import { settle, step } from "./support/step";

const { show } = livePage(1440, 900);

const COUNT = 80;

const projects = Array.from({ length: COUNT }, (_, at) =>
  project(`shop-${at}`, {
    releases: [
      release("1", {
        askedAt: new Date(
          Date.UTC(2026, 10, 30, 12) - at * 60_000
        ).toISOString(),
      }),
    ],
  })
);

const open = async (held = projects, address = "#/releases") => {
  await show(address, [], [], "signed-in", "owner", {
    phase: "ready",
    projects: held,
  });
};

const press = async (
  key: string,
  on: EventTarget | null = document.activeElement
) => {
  await step(() => {
    on?.dispatchEvent(
      new KeyboardEvent("keydown", { bubbles: true, cancelable: true, key })
    );
  });
};

const focused = () => {
  const { activeElement } = document;

  return activeElement?.matches(".line-lead") === true
    ? activeElement.textContent
    : null;
};

afterEach(() => {
  jest.useRealTimers();
  window.location.hash = "";
});

describe("the rows of a table", () => {
  test("are gone through as those of a list to act on are, before they are drawn too", async () => {
    jest.useFakeTimers();
    await open(projects, "#/projects");
    expect(document.querySelector("tr[data-gap]")).not.toBeNull();

    await press("j", document.body);
    await press("ArrowDown");
    expect(focused()).toBe("shop-1");

    await press("k");
    expect(focused()).toBe("shop-0");

    await press("End");
    expect(focused()).toBe(`shop-${COUNT - 1}`);
  });
});

describe("the rows of a list to act on", () => {
  test("take J and K from anywhere on the page, and stop at both ends", async () => {
    await open();
    await settle();
    await press("j", document.body);
    expect(focused()).toBe("shop-0");

    await press("j");
    await press("j");
    expect(focused()).toBe("shop-2");

    await press("k");
    expect(focused()).toBe("shop-1");

    await press("End");
    expect(focused()).toBe(`shop-${COUNT - 1}`);

    await press("j");
    expect(focused()).toBe(`shop-${COUNT - 1}`);

    await press("Home");
    await press("k");
    expect(focused()).toBe("shop-0");
  });

  test("are reached by key before they are drawn", async () => {
    jest.useFakeTimers();
    await open();
    expect(document.querySelector("[data-gap]")).not.toBeNull();

    await press("j", document.body);
    await press("End");
    expect(focused()).toBe(`shop-${COUNT - 1}`);
  });

  test("leave a key that is typed, or that belongs to a button, alone", async () => {
    await open();
    await settle();

    const field =
      document.querySelector<HTMLInputElement>("[data-tool-search]");

    field?.focus();
    await press("j");
    expect(document.activeElement).toBe(field);

    document.body.focus();
    await press("ArrowDown", document.body);
    expect(focused()).toBeNull();
  });

  test("hand focus to the row that takes the place of one that leaves", async () => {
    await open();
    await settle();
    await press("j", document.body);
    await press("j");
    await open(projects.filter(({ name }) => name !== "shop-1"));

    expect(focused()).toBe("shop-2");
  });

  test("stand in groups that say how many they hold", async () => {
    await open();
    await settle();

    const groups = [...document.querySelectorAll("[data-line-group]")];

    expect(
      groups.map((group) => ({
        held: group.querySelectorAll("[data-line]").length,
        named: group.getAttribute("aria-labelledby"),
      }))
    ).toEqual(
      groups.map((group) => ({
        held: Number(group.querySelector("h2")?.lastElementChild?.textContent),
        named: group.querySelector("h2")?.id ?? "",
      }))
    );
    expect(groups.length).toBeGreaterThan(0);
  });
});
