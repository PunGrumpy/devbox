import { jest } from "bun:test";

import type { FetchLike } from "@/lib/auth";
import { createMeStore } from "@/lib/me-store";
import { createPeopleStore } from "@/lib/people-store";
import { createProjectsStore } from "@/lib/projects-store";
import { createRecordStore } from "@/lib/record-store";

import { firstBroken } from "../../../../packages/cli/test/search/search";
import type {
  Random,
  Search,
} from "../../../../packages/cli/test/search/search";
import { project } from "../support/projects";
import { change } from "../support/record";
import { alone, inWindow, untilSettled } from "./browser";

const SECOND = 1000;
const START = Date.parse("2026-12-02T10:00:00Z");
const STORES = ["me", "people", "projects", "record"] as const;

type StoreName = (typeof STORES)[number];

type AnswersStep =
  | { readonly do: "answer"; readonly at: number; readonly works: boolean }
  | { readonly do: "ask" }
  | { readonly do: "change" }
  | { readonly do: "leave" }
  | { readonly do: "open"; readonly store: StoreName }
  | { readonly do: "wait"; readonly ms: number };

const personOf = (login: string) => ({
  id: "4242",
  isFixed: false,
  role: "owner",
  login,
});

const BODY = {
  me: (version: number) => ({
    signIn: "ready",
    user: { ...personOf(`v-${version}`), image: null, name: "" },
  }),
  people: (version: number) => ({ people: [personOf(`v-${version}`)] }),
  projects: (version: number) => ({ projects: [project(`v-${version}`)] }),
  record: (version: number) => ({ next: null, rows: [change(version)] }),
} satisfies Record<StoreName, (version: number) => object>;

const versionIn = (name = "v-0") => Number(name.slice(2));

const onSignedOut = () => {
  throw new Error("Nobody signed out.");
};

const OPEN = {
  me: (request: FetchLike) => {
    const store = createMeStore(request);

    return { ...store, shown: () => versionIn(store.getState().user?.login) };
  },
  people: (request: FetchLike) => {
    const store = createPeopleStore(request, onSignedOut);

    return {
      ...store,
      shown: () => versionIn(store.getState().rows?.[0]?.login ?? undefined),
    };
  },
  projects: (request: FetchLike) => {
    const store = createProjectsStore(request, { onSignedOut });

    return {
      ...store,
      shown: () => versionIn(store.getState().projects?.[0]?.name),
    };
  },
  record: (request: FetchLike) => {
    const store = createRecordStore(request, { onSignedOut });

    return { ...store, shown: () => store.getState().rows?.[0]?.id ?? 0 };
  },
} as const;

interface Waiting {
  readonly give: (works: boolean) => void;
  readonly version: number;
}

const REST_MS = 61 * SECOND;

const createWorld = (name: StoreName) => {
  let version = 1;
  let waiting: readonly Waiting[] = [];

  const store = OPEN[name](async () => {
    const said = version;
    const { promise, reject, resolve } = Promise.withResolvers<Response>();

    waiting = [
      ...waiting,
      {
        give: (works) => {
          if (works) {
            resolve(Response.json(BODY[name](said)));
          } else {
            reject(new TypeError("fetch failed"));
          }
        },
        version: said,
      },
    ];

    return await promise;
  });

  const listen = () => {
    store.getState();
  };

  let leave = store.subscribe(listen);

  return {
    answer: (at: number, works: boolean) => {
      const one = waiting[at];

      waiting = waiting.filter((each) => each !== one);
      one?.give(works);

      return works ? (one?.version ?? 0) : 0;
    },
    answerAll: () => {
      for (const each of waiting) {
        each.give(true);
      }

      waiting = [];
    },
    ask: () => {
      void store.refresh();
    },
    change: () => {
      version += 1;
    },
    close: () => {
      leave();
    },
    reopen: () => {
      leave();
      waiting = [];
      leave = store.subscribe(listen);
    },
    isCurrent: () => store.shown() === version,
    shown: store.shown,
  };
};

type World = ReturnType<typeof createWorld>;

const act = (world: World, step: AnswersStep) => {
  switch (step.do) {
    case "answer": {
      return world.answer(step.at, step.works);
    }

    case "ask": {
      world.ask();
      break;
    }

    case "change": {
      world.change();
      break;
    }

    case "leave": {
      world.reopen();
      break;
    }

    case "open": {
      break;
    }

    case "wait": {
      jest.advanceTimersByTime(step.ms);
      break;
    }

    default: {
      return step satisfies never;
    }
  }

  return 0;
};

const rest = async (world: World) => {
  world.answerAll();
  await untilSettled();
  jest.advanceTimersByTime(REST_MS);
  world.answerAll();
  await untilSettled();

  return world.isCurrent()
    ? null
    : "a page left open never shows what changed since";
};

const stepOf = (random: Random) =>
  random.pick<() => AnswersStep>([
    () => ({
      at: random.int(3),
      do: "answer",
      works: random.chance(0.8),
    }),
    () => ({ do: "ask" }),
    () => ({ do: "change" }),
    () => ({ do: "leave" }),
    () => ({ do: "wait", ms: random.pick([SECOND, 16 * SECOND, 61 * SECOND]) }),
  ])();

/**
 * The stores the page reads its lists from, while the hub's answers come late, in any order or not
 * at all. What an answer said shows once it lands, however many were asked for after it, and what
 * shows never gives way to what the hub said before. A page left open comes to show what changed.
 */
export const answers: Search<AnswersStep> = {
  broken: async (steps) =>
    await alone(async () => {
      await inWindow();
      jest.useFakeTimers({ now: START });

      const opened = steps.find((step) => step.do === "open");
      const world = createWorld(opened?.store ?? "projects");

      try {
        const why = await firstBroken(steps, async (step) => {
          const before = world.shown();
          const said = act(world, step);

          await untilSettled();

          const now = world.shown();

          if (step.do !== "leave" && now < before) {
            return "what the hub said before took the place of what it said since";
          }

          return now < said
            ? "an answer landed and the page never showed it"
            : null;
        });

        return why ?? (await rest(world));
      } finally {
        world.close();
        jest.useRealTimers();
      }
    }),
  steps: (random) => [
    { do: "open", store: random.pick(STORES) },
    ...Array.from({ length: 3 + random.int(12) }, () => stepOf(random)),
  ],
};
