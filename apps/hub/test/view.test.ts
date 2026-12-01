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

const narrow = () => true;

describe("view preference", () => {
  test("shows the table until the browser picks another view", () => {
    const preference = createViewPreference(memoryStorage);

    expect(preference.getView()).toBe("table");
    expect(preference.getServerView()).toBe("table");
  });

  test("shows cards first on a narrow screen, and a saved choice still wins", () => {
    const storage = memoryStorage();

    expect(createViewPreference(() => storage, narrow).getView()).toBe("cards");

    storage.setItem("devbox.view", "table");

    expect(createViewPreference(() => storage, narrow).getView()).toBe("table");
  });

  test("a choice outlives the page that made it", () => {
    const storage = memoryStorage();

    createViewPreference(() => storage).choose("cards");

    expect(createViewPreference(() => storage).getView()).toBe("cards");
  });

  test("a browser that chose cards before the table became the default keeps cards", () => {
    const storage = memoryStorage();
    storage.setItem("devbox.view", "cards");

    expect(createViewPreference(() => storage).getView()).toBe("cards");
  });

  test("tells its listeners when the view changes, and stops when asked", () => {
    const storage = memoryStorage();
    const preference = createViewPreference(() => storage);
    const heard: string[] = [];

    const stop = preference.subscribe(() => {
      heard.push(preference.getView());
    });

    preference.choose("cards");
    stop();
    preference.choose("table");

    expect(heard).toEqual(["cards"]);
  });

  test("with storage blocked, the choice still holds on this page", () => {
    const preference = createViewPreference(blockedStorage);

    expect(preference.getView()).toBe("table");

    preference.choose("cards");

    expect(preference.getView()).toBe("cards");
  });

  test("ignores a stored value that is not a view", () => {
    const storage = memoryStorage();
    storage.setItem("devbox.view", "grid");

    expect(createViewPreference(() => storage).getView()).toBe("table");
  });
});
