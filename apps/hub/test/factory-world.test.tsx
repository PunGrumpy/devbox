import { afterEach, describe, expect, jest, spyOn, test } from "bun:test";

import type { Machine } from "@/lib/machines";
import type { Target } from "@/world/engine/sight";

import { namedAccounts } from "../dev/t3-work";
import { button, press } from "./support/buttons";
import { errorsIn } from "./support/errors";
import {
  cards,
  find,
  giveCard,
  isWorldOpen,
  key,
  leave,
  leftBehind,
  letCome,
  show,
  startOver,
  timesAsked,
  until,
} from "./support/factory-page";
import { machine } from "./support/machine";
import { settledStep } from "./support/step";
import { atWork, READ_AT, thread } from "./support/work";

const headquarters = await import("@/world/hq");
const { floorPreference } = await import("@/lib/factory-view");

const COMES_BACK_MS = 8000;
const opening = spyOn(headquarters, "open");

afterEach(async () => {
  jest.useRealTimers();
  await startOver();
  floorPreference.choose("shown");
  opening.mockClear();
});

const said = (selector: string) =>
  find(selector)?.textContent.replaceAll(/\s+/gu, " ").trim();

const placesOf = () =>
  [
    ...document.querySelectorAll<HTMLAnchorElement>(
      'nav[aria-label="Places on the floor"] a'
    ),
  ].map(({ hash, textContent }) => [
    textContent.replaceAll(/\s+/gu, " ").trim(),
    hash,
  ]);

const marked = (mark: "calls" | "spare") =>
  [...document.querySelectorAll<HTMLElement>(`[data-${mark}]`)].map(
    ({ dataset }) => dataset.place
  );

const hasTabs = () => find('nav[aria-label="Station"]') !== null;
const isBeside = () => find(".factory[data-beside]") !== null;

