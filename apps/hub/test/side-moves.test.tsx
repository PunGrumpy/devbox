import { afterEach, describe, expect, test } from "bun:test";
import { setTimeout as passed } from "node:timers/promises";

import { act } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { Nav } from "@/components/sidebar";
import { isFolded, sidebar } from "@/lib/side";

import { livePage, machine } from "./support/live-page";
import { elementsOf } from "./support/markup";
import { step } from "./support/step";
import { atWork, thread } from "./support/work";

const { show } = livePage(1280);

const find = (selector: string) => {
  const found = document.querySelector<HTMLElement>(selector);

  if (found === null) {
    throw new Error(`the page has no ${selector}`);
  }

  return found;
};

const shell = () => find(".shell");
const opener = () => find("main button[aria-keyshortcuts]");
const toggle = () => find(".side button[aria-keyshortcuts]");

const row = (href: string) => find(`.side-list:not([inert]) a[href="${href}"]`);

const pressKey = async (key: string) => {
  await step(() => {
    document.body.dispatchEvent(
      new KeyboardEvent("keydown", { bubbles: true, cancelable: true, key })
    );
  });
};

const pressWithMouse = async (on: Element) => {
  await step(() => {
    on.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
    on.dispatchEvent(
      new MouseEvent("click", { bubbles: true, cancelable: true })
    );
  });
};

const pointer = async (
  on: Element,
  kind: "pointermove" | "pointerout",
  pointerType = "mouse"
) => {
  await step(() => {
    on.dispatchEvent(
      new PointerEvent(kind, {
        pointerType,
        bubbles: true,
        relatedTarget: document.body,
      })
    );
  });
};

const wait = async (ms: number) => {
  await act(async () => {
    await passed(ms);
  });
};

const focusOn = async (element: HTMLElement) => {
  await step(() => {
    element.focus();
  });
};

const isStill = () => shell().dataset.still !== undefined;

const standing = () => [shell().dataset.side, shell().dataset.peek ?? null];

afterEach(() => {
  if (isFolded()) {
    sidebar.send("key");
  }
});

describe("the sidebar as it folds", () => {
  test("is gone at once for the key, and slides for the button", async () => {
    await show("#/");
    await pressKey("[");

    expect(standing()).toEqual(["folded", null]);
    expect(isStill()).toBe(true);

    await pressWithMouse(opener());

    expect(standing()).toEqual(["shown", null]);
    expect(isStill()).toBe(false);

    await pressKey("[");
    await pressKey("[");

    expect(standing()).toEqual(["shown", null]);
    expect(isStill()).toBe(true);
  });

  test("turns round halfway, whichever way it goes", async () => {
    await show("#/");
    await pressWithMouse(toggle());

    expect(standing()).toEqual(["folded", null]);
    expect(isStill()).toBe(false);

    await pressWithMouse(opener());

    expect(standing()).toEqual(["shown", null]);
    expect(isStill()).toBe(false);
  });

  test("hands focus to the button that takes it back, and gets it again", async () => {
    await show("#/");
    await focusOn(row("#/machines"));
    await pressKey("[");

    expect(document.activeElement).toBe(opener());

    await pressKey("[");

    expect(document.activeElement).toBe(toggle());
  });
});

const waiting = (count: number) => [
  atWork(
    "edge-7",
    Array.from({ length: count }, (_, at) =>
      thread(`t${at}`, { status: "waiting" })
    )
  ),
];

const dot = () => opener().querySelector<HTMLElement>("span");

describe("the button that brings a folded sidebar back", () => {
  test("says that nothing waits by having no dot", async () => {
    await show("#/", [machine("edge-7")]);

    expect(opener().getAttribute("aria-label")).toBe("Show sidebar");
    expect(dot()).toBeNull();
  });

  test("has a dot while Factory counts agents, in red, and says how many", async () => {
    await show("#/", waiting(2));

    expect(opener().getAttribute("aria-label")).toBe(
      "Show sidebar, 2 agents need you"
    );
    expect(dot()?.className).toContain("bg-destructive");
  });

  test("has a plain dot while what needs a look can wait", async () => {
    await show("#/", [
      machine("edge-7", {
        vitals: {
          cpu: null,
          disk: { total: 100, used: 88 },
          load: 0.1,
          memory: { total: 100, used: 10 },
          network: null,
        },
      }),
    ]);

    expect(opener().getAttribute("aria-label")).toBe(
      "Show sidebar, 1 needs a look"
    );
    expect(dot()?.className).toContain("bg-muted");
  });
});

const edge = () => find(".side-edge");
const REST_MS = 330;
const SLIP_MS = 60;
const LEAVE_MS = 160;
const SHUT_MS = 400;

