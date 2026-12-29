import { afterAll, afterEach, describe, expect, test } from "bun:test";

import { GlobalRegistrator } from "@happy-dom/global-registrator";

import type { Machine } from "@/lib/machines";

import { settledStep } from "./support/step";
import { atWork, READ_AT, thread } from "./support/work";

GlobalRegistrator.register({ url: "https://hub.example.com/#/agents" });

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const { createRoot } = await import("react-dom/client");
const { Factory } = await import("@/components/factory");
const { factoryPart } = await import("@/components/factory-part");
const { floorPreference } = await import("@/lib/factory-view");

await factoryPart.ask();

floorPreference.choose("hidden");

const NOW = Date.parse(READ_AT);

let root = createRoot(document.body);

const show = async (machines: readonly Machine[]) => {
  await settledStep(() => {
    root.render(
      <Factory
        machines={machines}
        now={NOW}
        readAt={READ_AT}
        route={{ kind: "agents", machine: null }}
      />
    );
  });
};

const leave = async () => {
  await settledStep(() => {
    root.unmount();
  });
  root = createRoot(document.body);
};

afterEach(async () => {
  await leave();
  localStorage.clear();
  floorPreference.choose("hidden");
});

afterAll(async () => {
  await GlobalRegistrator.unregister();
});

const press = async (key: string, code = `Key${key.toUpperCase()}`) => {
  await settledStep(() => {
    (document.activeElement ?? document.body).dispatchEvent(
      new KeyboardEvent("keydown", {
        bubbles: true,
        cancelable: true,
        code,
        key,
      })
    );
  });
};

const find = (selector: string) =>
  document.querySelector<HTMLElement>(selector);

const click = async (element: HTMLElement | null | undefined) => {
  await settledStep(() => {
    element?.click();
  });
};

const onCard = () => find("article h3")?.textContent ?? null;

const rowNamed = (title: string) =>
  [...document.querySelectorAll<HTMLElement>("[data-row]")].find(
    (row) => row.querySelector(".factory-title")?.textContent === title
  );

const waiting = (id: string, hour: number) =>
  thread(id, {
    status: "waiting",
    updatedAt: `2026-12-02T0${hour}:00:00Z`,
  });

const THREE = [waiting("1", 1), waiting("2", 2), waiting("3", 3)];

const threadAt = (id: number) =>
  `https://app.t3.codes/threads/env-edge-1/${id}`;

const cardAfter = async (key: string, code?: string) => {
  await press(key, code);

  return [onCard(), document.activeElement?.getAttribute("href")];
};

describe("the card, with the keyboard alone", () => {
  test("J and K go to the next one and back, and put the keyboard on the act each time", async () => {
    await show([atWork("edge-1", THREE)]);

    expect(onCard()).toBe("Work 1");
    expect(await cardAfter("j")).toEqual(["Work 2", threadAt(2)]);
    expect(await cardAfter("j")).toEqual(["Work 3", threadAt(3)]);
    expect(await cardAfter("j")).toEqual(["Work 3", threadAt(3)]);
    expect(await cardAfter("k")).toEqual(["Work 2", threadAt(2)]);
  });

  test("the keys are in the same place on a Thai keyboard, and do nothing while a person types", async () => {
    await show([atWork("edge-1", THREE)]);
    expect(await cardAfter("่", "KeyJ")).toEqual(["Work 2", threadAt(2)]);

    find('input[type="search"]')?.focus();
    await press("j");
    expect(onCard()).toBe("Work 2");
  });

  test("the card brings up the next one once this one is answered, and stays while others come and go", async () => {
    await show([atWork("edge-1", THREE)]);
    await press("j");

    await show([atWork("edge-1", [...THREE.slice(1), waiting("0", 0)])]);
    expect(onCard()).toBe("Work 2");

    await show([atWork("edge-1", [thread("2"), ...THREE.slice(2)])]);
    expect(onCard()).toBe("Work 3");

    await show([atWork("edge-1", [thread("1")])]);
    expect(onCard()).toBeNull();
    expect(document.body.textContent).toContain("Nothing needs you.");
  });
});

describe("the list, with the keyboard and the mouse", () => {
  test("a row that opens says of each helper which agent it is, its state and its pull request", async () => {
    await show([
      atWork("edge-1", [
        thread("1"),
        thread("2", { parent: "1" }),
        thread("3", {
          parent: "1",
          pullRequest: { number: 7, state: "open" },
          status: "idle",
        }),
      ]),
    ]);
    await click(rowNamed("Work 1"));

    const helpers = [
      ...document.querySelectorAll(".factory-rows .factory-helpers li"),
    ];

    expect(helpers.map(({ textContent }) => textContent)).toEqual([
      "Work 2, An agent in T3 Code, Working",
      "Work 3, An agent in T3 Code, Pull request, pull request #7 open",
    ]);
  });

  test("a row opens when it is pressed, and closes when it is pressed again or with Escape", async () => {
    await show([atWork("edge-1", [thread("1"), thread("2")])]);

    const isOpen = () => rowNamed("Work 2")?.getAttribute("aria-expanded");

    await click(rowNamed("Work 2"));
    expect(isOpen()).toBe("true");
    await click(rowNamed("Work 2"));
    expect(isOpen()).toBe("false");
    await click(rowNamed("Work 2"));
    await press("Escape", "Escape");
    expect(isOpen()).toBe("false");
  });
});
