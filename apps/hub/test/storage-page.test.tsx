import { afterEach, describe, expect, test } from "bun:test";

import type { Storage } from "@/lib/machines";
import { hrefOf } from "@/lib/route";

import { allowing, machine } from "./support/machine";
import { settle, step } from "./support/step";
import { LIST, storing } from "./support/storage";
import { fresh, OLD, RUN, storagePage } from "./support/storage-page";

const {
  buttons,
  cleared,
  ends,
  fails,
  forget,
  looked,
  main,
  named,
  open,
  press,
  refuses,
  text,
} = storagePage();

afterEach(forget);

const boxes = () => [
  ...(main()?.querySelectorAll<HTMLInputElement>('[type="checkbox"]') ?? []),
];

const namesOf = (each: Element) => each.getAttribute("aria-label") ?? "";

const openers = () =>
  buttons().filter(
    (each) =>
      each.hasAttribute("aria-expanded") && namesOf(each).startsWith("Show")
  );

const box = (name: string) =>
  boxes().find((each) => namesOf(each).startsWith(name));

const gone = (over: Partial<NonNullable<Storage["last"]>> = {}) =>
  ({
    at: new Date().toISOString(),
    back: 9e9,
    run: RUN,
    stayed: [],
    stayedCount: 0,
    went: [
      { back: 6e9, count: 3, kind: "worktrees" },
      { back: 3e9, count: 2, kind: "bun" },
    ],
    ...over,
  }) satisfies Storage["last"];

