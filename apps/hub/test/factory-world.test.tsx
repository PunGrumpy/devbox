import { afterEach, describe, expect, jest, test } from "bun:test";

import type { Machine } from "@/lib/machines";
import { parseRoute } from "@/lib/route";

import { graphicsCard } from "./support/graphics-card";
import { settle, settledStep } from "./support/step";
import { atWork, other, READ_AT, thread } from "./support/work";

const { cards, leftBehind, state } = graphicsCard();

const { createRoot } = await import("react-dom/client");
const { HUB_PARTS } = await import("@/components/hub-parts");
const { factoryPage } = await import("@/components/factory-code");
const { factoryLook } = await import("@/lib/factory-look");
const { lookOf } = await import("./support/looks");

const MARKET = lookOf("night-market");
const PLAN = lookOf("plan");
const NOW = Date.parse(READ_AT);
const COMES_BACK_MS = 8000;
const MOST_TURNS = 200;

const net = { isUp: true };

const createPart: typeof HUB_PARTS.createPart = (load) =>
  HUB_PARTS.createPart(async () => {
    if (!net.isUp) {
      throw new Error("The file did not come");
    }

    return await load();
  });

const FactoryPage = factoryPage({ ...HUB_PARTS, createPart });

const TEAM = [
  atWork(
    "edge-1",
    [
      thread("1", { status: "waiting", title: "Pick a name" }),
      thread("2", { title: "Sort the logs" }),
      thread("3", {
        pullRequest: { number: 7, state: "open" },
        status: "idle",
        title: "Add a retry",
      }),
    ],
    [other("a", { status: "failed", title: "Move the queue" })]
  ),
  atWork("ห้องทดลอง", [], [], { state: "offline" }),
];

let root = createRoot(document.body);

const nothing = () => {
  throw new Error("nobody asked for this");
};

const show = async (machines: readonly Machine[] = TEAM) => {
  const route = parseRoute(location.hash);

  if (route.kind !== "agents") {
    throw new Error("This is no address of the Factory");
  }

  await settledStep(() => {
    root.render(
      <FactoryPage
        at={route.at ?? null}
        isSignedIn={() => true}
        machine={route.machine}
        machines={machines}
        maySignIn={false}
        now={NOW}
        onSearch={nothing}
        query=""
        readAt={READ_AT}
        status={route.status ?? null}
      />
    );
  });
};

const find = (selector: string) =>
  document.querySelector<HTMLElement>(selector);

const until = async (isThere: () => boolean) => {
  await Array.fromAsync({ length: MOST_TURNS }, async () => {
    if (!isThere()) {
      await settle(1);
    }
  });
  expect(isThere()).toBe(true);
};

const isWorldOpen = () => find(".factory-world[data-ready] canvas") !== null;

const buttonNamed = (name: string) =>
  [...document.querySelectorAll("button")].find(
    ({ textContent }) => textContent === name
  );

const press = async (name: string) => {
  await settledStep(() => {
    buttonNamed(name)?.click();
  });
};

const key = async (name: string) => {
  await settledStep(() => {
    (document.activeElement ?? document.body).dispatchEvent(
      new KeyboardEvent("keydown", {
        bubbles: true,
        cancelable: true,
        key: name,
      })
    );
  });
};

const pick = async (preset: string) => {
  await settledStep(() => {
    find(`input[value="${preset}"]`)?.click();
  });
};

const leave = async () => {
  await settledStep(() => {
    root.unmount();
  });
  root = createRoot(document.body);
};

afterEach(async () => {
  jest.useRealTimers();
  await leave();
  state.hasCard = true;
  net.isUp = true;
  location.hash = "#/agents";
  localStorage.clear();
});