describe("the world on the Factory page", () => {
  test("is not loaded while the floor is hidden, and where it does not come the list keeps the whole width until a person asks again", async () => {
    floorPreference.choose("hidden");
    letCome(false);
    await show();
    expect(said(".factory-side")).toBe("FloorShow floor");
    expect([isBeside(), hasTabs()]).toEqual([false, true]);
    expect(timesAsked()).toBe(0);
    await key("f");
    await until(() => button("Try again") !== undefined);
    expect(said(".factory-side")).toBe(
      "FloorIt did not load.Try againLookHide floor"
    );
    expect([isBeside(), hasTabs()]).toEqual([false, true]);
    expect(timesAsked()).toBe(1);
    letCome(true);
    await press("Try again");
    await until(isWorldOpen);
    expect(find(".factory-side output")).toBeNull();
    expect([isBeside(), hasTabs()]).toEqual([true, false]);
    await key("f");
    expect(find(".factory-world")).toBeNull();
    expect([isBeside(), hasTabs()]).toEqual([false, true]);
    expect(localStorage.getItem("devbox.floor")).toBe("hidden");
  });

  test("is what a new person sees, with a link for each place that says what is there", async () => {
    await show();
    await until(isWorldOpen);

    expect(placesOf()).toEqual([
      ["edge-1 3 2 waiting or failed", "#/agents?machine=edge-1"],
      [
        "ห้องทดลอง 0 Offline.",
        `#/agents?machine=${encodeURIComponent("ห้องทดลอง")}`,
      ],
      ["Pull request 1", "#/agents?at=pull-request"],
      ["Merged 0", "#/agents?at=merged"],
    ]);
    expect(marked("calls")).toEqual(["machine:edge-1"]);
    expect(marked("spare")).toEqual(["machine:ห้องทดลอง"]);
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
    expect(button("See all")).toBeUndefined();
    await settledStep(() => {
      find("[data-row]")?.click();
    });
    expect(button("See all")).toBeDefined();
    await press("See all");
    expect(button("See all")).toBeUndefined();
    expect(document.activeElement).toBe(find('[data-place="machine:edge-1"]'));
  });

  test("is not there in a browser without graphics, which has the list and a line that says so", async () => {
    giveCard(false);
    await show();
    await until(() => button("Try again") !== undefined);
    expect(said(".factory-side")).toBe(
      "FloorThis browser cannot draw it now.Try againHide floor"
    );
    expect(find(".factory-world")).toBeNull();
    expect([isBeside(), hasTabs()]).toEqual([false, true]);
    expect(document.querySelectorAll("[data-row]")).toHaveLength(4);
    giveCard(true);
    await press("Try again");
    await until(isWorldOpen);
    expect([isBeside(), hasTabs()]).toEqual([true, false]);
  });

  test("goes away once the graphics card is gone for good, though a person was changing its look", async () => {
    await show();
    await until(isWorldOpen);
    await press("Look");
    jest.useFakeTimers();
    cards.at(-1)?.lose();
    await settledStep(() => {
      jest.advanceTimersByTime(COMES_BACK_MS - 1);
    });
    expect(isWorldOpen()).toBe(true);
    await settledStep(() => {
      jest.advanceTimersByTime(1);
    });
    expect(find(".factory-world")).toBeNull();
    expect(find(".look")).not.toBeNull();
    await press("Done");
    expect(document.activeElement).toBe(button("Try again") ?? null);
    expect(document.querySelectorAll("[data-row]")).toHaveLength(4);
  });

  test("goes away with the same line when it breaks while it is drawn, and comes back on Try again", async () => {
    await show();
    await until(isWorldOpen);

    const errors = await errorsIn(async () => {
      cards.at(-1)?.breaks();
      await until(() => button("Try again") !== undefined);
    });

    expect(errors).toHaveLength(1);
    expect(said(".factory-side")).toBe(
      "FloorThis browser cannot draw it now.Try againHide floor"
    );
    expect(document.querySelectorAll("[data-row]")).toHaveLength(4);
    await press("Try again");
    await until(isWorldOpen);
    expect(button("Try again")).toBeUndefined();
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

const hourAgo = new Date(Date.parse(READ_AT) - 60 * 60 * 1000).toISOString();

const placeOf = (name: string) =>
  placesOf().find(([says = ""]) => says.startsWith(`${name} `))?.[0];

describe("the names over the world", () => {
  test("say why the hub hears of no agent on a machine, and what its accounts have left", async () => {
    await show([
      atWork("edge-1", [thread("1")]),
      atWork("edge-4", []),
      machine("edge-5", { lastHeard: hourAgo, state: "offline" }),
      machine("edge-6", { installed: { agents: ["claude"], tools: null } }),
      machine("edge-7", { accounts: namedAccounts(Date.parse(READ_AT)) }),
    ]);
    await until(isWorldOpen);
    expect(placeOf("edge-1")).toBe("edge-1 1");
    expect(placeOf("edge-4")).toBe("edge-4 0");
    expect(placeOf("edge-5")).toBe("edge-5 0 Offline, last seen 1h ago.");
    expect(placeOf("edge-6")).toContain(
      "Its devbox is too old to say which agents run."
    );
    expect(placeOf("edge-7")).toMatch(/Accounts: .*Work \d+% left/u);
  });

  test("leave out machines with no agent once there are more than twelve, and a line counts them", async () => {
    const idle = Array.from({ length: 40 }, (_, at) =>
      machine(`node-${at}`, { rex: null })
    );

    await show([atWork("edge-1", [thread("1")]), ...idle]);
    await until(isWorldOpen);
    expect(document.querySelectorAll("[data-room]")).toHaveLength(1);
    expect(said(".factory-side")).toContain("40 more machines show no agent.");
  });
});

const openWorld = () => {
  const [last] = opening.mock.results.slice(-1);

  if (last?.type !== "return") {
    throw new Error("No headquarters is open.");
  }

  return last.value;
};

const presses = async (target: Target | null) => {
  await settledStep(() => {
    opening.mock.calls.at(-1)?.[2].onPick(target);
  });
};

const folk = (id: string) =>
  ({ key: `edge-1\nthread\n${id}`, kind: "folk" }) satisfies Target;

const rowNamed = (title: string) =>
  [...document.querySelectorAll<HTMLElement>("[data-row]")].find(
    (row) => row.querySelector(".factory-title")?.textContent === title
  );

const isOpenRow = (title: string) =>
  rowNamed(title)?.getAttribute("aria-expanded");

const waiting = (id: string, hour: number) =>
  thread(id, { status: "waiting", updatedAt: `2026-12-02T0${hour}:00:00Z` });

const showOpen = async (machines: readonly Machine[]) => {
  await show(machines);
  await until(isWorldOpen);
};

describe("the world and the list", () => {
  const TWO = [atWork("edge-1", [thread("1"), thread("2")])];

  test("a row that opens sends the camera to its agent, and back when it closes", async () => {
    await showOpen(TWO);

    const look = spyOn(openWorld(), "look");

    await settledStep(() => {
      rowNamed("Work 2")?.click();
    });
    expect(look).toHaveBeenLastCalledWith(folk("2"));
    await settledStep(() => {
      rowNamed("Work 2")?.click();
    });
    expect(look).toHaveBeenLastCalledWith(null);
  });

  test("an agent that is pressed opens its row, and Escape closes it", async () => {
    await showOpen(TWO);
    await presses(folk("1"));
    expect(isOpenRow("Work 1")).toBe("true");
    await key("Escape");
    expect(isOpenRow("Work 1")).toBe("false");
  });

  test("an agent the filter leaves out brings back all the work", async () => {
    location.hash = "#/agents?status=blocked";
    await showOpen([atWork("edge-1", [thread("1"), waiting("2", 2)])]);
    expect(rowNamed("Work 1")).toBeUndefined();
    await presses(folk("1"));
    expect(location.hash).toBe("#/agents");
  });

  test("an agent that needs a person comes to the card when it is pressed", async () => {
    await showOpen([
      atWork(
        "edge-1",
        [1, 2, 3].map((at) => waiting(`${at}`, at))
      ),
    ]);
    expect(said("article h3")).toBe("Work 1");
    await presses(folk("3"));
    expect(said("article h3")).toBe("Work 3");
  });

  test("a stall and a station that are pressed show their work, at an address of its own", async () => {
    await showOpen(TWO);
    await presses({ id: "machine:edge-1", kind: "place" });
    expect(location.hash).toBe("#/agents?machine=edge-1");
    await presses({ id: "merged", kind: "place" });
    expect(location.hash).toBe("#/agents?at=merged");
  });
});

const POLL_MS = 15_000;
const HOURS_MS = 3 * 60 * 60 * 1000;

const mergedUnder = (most: number) => [
  atWork(
    "edge-1",
    Array.from({ length: 12 }, (_, at) =>
      at < most
        ? thread(`${at}`, {
            pullRequest: { number: 7, state: "merged" },
            status: "idle",
          })
        : thread(`${at}`)
    )
  ),
];

const walkersAfter = async (most: number, after = POLL_MS) => {
  const shows = spyOn(openWorld(), "show");

  await show(mergedUnder(most), after);

  const change = shows.mock.calls.at(-1)?.[1];

  shows.mockRestore();

  return change === "cut"
    ? change
    : [...(change?.walks ?? [])].map((each) => each.split("\n").at(-1));
};

describe("a walk in the world", () => {
  test("is for those whose work moved on, and for nobody when more did than an eye follows", async () => {
    await showOpen(mergedUnder(0));
    expect(await walkersAfter(1)).toEqual(["0"]);
    expect(await walkersAfter(5)).toHaveLength(4);
    expect(await walkersAfter(10)).toEqual([]);
  });

  test("is not there on a report that comes hours after the one before", async () => {
    await showOpen(mergedUnder(0));
    expect(await walkersAfter(1, HOURS_MS)).toBe("cut");
  });

  test("is not there for what changed while the tab was in the back", async () => {
    await showOpen(mergedUnder(0));
    document.dispatchEvent(new Event("visibilitychange"));
    expect(await walkersAfter(1)).toBe("cut");
    expect(await walkersAfter(2)).toEqual(["1"]);
  });

  test("never holds up the card or the list, which have changed by the time it starts", async () => {
    await showOpen([atWork("edge-1", [waiting("1", 1), waiting("2", 2)])]);
    await show(
      [
        atWork("edge-1", [
          thread("1", {
            pullRequest: { number: 7, state: "merged" },
            status: "idle",
          }),
          waiting("2", 2),
        ]),
      ],
      POLL_MS
    );
    expect(said("article h3")).toBe("Work 2");
    expect(rowNamed("Work 1")?.textContent).toContain("Merged");
  });
});