describe("the page of what can come back", () => {
  test("leads to the way to add a machine while none runs devbox", async () => {
    await open([machine("edge-7", { spoke: null })]);

    expect(text()).toContain("No machine here runs devbox yet");
    expect(
      main()?.querySelector(`a[href="${hrefOf({ kind: "provision" })}"]`)
        ?.textContent
    ).toBe("New machine");
  });

  test("says how much of a machine can, what goes and what stays with why", async () => {
    await open([fresh()]);

    expect(text()).toContain("10 GB can come back");
    expect(text()).toContain("3 finished worktrees");
    expect(text()).toContain("Package caches");
    expect(text()).toContain(
      "2 worktreesHold work that is not in the default branch"
    );
    expect(named("Clear 10 GB")).toBeDefined();
  });

  test("has a box for each thing that goes and none for what stays", async () => {
    const each = fresh();

    await open([each]);

    expect(boxes().map(namesOf)).toEqual([
      `All of ${each.name}, 10 GB`,
      `3 finished worktrees on ${each.name}, 6 GB`,
      `Package caches on ${each.name}, 4 GB`,
    ]);
    expect(boxes().map(({ checked }) => checked)).toEqual([true, true, true]);
  });

  test("counts only what is ticked, and has nothing to clear without a tick", async () => {
    await open([fresh()]);
    await press(box("Package caches"));

    expect(text()).toContain("6 GB can come back");
    expect(named("Clear 6 GB")).toBeDefined();

    await press(box("3 finished worktrees"));

    const button = buttons().find(({ textContent }) =>
      textContent.startsWith("Clear")
    );

    expect(text()).toContain("Nothing is ticked.");
    expect(button?.getAttribute("aria-disabled")).toBe("true");

    await press(button);

    expect(cleared).toEqual([]);
  });

  test("clears each machine by what it said, once, and shows it as on its way", async () => {
    const [first, second] = [fresh(), fresh()];

    await open([first, second]);

    const button = named("Clear 20 GB");

    await step(() => {
      button?.click();
      button?.click();
    });
    await settle();

    expect(cleared).toEqual(
      [first, second].map(({ name }) => ({
        ask: { act: "clear", lines: ["worktrees", "bun", "npm"], list: LIST },
        name,
      }))
    );
    expect(text()).toContain("Clearing 20 GB");
    expect(text()).not.toContain("came back");
  });

  test("tells of a machine that refuses on its own card, and goes on with the other", async () => {
    const [first, second] = [fresh(), fresh()];

    refuses.add(first.name);
    await open([first, second]);
    await press(named("Clear 20 GB"));

    const cards = [
      ...(main()?.querySelectorAll("section[aria-labelledby]") ?? []),
    ].map(({ textContent }) => textContent);

    expect(cards.map((card) => card.includes(OLD))).toEqual([true, false]);
    expect(cleared).toHaveLength(2);
  });

  test("says what came back once the machine does, and what stayed with why", async () => {
    const each = fresh();

    ends.add(each.name);
    await open([each]);
    await press(named("Clear 10 GB"));
    await open([
      storing(each.name, {
        back: 1e9,
        goes: [{ back: 1e9, count: 1, kind: "npm" }],
        last: gone({
          stayed: [{ kind: "worktrees", name: "Fix the door", why: "used" }],
          stayedCount: 1,
        }),
        list: "89abcdef0123456789abcdef",
      }),
    ]);

    expect(text()).toContain("9 GB came back");
    expect(text()).toContain("1 worktree stayed");
    expect(text()).toContain("Fix the door");
  });

  test("keeps the number and each row from the press until the machine says what went", async () => {
    const each = fresh();

    ends.add(each.name);
    await open([each]);
    await press(named("Clear 10 GB"));

    expect(text()).toContain("Clearing 10 GB");
    expect(text()).toContain("Adding up what came back");
    expect(text()).toContain("3 finished worktrees");
    expect(text()).toContain("6 GB");
  });

  test("does not say it clears once the clear stopped, and has the machine look again", async () => {
    const each = fresh();

    fails.add(each.name);
    await open([each]);
    await press(named("Clear 10 GB"));

    expect(text()).toContain("What went is not known");
    expect(text()).toContain(
      `The clear on ${each.name} stopped before its end.`
    );
    expect(text()).not.toContain("Clearing");

    await press(named("Look again"));

    expect(looked).toEqual([each.name]);
    expect(text()).toContain("10 GB can come back");
  });

  test("shows a clear another person started after a reload, and does not start one", async () => {
    const each = fresh(
      { state: "clearing" },
      {
        runs: [
          {
            endedAt: null,
            id: RUN,
            startedAt: "2026-12-29T10:00:00Z",
            status: "running",
            tail: [],
            what: "clean",
          },
        ],
      }
    );

    await open([each]);

    expect(text()).toContain("Clearing");
    expect(cleared).toEqual([]);
  });

  test("shows who is no owner what can come back, and who can clear it, with no box or button", async () => {
    await open([fresh()], { role: "member" });

    expect(text()).toContain("10 GB can come back");
    expect(text()).toContain("Clearing space takes the role of owner");
    expect(boxes()).toEqual([]);
    expect(
      buttons().filter(({ textContent }) => textContent.startsWith("Clear"))
    ).toEqual([]);
  });

  test.each([
    ["is offline", { state: "offline" }, "Offline"],
    ["does not trust this hub", { spoke: "untrusted" }, "Let the hub act"],
    [
      "lets the hub ask nothing of it",
      { host: allowing("node", "journal").host },
      "This machine does not let the hub clear it.",
    ],
  ] as const)(
    "has nothing to press for a machine that %s, and says why",
    async (_, change, why) => {
      const each = fresh({}, change);

      await open([each]);

      expect(text()).toContain(each.name);
      expect(text()).toContain(why);
      expect(boxes()).toEqual([]);
      expect(
        buttons().filter(({ textContent }) => /^Clear \d/u.test(textContent))
      ).toEqual([]);
    }
  );

  test("has a row for each machine from four on, and opens one at a press", async () => {
    const all = [fresh(), fresh(), fresh(), fresh()];

    await open(all);

    expect(text()).toContain("40 GB can come back");
    expect(openers()).toHaveLength(all.length);
    expect(text()).not.toContain("Hold work that is not");

    await press(openers()[0]);

    expect(text()).toContain("Hold work that is not");
  });
});