describe("the world on the Factory page", () => {
  test("is the plan while its code does not come, and is there once a person asks again", async () => {
    net.isUp = false;
    await show();
    await until(() => find(".factory-floor") !== null);
    expect(find(".factory-side output")?.textContent).toStartWith(
      "The world did not load, so this is the plan."
    );
    net.isUp = true;
    await press("Try again");
    await until(isWorldOpen);
    expect(find(".factory-floor")).toBeNull();
    expect(find(".factory-side output")).toBeNull();
  });

  test("is what a new person sees, with a link for each place that says what is there", async () => {
    await show();
    await until(isWorldOpen);

    const places = [
      ...document.querySelectorAll<HTMLAnchorElement>(
        'nav[aria-label="Places on the floor"] a'
      ),
    ];

    expect(
      places.map(({ hash, textContent }) => [
        textContent.replaceAll(/\s+/gu, " ").trim(),
        hash,
      ])
    ).toEqual([
      ["edge-1 3 2 waiting or failed", "#/agents?machine=edge-1"],
      [
        "ห้องทดลอง 0 Offline.",
        `#/agents?machine=${encodeURIComponent("ห้องทดลอง")}`,
      ],
      ["Pull request 1", "#/agents?at=pull-request"],
      ["Merged 0", "#/agents?at=merged"],
    ]);
  });

  test("takes no focus and says nothing itself, since the list has all of it", async () => {
    await show();
    await until(isWorldOpen);

    const canvas = find("canvas");

    expect(canvas?.getAttribute("aria-hidden")).toBe("true");
    expect(canvas?.hasAttribute("tabindex")).toBe(false);
    expect(document.querySelectorAll("[data-row]")).toHaveLength(4);
  });

  test("goes to a picked piece, and See all goes back with the keyboard at the name of its machine", async () => {
    await show();
    await until(isWorldOpen);
    expect(buttonNamed("See all")).toBeUndefined();
    await settledStep(() => {
      find("[data-row]")?.click();
    });
    expect(buttonNamed("See all")).toBeDefined();
    await press("See all");
    expect(buttonNamed("See all")).toBeUndefined();
    expect(document.activeElement).toBe(find('[data-place="machine:edge-1"]'));
  });

  test("is the plan in a browser without graphics, until that has them", async () => {
    state.hasCard = false;
    await show();
    await until(() => find(".factory-floor") !== null);
    expect(find(".factory-side output")?.textContent).toStartWith(
      "This browser cannot draw the world now, so this is the plan."
    );
    expect(find("canvas")).toBeNull();
    state.hasCard = true;
    await press("Try again");
    await until(isWorldOpen);
  });

  test("is the plan once the graphics card is gone for good", async () => {
    await show();
    await until(isWorldOpen);
    jest.useFakeTimers();
    cards.at(-1)?.lose();
    await settledStep(() => {
      jest.advanceTimersByTime(COMES_BACK_MS - 1);
    });
    expect(isWorldOpen()).toBe(true);
    await settledStep(() => {
      jest.advanceTimersByTime(1);
    });
    expect(find("canvas")).toBeNull();
    expect(find(".factory-floor")).not.toBeNull();
  });

  test("leaves nothing on the graphics card, however often a person opens the page", async () => {
    const empty = leftBehind();
    const first = cards.length;

    const left = await Array.fromAsync({ length: 10 }, async () => {
      await show();
      await until(isWorldOpen);
      await leave();

      return cards.at(-1)?.kept();
    });

    expect(cards.length - first).toBe(10);
    expect(left).toEqual(left.map(() => empty));
  });
});

const openLook = async () => {
  await show();
  await until(isWorldOpen);
  await press("Look");
};

const isLooking = () => find(".factory-look") !== null;

describe("the Look of the Factory", () => {
  test("opens in the place of the card and the list, at the preset that is on", async () => {
    await openLook();

    const button = find("[data-look]");

    expect(button?.getAttribute("aria-expanded")).toBe("true");
    expect(find(".factory-look")?.id).toBe(
      button?.getAttribute("aria-controls") ?? ""
    );
    expect(document.querySelectorAll("[data-row], article")).toHaveLength(0);
    expect(document.activeElement?.getAttribute("value")).toBe("night-market");
    expect(isWorldOpen()).toBe(true);
  });

  test("closes with Escape, with Done and with its own button, and the keyboard is back at that", async () => {
    const closes = [
      async () => {
        await key("Escape");
      },
      async () => {
        await press("Done");
      },
      async () => {
        await press("Look");
      },
    ];

    await show();
    await until(isWorldOpen);

    const [first, second, third] = await Array.fromAsync(
      closes,
      async (close) => {
        await press("Look");
        expect(isLooking()).toBe(true);
        await close();

        return [
          isLooking(),
          document.activeElement?.textContent,
          document.querySelectorAll("[data-row]").length,
        ];
      }
    );

    expect([first, second, third]).toEqual([
      [false, "Look", 4],
      [false, "Look", 4],
      [false, "Look", 4],
    ]);
  });

  test("puts a preset on as soon as it is picked, and the browser remembers it", async () => {
    await openLook();
    await pick("plan");
    expect(find("canvas")).toBeNull();
    expect(find(".factory-floor")).not.toBeNull();
    expect(isLooking()).toBe(true);
    expect(factoryLook.get()).toEqual(PLAN);
    await leave();
    await show();
    expect(find(".factory-floor")).not.toBeNull();
    await press("Look");
    expect(document.activeElement?.getAttribute("value")).toBe("plan");
    await pick("night-market");
    await until(isWorldOpen);
    expect(factoryLook.get()).toEqual(MARKET);
  });

  test("is no longer there once the floor is hidden", async () => {
    await openLook();
    await press("Hide floor");
    expect(isLooking()).toBe(false);
    expect(find("[data-look]")).toBeNull();
    await press("Show floor");
    expect(isLooking()).toBe(false);
  });
});
