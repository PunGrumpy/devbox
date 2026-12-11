import { describe, expect, test } from "bun:test";

import { SPANS } from "@/lib/usage";
import { createPreference } from "@/lib/view";

const KEY = "devbox.span";

const spanPreference = (storage: () => Pick<Storage, "getItem" | "setItem">) =>
  createPreference(storage, KEY, SPANS);

const memoryStorage = () => {
  const items = new Map<string, string>();

  return {
    getItem: (key: string) => items.get(key) ?? null,
    setItem: (key: string, value: string) => {
      items.set(key, value);
    },
  };
};

const blockedStorage = () => ({
  getItem: () => {
    throw new Error("storage is off");
  },
  setItem: () => {
    throw new Error("storage is off");
  },
});

describe("a remembered choice, as the Usage chart keeps its span", () => {
  test("holds the first option until the browser picks another", () => {
    const preference = spanPreference(memoryStorage);

    expect(preference.get()).toBe("day");
    expect(preference.getServer()).toBe("day");
  });

  test("a choice outlives the page that made it", () => {
    const storage = memoryStorage();

    spanPreference(() => storage).choose("week");

    expect(spanPreference(() => storage).get()).toBe("week");
  });

  test("a choice stored before this page loaded holds", () => {
    const storage = memoryStorage();
    storage.setItem(KEY, "week");

    expect(spanPreference(() => storage).get()).toBe("week");
  });

  test("tells its listeners when the choice changes, and stops when asked", () => {
    const storage = memoryStorage();
    const preference = spanPreference(() => storage);
    const heard: string[] = [];

    const stop = preference.subscribe(() => {
      heard.push(preference.get());
    });

    preference.choose("week");
    stop();
    preference.choose("day");

    expect(heard).toEqual(["week"]);
  });

  test("with storage blocked, the choice still holds on this page", () => {
    const preference = spanPreference(blockedStorage);

    expect(preference.get()).toBe("day");

    preference.choose("week");

    expect(preference.get()).toBe("week");
  });

  test("ignores a stored value that is not one of its options", () => {
    const storage = memoryStorage();
    storage.setItem(KEY, "year");

    expect(spanPreference(() => storage).get()).toBe("day");
  });
});
