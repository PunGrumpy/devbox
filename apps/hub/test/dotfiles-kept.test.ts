import { afterEach, describe, expect, test } from "bun:test";

import { NO_EDITS, NOTHING, withFile, withName } from "@/lib/dotfiles-draft";
import type { Edits } from "@/lib/dotfiles-draft";
import { draftPlace, forgetDrafts } from "@/lib/dotfiles-forget";
import { createDrafts, NEW_SET } from "@/lib/dotfiles-kept";

const ACCOUNT = "4242";
const SET = "4a1f0c9e27b3";
const LINE = "export API_TOKEN=made-up-words";
const KEY = ["ghp", "A1b2C3d4".repeat(4)].join("_");

const memory = (most = Infinity) => {
  const held = new Map<string, string>();

  return {
    held,
    places: () => ({
      key: (index: number) => [...held.keys()][index] ?? null,
      length: held.size,
      removeItem: (place: string) => {
        held.delete(place);
      },
    }),
    storage: () => ({
      getItem: (place: string) => held.get(place) ?? null,
      removeItem: (place: string) => {
        held.delete(place);
      },
      setItem: (place: string, text: string) => {
        if (text.length > most) {
          throw new DOMException("full", "QuotaExceededError");
        }

        held.set(place, text);
      },
    }),
  };
};

const tab = (
  { storage }: Pick<ReturnType<typeof memory>, "storage">,
  account: () => string | null = () => ACCOUNT
) => {
  const page = new EventTarget();

  const drafts = createDrafts({
    account,
    storage,
    delayMs: 60_000,
    page: () => page,
    wasIn: () => "true\n",
  });

  return {
    drafts,
    leave: () => {
      const leaving = new Event("beforeunload", { cancelable: true });
      page.dispatchEvent(leaving);

      return leaving.defaultPrevented ? "asked" : "left";
    },
  };
};

const typed = (path: string, text: string) => (edits: Edits) =>
  withFile(NOTHING, edits, path, { text, runs: false });

afterEach(() => {
  forgetDrafts(null);
});

describe("what a person did not save", () => {
  test("is there again after a reload", () => {
    const browser = memory();
    const first = tab(browser);
    first.drafts.change(SET, 12, typed("__proto__", "one\n"));
    first.drafts.change(SET, 13, typed(".zshrc", "two\n"));
    first.drafts.change(SET, 13, (edits) => withName(NOTHING, edits, "งาน"));

    expect(first.leave()).toBe("left");
    const draft = tab(browser).drafts.get(SET);
    expect(draft).toEqual(first.drafts.get(SET));
    expect(draft?.from).toBe(12);
    expect(draft?.edits.files.size).toBe(2);
  });

  test.each([
    ["a setup the hub does not have yet", NEW_SET, null],
    ["the first files of a setup", SET, 0],
  ])("is there with nothing in it where it is %s", (_, id, from) => {
    const browser = memory();
    const first = tab(browser);
    first.drafts.set(id, { edits: NO_EDITS, from });

    expect(first.leave()).toBe("left");
    expect(tab(browser).drafts.get(id)).toEqual({ edits: NO_EDITS, from });
  });

  test("is gone from the browser once nothing of it is left", () => {
    const browser = memory();
    const { drafts } = tab(browser);
    drafts.change(SET, 12, typed(".zshrc", "one\n"));
    drafts.flush();
    expect(browser.held.size).toBe(1);
    drafts.change(SET, 12, () => NO_EDITS);
    drafts.flush();
    expect(drafts.get(SET)).toBeNull();
    expect(browser.held.size).toBe(0);
  });

  test.each([
    ["a line that may be one", LINE],
    ["a key", `export GH=${KEY}`],
  ])("never reaches the browser's storage with %s", (_, line) => {
    const browser = memory();
    const first = tab(browser);
    first.drafts.change(SET, 12, typed(".zshrc", `true\n${line}\n`));
    first.drafts.change(SET, 12, typed(".tmux.conf", "set -g mouse on\n"));

    expect(first.leave()).toBe("asked");
    expect([...browser.held.values()].join("\n")).not.toContain(line);
    const kept = tab(browser).drafts.get(SET);
    expect([...(kept?.edits.files.keys() ?? [])]).toEqual([".tmux.conf"]);
    expect(first.drafts.get(SET)?.edits.files.size).toBe(2);
  });

  test("reaches it once the person said that the line is none", () => {
    const browser = memory();
    const first = tab(browser);
    first.drafts.change(SET, 12, typed(".zshrc", `true\n${LINE}\n`));
    first.drafts.change(SET, 12, (edits) => ({
      ...edits,
      fine: new Map([[".zshrc", [LINE]]]),
    }));

    expect(first.leave()).toBe("left");
    expect(tab(browser).drafts.get(SET)).toEqual(first.drafts.get(SET));
  });

  test("stays in the page when the browser has no room", () => {
    const first = tab(memory(100));
    first.drafts.change(SET, 12, typed(".zshrc", "x".repeat(200)));

    expect(first.leave()).toBe("asked");
    expect(first.drafts.get(SET)?.edits.files.size).toBe(1);
  });

  test("stays in the page of a browser that keeps nothing", () => {
    const first = tab({
      storage: () => {
        throw new DOMException("no", "SecurityError");
      },
    });

    first.drafts.change(SET, 12, typed(".zshrc", "one\n"));

    expect(first.leave()).toBe("asked");
    expect(first.drafts.get(SET)?.edits.files.size).toBe(1);
  });

  test("is not read by another account, nor before the hub said which", () => {
    const browser = memory();
    const first = tab(browser);
    first.drafts.change(SET, 12, typed(".zshrc", "one\n"));
    first.drafts.flush();
    let account: string | null = null;
    const late = tab(browser, () => account);

    expect(tab(browser, () => "5151").drafts.get(SET)).toBeNull();
    expect(late.drafts.get(SET)).toBeNull();
    account = ACCOUNT;
    expect(late.drafts.get(SET)).toEqual(first.drafts.get(SET));
  });

  test("is kept for whoever typed it when the session ends before it is written", () => {
    const browser = memory();
    let account: string | null = ACCOUNT;
    const first = tab(browser, () => account);
    first.drafts.change(SET, 12, typed(".zshrc", "one\n"));
    account = null;

    expect(first.leave()).toBe("left");
    expect(tab(browser).drafts.get(SET)).toEqual(first.drafts.get(SET));
  });

  test("is thrown away when it is not one this page wrote", () => {
    const browser = memory();
    browser.held.set(draftPlace(ACCOUNT, SET), '{"files":"x"}');
    expect(tab(browser).drafts.get(SET)).toBeNull();
    browser.held.set(draftPlace(ACCOUNT, "b"), "{");
    expect(tab(browser).drafts.get("b")).toBeNull();
  });
});

describe("who is signed in", () => {
  const mine = draftPlace(ACCOUNT, SET);
  const theirs = draftPlace("42", SET);

  const full = () => {
    const browser = memory();

    for (const place of [mine, theirs, "other"]) {
      browser.held.set(place, "{}");
    }

    return browser;
  };

  test("keeps their own and nobody else's", () => {
    const { held, places } = full();
    forgetDrafts(ACCOUNT, places);
    expect([...held.keys()]).toEqual([mine, "other"]);
  });

  test("signs out, and nothing is left in the browser or the page", () => {
    const { drafts } = tab(memory());
    const { held, places } = full();
    drafts.change(SET, 12, typed(".zshrc", "one\n"));
    forgetDrafts(null, places);
    expect([...held.keys()]).toEqual(["other"]);
    expect(drafts.get(SET)).toBeNull();
  });
});
