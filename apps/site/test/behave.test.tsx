import {
  afterEach,
  beforeEach,
  describe,
  expect,
  jest,
  spyOn,
  test,
} from "bun:test";
import { readFileSync } from "node:fs";
import { setImmediate as settled } from "node:timers/promises";

import type { ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { CopyCommand } from "@/components/copy";
import { Stage } from "@/components/stage";
import { behave, isOnScreen, playerOf } from "@/lib/behave";
import { INSTALL } from "@/lib/content";
import { BEATS } from "@/lib/story";

import { openPage } from "./dom";

openPage();

const LOOP_MS = BEATS.reduce((sum, { ms }) => sum + ms, 0);

const query = (selector: string) => {
  const found = document.querySelector<HTMLElement>(selector);

  if (found === null) {
    throw new Error(`Nothing on the page is ${selector}`);
  }

  return found;
};

const draw = (element: ReactElement) => {
  const drawn = new DOMParser().parseFromString(
    renderToStaticMarkup(element),
    "text/html"
  );

  document.body.replaceChildren(...drawn.body.children);
};

const beat = () => query("[data-stage]").dataset.beat;

const isShown = (part: Element) => !part.matches("[data-beats]:not([data-on])");

const shown = () => [...document.querySelectorAll("[data-beats]")].map(isShown);

const isInView = (part: Element): boolean =>
  isShown(part) &&
  (part.parentElement === null || isInView(part.parentElement));

beforeEach(() => {
  jest.useFakeTimers();
});

afterEach(() => {
  jest.useRealTimers();
  document.body.replaceChildren();
});

describe("the hero's picture", () => {
  let change: ReturnType<typeof playerOf>;

  beforeEach(() => {
    draw(<Stage />);
    change = playerOf(query("[data-picture]"));
  });

  test("plays every beat in order, and comes back to what the HTML showed", () => {
    const first = shown();
    const seen: (string | undefined)[] = [];

    change({ onScreen: true });

    for (const { ms } of BEATS) {
      seen.push(beat());
      jest.advanceTimersByTime(ms);
    }

    expect(seen).toEqual(BEATS.map(({ name }) => name));
    expect(beat()).toBe("live");
    expect(shown()).toEqual(first);
  });

  test("points only at things the beat shows", () => {
    const pointedAt: { cursor: string; inView: boolean }[] = [];

    change({ onScreen: true });

    for (const { cursor, ms } of BEATS) {
      if (cursor !== null) {
        const target = query(`[data-target="${cursor}"]`);

        pointedAt.push({ cursor, inView: isInView(target) });
      }

      jest.advanceTimersByTime(ms);
    }

    expect(pointedAt.length).toBeGreaterThan(0);
    expect(pointedAt.filter(({ inView }) => !inView)).toEqual([]);
  });

  test.each([
    ["off screen", { onScreen: false }],
    ["in a tab behind", { tabHidden: true }],
    ["for a person who asks for less motion", { lessMotion: true }],
  ])("runs no timer %s", (_, left) => {
    change({ onScreen: true });
    jest.advanceTimersByTime(LOOP_MS / 2);
    expect(jest.getTimerCount()).toBeGreaterThan(0);

    change(left);

    const held = beat();

    expect(jest.getTimerCount()).toBe(0);
    expect(query("[data-stage]").matches("[data-held]")).toBe(true);
    jest.advanceTimersByTime(LOOP_MS);
    expect(beat()).toBe(held);
  });

  test("shows the live project, and no button, to a person who asks for less motion", () => {
    const first = shown();

    change({ onScreen: true });
    jest.advanceTimersByTime(LOOP_MS / 2);
    change({ lessMotion: true });

    expect(beat()).toBe("live");
    expect(shown()).toEqual(first);
    expect(query("[data-play]").hidden).toBe(true);
  });

  test("has a button that stops every timer, and is named for what a press does", () => {
    const button = query("[data-play]");

    change({ onScreen: true });
    expect(button.hidden).toBe(false);
    expect(button.getAttribute("aria-label")).toBe("Pause the picture");

    button.click();
    expect(button.getAttribute("aria-label")).toBe("Play the picture");
    expect(jest.getTimerCount()).toBe(0);

    button.click();
    expect(button.getAttribute("aria-label")).toBe("Pause the picture");
    expect(jest.getTimerCount()).toBeGreaterThan(0);
  });
});

describe("the picture on the page", () => {
  const { device } = window.happyDOM.settings;

  afterEach(() => {
    device.prefersReducedMotion = "no-preference";
  });

  test("is watched for whether it is on screen", () => {
    const observe = spyOn(IntersectionObserver.prototype, "observe");

    draw(<Stage />);
    behave();

    expect(observe.mock.calls).toEqual([[query("[data-picture]")]]);
    observe.mockRestore();
  });

  test("goes by the newest of several reports", () => {
    const [on, off] = [{ isIntersecting: true }, { isIntersecting: false }];

    expect(isOnScreen([off, on])).toBe(true);
    expect(isOnScreen([on, off])).toBe(false);
    expect(isOnScreen([])).toBe(false);
  });

  test.each(["no-preference", "reduce"] as const)(
    "offers its button by what the person asked for before it loaded: %s",
    (asked) => {
      device.prefersReducedMotion = asked;
      draw(<Stage />);
      behave();

      expect(query("[data-play]").hidden).toBe(asked === "reduce");
    }
  );

  test("shows the parts of its beat, and hides the rest", () => {
    const css = readFileSync(
      new URL("../app/globals.css", import.meta.url),
      "utf-8"
    );

    const style = document.createElement("style");

    style.textContent = css.slice(
      css.indexOf("\n[data-beats] {"),
      css.indexOf("\n[data-cursor] {")
    );
    draw(<Stage />);
    document.body.append(style);

    const drawn = [...document.querySelectorAll("[data-beats]")].map((part) => {
      const { opacity, visibility } = getComputedStyle(part);

      return { isOn: part.matches("[data-on]"), opacity, visibility };
    });

    expect(drawn.filter(({ isOn }) => isOn).length).toBeGreaterThan(0);

    for (const { isOn, opacity, visibility } of drawn) {
      expect(visibility).toBe(isOn ? "visible" : "hidden");
      expect(isOn ? opacity : "1").toBe("1");
    }
  });
});

const setClipboard = async (state: "denied" | "granted") => {
  const permission: PermissionDescriptor = { name: "notifications" };

  Object.assign(permission, { name: "clipboard-write" });
  Object.assign(await navigator.permissions.query(permission), { state });
};

const press = async () => {
  query("button").click();
  await settled();
};

const said = () => query("output").textContent;

describe("the copy button", () => {
  beforeEach(() => {
    draw(<CopyCommand command={INSTALL} />);
    behave();
  });

  test("shows once the script is there to answer it", () => {
    expect(query("[data-copy]").matches("[data-ready]")).toBe(true);
    draw(<CopyCommand command={INSTALL} />);
    expect(query("[data-copy]").matches("[data-ready]")).toBe(false);
    expect(query("button").className).toContain(
      "group-not-data-ready/copy:invisible"
    );
  });

  test("copies the command alone, says so, and then says nothing", async () => {
    await setClipboard("granted");
    await press();

    expect(await navigator.clipboard.readText()).toBe(INSTALL);
    expect(said()).toBe("Copied the install command");

    jest.advanceTimersByTime(5000);
    expect(said()).toBe("");
  });

  test("keeps a copy the browser refused on screen until the next press", async () => {
    await setClipboard("denied");
    await press();
    expect(said()).toContain("Could not copy");

    jest.advanceTimersByTime(60_000);
    expect(said()).toContain("Could not copy");
    expect(query("[data-copy]").dataset.said).toBe("failed");

    await setClipboard("granted");
    await press();
    expect(query("[data-copy]").dataset.said).toBe("copied");
    expect(said()).toBe("Copied the install command");
  });
});
