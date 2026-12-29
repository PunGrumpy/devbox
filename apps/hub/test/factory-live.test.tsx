import { afterAll, afterEach, describe, expect, test } from "bun:test";

import { GlobalRegistrator } from "@happy-dom/global-registrator";

import type { AgentStatus } from "@/lib/agents";
import type { Machine } from "@/lib/machines";
import type { Station } from "@/lib/stations";

import { settledStep } from "./support/step";
import { atWork, READ_AT, thread } from "./support/work";
import type { Thread } from "./support/work";

GlobalRegistrator.register({ url: "https://hub.example.com/#/agents" });

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const { createRoot } = await import("react-dom/client");
const { Factory } = await import("@/components/factory");
const { factoryPart } = await import("@/components/factory-part");
const { floorPreference } = await import("@/lib/factory-view");
const { factoryLook } = await import("@/lib/factory-look");
const { lookOf } = await import("./support/looks");

const PLAN = lookOf("plan");

await factoryPart.ask();

factoryLook.choose(PLAN);

const NOW = Date.parse(READ_AT);
const POLL_MS = 15_000;

let root = createRoot(document.body);
let polls = 0;

interface Shown {
  readonly after?: number;
  readonly at?: Station;
  readonly status?: AgentStatus;
}

const show = async (
  machines: readonly Machine[],
  { after = POLL_MS, ...filter }: Shown = {}
) => {
  polls += after;
  await settledStep(() => {
    root.render(
      <Factory
        machines={machines}
        now={NOW}
        readAt={new Date(NOW + polls).toISOString()}
        route={{ kind: "agents", machine: null, ...filter }}
      />
    );
  });

  for (const part of document.querySelectorAll(
    "[data-piece], [data-piece] *"
  )) {
    for (const { finished } of part.getAnimations()) {
      finished.catch(() => null);
    }
  }
};

const inAir = () =>
  [...document.querySelectorAll<HTMLElement>("[data-piece]")].flatMap((piece) =>
    piece.getAnimations().length === 0
      ? []
      : [piece.dataset.piece?.split("\n").at(-1)]
  );

const wantStill = (isStill: boolean) => {
  window.happyDOM.settings.device.prefersReducedMotion = isStill
    ? "reduce"
    : "no-preference";
};

const leave = async () => {
  await settledStep(() => {
    root.unmount();
  });
  root = createRoot(document.body);
  polls = 0;
};

