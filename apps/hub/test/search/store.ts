import { setImmediate as settled } from "node:timers/promises";

import { createHubStore } from "@/lib/store";

import { firstBroken } from "../../../../packages/cli/test/search/search";
import type {
  Random,
  Search,
} from "../../../../packages/cli/test/search/search";

const LONG_MS = 60_000;
const START = Date.parse("2026-12-02T10:00:00Z");

type Answers = "failed" | "lost" | "ok" | "unreadable";

export type StoreStep =
  | { readonly do: "refresh" }
  | { readonly do: "change" }
  | { readonly do: "sign-out" }
  | { readonly do: "session-ends" }
  | {
      readonly answers: Answers;
      readonly at: number;
      readonly do: "answer";
    };

const step = (random: Random) =>
  random.pick<() => StoreStep>([
    () => ({ do: "refresh" }),
    () => ({ do: "refresh" }),
    () => ({ do: "change" }),
    () => ({ do: random.pick(["sign-out", "change", "session-ends"]) }),
    () => ({
      answers: random.pick(["ok", "ok", "ok", "failed", "lost", "unreadable"]),
      at: random.int(3),
      do: "answer",
    }),
    () => ({ answers: "ok", at: random.int(3), do: "answer" }),
  ])();

const listAt = (version: number) => ({
  generatedAt: new Date(START + version).toISOString(),
  history: {
    sampleSeconds: 60,
    startedAt: new Date(START).toISOString(),
    states: {},
  },
  machines: [],
  tailscale: true,
});

interface Asked {
  readonly path: string;
  readonly reply: (response: Response) => void;
  readonly signedIn: boolean;
  readonly version: number;
}

const replyTo = ({ path, signedIn, version }: Asked, answers: Answers) => {
  if (answers === "failed" || answers === "lost") {
    return new Response(null, { status: 502 });
  }

  if (path === "/api/logout") {
    return new Response(null, { status: 204 });
  }

  if (!signedIn) {
    return Response.json({ error: "sign in" }, { status: 401 });
  }

  return answers === "ok"
    ? Response.json(listAt(version))
    : new Response("<html>");
};

const createWorld = () => {
  let version = 0;
  let changed = 0;
  let signedIn = true;
  let left = false;
  let missed = false;
  let signedOut = false;
  let denied = false;
  let asked: readonly Asked[] = [];
  let waiting = 0;

  const store = createHubStore(
    async (path) => {
      const { promise, resolve } = Promise.withResolvers<Response>();

      asked = [...asked, { reply: resolve, path, signedIn, version }];

      return await promise;
    },
    { timeoutMs: LONG_MS }
  );

  const shown = () => {
    const { snapshot } = store.getHubState();

    return snapshot === null ? null : Date.parse(snapshot.generatedAt) - START;
  };

  const follow = async (going: Promise<unknown>) => {
    waiting += 1;
    await going;
    waiting -= 1;
  };

  const change = async () => {
    version += 1;
    changed = version;
    const made = version;
    const { status } = await store.refreshAfterChange();

    missed ||=
      made === changed && status === "signed-in" && (shown() ?? 0) < made;
  };

  const signOut = async () => {
    left = await store.signOut();
    denied ||= !left && signedOut && store.getHubState().status === "signed-in";
  };

  const answer = (at: number, answers: Answers) => {
    const one = asked[at];

    if (one !== undefined) {
      asked = asked.toSpliced(at, 1);
      signedOut ||= one.path === "/api/logout" && answers !== "failed";
      signedIn &&= !signedOut;
      one.reply(replyTo(one, answers));
    }
  };

  const answerAll: () => Promise<void> = async () => {
    if (asked.length === 0) {
      return;
    }

    answer(0, "ok");
    await settled();
    await answerAll();
  };

  return {
    answer,
    answerAll,
    change: () => {
      void follow(change());
    },
    endSession: () => {
      signedIn = false;
    },
    at: () => ({
      changed,
      denied,
      left,
      missed,
      signedIn,
      waiting,
      shown: shown(),
      status: store.getHubState().status,
    }),
    refresh: () => {
      void follow(store.refresh());
    },
    signOut: () => {
      void follow(signOut());
    },
  };
};

type World = ReturnType<typeof createWorld>;

const act = (world: World, one: StoreStep) => {
  switch (one.do) {
    case "refresh": {
      world.refresh();
      break;
    }

    case "change": {
      world.change();
      break;
    }

    case "sign-out": {
      world.signOut();
      break;
    }

    case "session-ends": {
      world.endSession();
      break;
    }

    case "answer": {
      world.answer(one.at, one.answers);
      break;
    }

    default: {
      one satisfies never;
    }
  }
};

const wentBack = (
  before: ReturnType<World["at"]>,
  now: ReturnType<World["at"]>
) => {
  if (before.left && now.status !== "signed-out") {
    return "an old answer signed the page back in";
  }

  if (now.denied) {
    return "the page said the hub did not sign out a browser it signed out";
  }

  if (now.missed) {
    return "a change was answered with the list from before it";
  }

  return before.shown !== null && now.shown !== null && now.shown < before.shown
    ? "an old answer put an older list back"
    : null;
};

const atRest = ({
  changed,
  shown,
  signedIn,
  status,
  waiting,
}: ReturnType<World["at"]>) => {
  if (waiting > 0) {
    return "a refresh never came back";
  }

  if (!signedIn) {
    return status === "signed-out"
      ? null
      : "the page shows machines after its session ended";
  }

  return shown === null || shown < changed
    ? "the page shows the list from before a change"
    : null;
};

/**
 * The page's one copy of what the hub said, with refreshes, changes and a sign-out whose answers
 * come in any order, fail, get lost once the hub did what was asked, or cannot be read. Whatever
 * happens: a newer list never gives way to an older one, a page that signed out stays out, one the
 * hub kept signed in stays in, one it signed out is never told that it did not, no refresh hangs,
 * and once every answer is in the page shows what the last change made.
 */
export const store: Search<StoreStep> = {
  steps: (random) =>
    Array.from({ length: 3 + random.int(20) }, () => step(random)),
  broken: async (steps) => {
    const world = createWorld();

    const why = await firstBroken(steps, async (one) => {
      const before = world.at();
      act(world, one);
      await settled();

      return wentBack(before, world.at());
    });

    if (why !== null) {
      return why;
    }

    await world.answerAll();
    world.refresh();
    await settled();
    await world.answerAll();

    return atRest(world.at());
  },
};
