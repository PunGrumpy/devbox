import { describe, expect, test } from "bun:test";

import { createViewPreference } from "@/lib/view";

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

describe("view preference", () => {
  test("shows cards until the browser picks another view", () => {
    const preference = createViewPreference(memoryStorage);

    expect(preference.getView()).toBe("cards");
    expect(preference.getServerView()).toBe("cards");
  });

  test("a choice outlives the page that made it", () => {
    const storage = memoryStorage();

    createViewPreference(() => storage).choose("table");

    expect(createViewPreference(() => storage).getView()).toBe("table");
  });

  test("tells its listeners when the view changes, and stops when asked", () => {
    const storage = memoryStorage();
    const preference = createViewPreference(() => storage);
    const heard: string[] = [];

    const stop = preference.subscribe(() => {
      heard.push(preference.getView());
    });

    preference.choose("table");
    stop();
    preference.choose("cards");

    expect(heard).toEqual(["table"]);
  });

  test("with storage blocked, the choice still holds on this page", () => {
    const preference = createViewPreference(blockedStorage);

    expect(preference.getView()).toBe("cards");

    preference.choose("table");

    expect(preference.getView()).toBe("table");
  });

  test("ignores a stored value that is not a view", () => {
    const storage = memoryStorage();
    storage.setItem("devbox.view", "grid");

    expect(createViewPreference(() => storage).getView()).toBe("cards");
  });
});