afterEach(async () => {
  await leave();
  wantStill(false);
  localStorage.clear();
  floorPreference.choose("shown");
  factoryLook.choose(PLAN);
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

const focused = () => document.activeElement?.getAttribute("aria-label");

const onCard = () => find("article h3")?.textContent ?? null;

const pieceNamed = (title: string) =>
  document.querySelector<HTMLElement>(`[data-piece][aria-label^="${title},"]`);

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

describe("the floor and the list", () => {
  const two = [atWork("edge-1", [thread("1"), thread("2")])];

  test("a row shows its piece on the floor, and pressing it again lets go", async () => {
    await show(two);
    await click(rowNamed("Work 2"));

    expect(pieceNamed("Work 2")?.getAttribute("aria-pressed")).toBe("true");
    expect(pieceNamed("Work 2")?.dataset.current).toBe("");
    expect(rowNamed("Work 2")?.getAttribute("aria-expanded")).toBe("true");

    await click(rowNamed("Work 2"));
    expect(pieceNamed("Work 2")?.getAttribute("aria-pressed")).toBe("false");
  });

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

  test("a piece on the floor opens its row, and Escape closes it", async () => {
    await show(two);
    await click(pieceNamed("Work 1"));
    expect(rowNamed("Work 1")?.getAttribute("aria-expanded")).toBe("true");

    await press("Escape", "Escape");
    expect(rowNamed("Work 1")?.getAttribute("aria-expanded")).toBe("false");
  });

  test("a piece the filter leaves out brings back all the work", async () => {
    globalThis.location.hash = "#/agents?status=blocked";
    await show([atWork("edge-1", [thread("1"), waiting("2", 2)])], {
      status: "blocked",
    });
    expect(rowNamed("Work 1")).toBeUndefined();

    await click(pieceNamed("Work 1"));
    expect(globalThis.location.hash).toBe("#/agents");
  });

  test("a piece that needs a person comes to the card when it is picked", async () => {
    await show([atWork("edge-1", THREE)]);
    await click(pieceNamed("Work 3"));

    expect(onCard()).toBe("Work 3");
  });

  test("the arrows go through the pieces in the order of the list, and Tab stops there once", async () => {
    await show([atWork("edge-1", [thread("1"), waiting("2", 2)])]);
    expect(
      document.querySelectorAll('[data-piece][tabindex="0"]')
    ).toHaveLength(1);

    await settledStep(() => {
      find('[data-piece][tabindex="0"]')?.focus();
    });
    expect(focused()).toStartWith("Work 2");
    await press("ArrowRight", "ArrowRight");
    expect(focused()).toStartWith("Work 1");
    await press("Home", "Home");
    expect(focused()).toStartWith("Work 2");
    await press("End", "End");
    expect(focused()).toStartWith("Work 1");
  });

  test("F hides the floor, the browser remembers it, and the four places turn into tabs", async () => {
    await show(two);
    expect(find('nav[aria-label="Station"]')).toBeNull();

    await press("f");
    expect(find(".factory-floor")).toBeNull();
    expect(localStorage.getItem("devbox.floor")).toBe("hidden");
    expect(document.body.textContent).toContain("Show floor");
    expect(find('nav[aria-label="Station"]')).not.toBeNull();

    await press("f");
    expect(find(".factory-floor")).not.toBeNull();
  });
});

const merged = (id: string) =>
  thread(id, {
    pullRequest: { number: 7, state: "merged" },
    status: "idle",
  });

const team = (count: number, change: (id: string) => Thread | null) => [
  atWork(
    "edge-1",
    Array.from({ length: count }, (_, at) => change(`${at}`) ?? thread(`${at}`))
  ),
];

const mergedUnder = (most: number) => (id: string) =>
  Number(id) < most ? merged(id) : null;

describe("a flight", () => {
  test("is not there when the page opens", async () => {
    await show(team(8, mergedUnder(3)));

    expect(inAir()).toEqual([]);
  });

  test("moves the one piece whose station changed, and nothing else", async () => {
    await show(team(8, mergedUnder(0)));
    await show(team(8, mergedUnder(1)));

    expect(inAir()).toEqual(["0"]);
  });

  test("is not there for a state that changes at the same place", async () => {
    await show(team(8, mergedUnder(0)));
    await show(team(8, (id) => (id === "1" ? waiting(id, 2) : null)));

    expect(inAir()).toEqual([]);
  });

  test("moves up to four at once, and none when more change than an eye can follow", async () => {
    await show(team(12, mergedUnder(0)));
    await show(team(12, mergedUnder(4)));
    expect(inAir()).toHaveLength(4);

    await leave();
    await show(team(12, mergedUnder(0)));
    await show(team(12, mergedUnder(5)));
    expect(inAir()).toEqual([]);
  });

  test("stops the first flight of a piece that is called back on its way", async () => {
    await show(team(8, mergedUnder(0)));
    await show(team(8, mergedUnder(1)));

    const [out] = pieceNamed("Work 0")?.getAnimations() ?? [];

    expect(out?.playState).toBe("running");
    await show(team(8, mergedUnder(0)));
    expect(out?.playState).toBe("idle");
  });

  test("goes on for a piece whose state changes on its way", async () => {
    await show(team(1, mergedUnder(1)));
    await show(team(1, mergedUnder(0)));
    expect(inAir()).toEqual(["0"]);

    await show(team(1, (id) => waiting(id, 2)));
    expect(onCard()).toBe("Work 0");
    expect(inAir()).toEqual(["0"]);
  });

  test("lands at once for a person who wants less motion", async () => {
    wantStill(true);
    await show(team(8, mergedUnder(0)));
    await show(team(8, mergedUnder(1)));

    expect(inAir()).toEqual([]);
  });

  test("does not start for what changed while the tab was in the back", async () => {
    await show(team(8, mergedUnder(0)));
    document.dispatchEvent(new Event("visibilitychange"));
    await show(team(8, mergedUnder(1)));
    expect(inAir()).toEqual([]);

    await show(team(8, mergedUnder(2)));
    expect(inAir()).toEqual(["1"]);
  });

  test("ends where it was going when the tab goes to the back", async () => {
    await show(team(8, mergedUnder(0)));
    await show(team(8, mergedUnder(1)));
    document.dispatchEvent(new Event("visibilitychange"));

    expect(inAir()).toEqual([]);
  });

  test("is not there on a report that comes hours after the one before", async () => {
    await show(team(8, mergedUnder(0)));
    await show(team(8, mergedUnder(1)), { after: 3 * 60 * 60 * 1000 });

    expect(inAir()).toEqual([]);
  });

  test("never holds up the card or the list, which have changed by the time it starts", async () => {
    await show([atWork("edge-1", THREE)]);
    await show([atWork("edge-1", [merged("1"), ...THREE.slice(1)])]);

    expect(inAir()).toEqual(["1"]);
    expect(onCard()).toBe("Work 2");
    expect(rowNamed("Work 1")?.textContent).toContain("Merged");
  });
});