describe("a folded sidebar that a mouse asks for", () => {
  test("comes over the page once the mouse has rested on the window's edge, and not before", async () => {
    await show("#/");
    await pressKey("[");
    await pointer(edge(), "pointermove");
    await wait(SLIP_MS);

    expect(standing()).toEqual(["folded", null]);

    await wait(REST_MS);

    expect(standing()).toEqual(["folded", "open"]);
  });

  test("comes sooner from its button, and stays for a slip of the mouse", async () => {
    await show("#/");
    await pressKey("[");
    await pointer(opener(), "pointermove");
    await wait(LEAVE_MS);

    expect(standing()).toEqual(["folded", "open"]);

    await pointer(opener(), "pointerout");
    await wait(SLIP_MS);

    expect(standing()).toEqual(["folded", "open"]);

    await pointer(find(".side"), "pointermove");
    await wait(LEAVE_MS);

    expect(standing()).toEqual(["folded", "open"]);

    await pointer(find(".side"), "pointerout");
    await wait(LEAVE_MS);

    expect(standing()).toEqual(["folded", "shut"]);

    await wait(SHUT_MS);

    expect(standing()).toEqual(["folded", null]);
  });

  test("goes at once when the keyboard goes on in the page under it", async () => {
    await show("#/");
    await pressKey("[");
    await pointer(edge(), "pointermove");
    await wait(REST_MS);
    await focusOn(find(".side-list:not([inert]) a"));

    expect(standing()).toEqual(["folded", "open"]);

    await focusOn(find("#content a"));

    expect(standing()).toEqual(["folded", null]);
    expect(isStill()).toBe(true);
    expect(document.activeElement).toBe(find("#content a"));
  });

  test("does not come for a mouse that only passes, or for a finger", async () => {
    await show("#/");
    await pressKey("[");
    await pointer(edge(), "pointermove");
    await pointer(edge(), "pointerout");
    await pointer(edge(), "pointermove", "touch");
    await wait(REST_MS);

    expect(standing()).toEqual(["folded", null]);
  });

  test("stays for its open menu once the mouse has left", async () => {
    await show("#/");
    await pressKey("[");
    await pointer(opener(), "pointermove");
    await wait(LEAVE_MS);

    const account = find('.side [aria-haspopup="menu"]');

    await step(() => {
      account.focus();
      account.dispatchEvent(
        new KeyboardEvent("keydown", { bubbles: true, key: "ArrowDown" })
      );
    });

    expect(account.getAttribute("aria-expanded")).toBe("true");

    await pointer(find(".side"), "pointerout");
    await wait(LEAVE_MS);

    expect(standing()).toEqual(["folded", "open"]);
  });
});

const lists = () =>
  [...document.querySelectorAll<HTMLElement>(".side-list")].map(
    ({ dataset, inert }) => `${dataset.level}${inert ? " away" : ""}`
  );

const isCrossingStill = () => find(".side-lists").dataset.still !== undefined;

const markedIn = (level: string) =>
  find(`[data-level="${level}"] [aria-current]`).getAttribute("href");

describe("the way into Settings", () => {
  test("crosses the two lists for a mouse, and only the new one takes a press or a key", async () => {
    await show("#/");

    expect(lists()).toEqual(["areas", "places away", "settings away"]);

    await pressWithMouse(row("#/settings"));
    await show("#/settings");

    expect(lists()).toEqual(["areas away", "places away", "settings"]);
    expect(isCrossingStill()).toBe(false);
  });

  test("leaves the row that was pressed or open marked in the list that goes", async () => {
    await show("#/");
    await show("#/settings");

    expect(markedIn("areas")).toBe("#/settings");

    await show("#/settings/appearance");
    await show("#/");

    expect(markedIn("settings")).toBe("#/settings/appearance");
  });

  test("turns round halfway with the same list it left", async () => {
    await show("#/");
    await pressWithMouse(row("#/settings"));

    const areas = find('[data-level="areas"]');

    await show("#/settings");
    await show("#/");

    expect(lists()).toEqual(["areas", "places away", "settings away"]);
    expect(find('[data-level="areas"]')).toBe(areas);
  });

  test("moves nothing after a key", async () => {
    await show("#/");
    await pressKey("g");
    await pressKey("s");
    await show("#/settings");

    expect(isCrossingStill()).toBe(true);
  });

  test("takes focus to Back on the way in and to the row it came from on the way out", async () => {
    await show("#/");
    await focusOn(row("#/settings"));
    await show("#/settings");

    expect(document.activeElement?.textContent).toBe("Back");

    await show("#/");

    expect(document.activeElement).toBe(row("#/settings"));
  });

  test("leaves focus where it is on the page", async () => {
    await show("#/");
    await focusOn(opener());
    await show("#/settings");

    expect(document.activeElement).toBe(opener());
  });
});

const countWith = (urgent: number) =>
  elementsOf(
    renderToStaticMarkup(
      <Nav
        looks={3}
        machines={[]}
        route={{ kind: "overview" }}
        urgent={urgent}
      />
    ),
    ".tabular-nums"
  )
    .map(({ attributes }) => attributes.get("class"))
    .join(" ");

test("a count beside a row is a plain number while all of it can wait, and has the red wash once some cannot", () => {
  expect(countWith(0)).toContain("text-muted");
  expect(countWith(0)).not.toContain("bg-");
  expect(countWith(1)).toContain("bg-destructive");
});
