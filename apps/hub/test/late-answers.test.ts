import { afterAll, describe, expect, test } from "bun:test";
import { setImmediate as answered } from "node:timers/promises";

import { GlobalRegistrator } from "@happy-dom/global-registrator";

import type { FetchLike } from "@/lib/auth";
import { createMeStore } from "@/lib/me-store";
import { createPeopleStore } from "@/lib/people-store";
import { createProjectsStore } from "@/lib/projects-store";
import { createRecordStore } from "@/lib/record-store";

import { project } from "./support/projects";
import { change } from "./support/record";

GlobalRegistrator.register({ url: "https://hub.example.com/" });

afterAll(async () => {
  await GlobalRegistrator.unregister();
});

const onSignedOut = () => {
  throw new Error("Nobody signed out.");
};

const person = (login: string) => ({ login, id: "4242", role: "owner" });

const STORES = {
  me: (request: FetchLike) => {
    const store = createMeStore(request);

    return { ...store, shown: () => store.getState().user?.login };
  },
  people: (request: FetchLike) => {
    const store = createPeopleStore(request, onSignedOut);

    return { ...store, shown: () => store.getState().rows?.[0]?.login };
  },
  projects: (request: FetchLike) => {
    const store = createProjectsStore(request);

    return { ...store, shown: () => store.getState().projects?.[0]?.name };
  },
  record: (request: FetchLike) => {
    const store = createRecordStore(request);

    return { ...store, shown: () => store.getState().rows?.[0]?.machine };
  },
};

const SAYS = {
  me: (word: string) => ({
    signIn: "ready",
    user: { ...person(word), image: null, name: "" },
  }),
  people: (word: string) => ({ people: [person(word)] }),
  projects: (word: string) => ({ projects: [project(word)] }),
  record: (word: string) => ({
    next: null,
    rows: [change(1, { machine: word })],
  }),
};

const opened = (name: keyof typeof STORES) => {
  const asked: ((response: Response) => void)[] = [];

  const store = STORES[name](async () => {
    const { promise, resolve } = Promise.withResolvers<Response>();

    asked.push(resolve);

    return await promise;
  });

  let told = 0;

  const stop = store.subscribe(() => {
    told += 1;
  });

  return {
    stop,
    ask: () => {
      void store.refresh();
    },
    asked: () => asked.length,
    fails: async (at: number) => {
      asked[at]?.(Response.json({ error: "Not now." }, { status: 503 }));
      await answered();
    },
    says: async (at: number, word: string) => {
      asked[at]?.(Response.json(SAYS[name](word)));
      await answered();
    },
    shown: store.shown,
    told: () => told,
  };
};

describe.each(["me", "people", "projects", "record"] as const)(
  "what the hub says of %s",
  (name) => {
    test("shows once it lands, though the page asked again meanwhile", async () => {
      const page = opened(name);

      page.ask();
      expect(page.asked()).toBe(2);

      await page.says(0, "first");
      expect(page.shown()).toBe("first");
      expect(page.told()).toBe(1);
      page.stop();
    });

    test("shows though the hub failed what was asked after it", async () => {
      const page = opened(name);

      page.ask();
      await page.fails(1);
      await page.says(0, "first");
      expect(page.shown()).toBe("first");
      page.stop();
    });

    test("never gives way to what it said before", async () => {
      const page = opened(name);

      page.ask();
      await page.says(1, "second");
      await page.says(0, "first");
      expect(page.shown()).toBe("second");
      page.stop();
    });

    test("is dropped when it lands after everybody left", async () => {
      const page = opened(name);

      page.stop();
      await page.says(0, "first");
      expect(page.shown()).toBeUndefined();
    });
  }
);
