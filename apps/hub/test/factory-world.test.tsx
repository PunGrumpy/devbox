import { afterEach, describe, expect, jest, test } from "bun:test";

import { button, press } from "./support/buttons";
import {
  cards,
  find,
  giveCard,
  isWorldOpen,
  leave,
  leftBehind,
  letCome,
  show,
  startOver,
  until,
} from "./support/factory-page";
import { settledStep } from "./support/step";

const COMES_BACK_MS = 8000;

afterEach(async () => {
  jest.useRealTimers();
  await startOver();
});

describe("the world on the Factory page", () => {
  test("is the plan while its code does not come, and is there once a person asks again", async () => {
    letCome(false);
    await show();
    await until(() => find(".factory-floor") !== null);
    expect(find(".factory-side output")?.textContent).toStartWith(
      "The world did not load, so this is the plan."
    );
    letCome(true);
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
    expect(button("See all")).toBeUndefined();
    await settledStep(() => {
      find("[data-row]")?.click();
    });
    expect(button("See all")).toBeDefined();
    await press("See all");
    expect(button("See all")).toBeUndefined();
    expect(document.activeElement).toBe(find('[data-place="machine:edge-1"]'));
  });

  test("is the plan in a browser without graphics, until that has them", async () => {
    giveCard(false);
    await show();
    await until(() => find(".factory-floor") !== null);
    expect(find(".factory-side output")?.textContent).toStartWith(
      "This browser cannot draw the world now, so this is the plan."
    );
    expect(find("canvas")).toBeNull();
    giveCard(true);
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
