import { describe, expect, test } from "bun:test";

import { createAdding } from "@/lib/adding";
import type { Adding, AddPhase } from "@/lib/adding";
import type { EntryId } from "@/lib/market-ids";

import { seeded } from "../../../packages/cli/test/search/search";

const IDS = ["claude", "mcp", "postgres", "slack"] as const;

const PHASES = [
  "done",
  "going",
  "held",
  "idle",
  "stopped",
] as const satisfies readonly AddPhase[];

type Store = ReturnType<typeof createAdding>;

const at = (store: Store, id: EntryId) => store.getAddings().get(id) ?? null;

const openIn = (store: Store) =>
  [...store.getAddings()].filter(([, adding]) => adding.at === "open");

const isLost = (before: Adding | null, after: Adding | null) =>
  before?.phase === "going" && after?.turn !== before.turn;

type Act = "close" | "gone" | "open" | "report";

const ACTS = {
  close: (store) => {
    store.close();
  },
  gone: (store, id) => {
    store.gone(id);
  },
  open: (store, id) => {
    store.open(id);
  },
  report: (store, id, phase) => {
    store.report(id, phase);
  },
} satisfies Record<Act, (store: Store, id: EntryId, phase: AddPhase) => void>;

const leftOpen = (act: Act, id: EntryId, wasOpen: EntryId[]) => {
  switch (act) {
    case "close": {
      return [];
    }

    case "open": {
      return [id];
    }

    case "gone":
    case "report": {
      return wasOpen;
    }

    default: {
      return act satisfies never;
    }
  }
};

describe("what a person adds", () => {
  test.each(Array.from({ length: 200 }, (_, seed) => [seed]))(
    "keeps one dialog open at most, and every answer it waits for: seed %d",
    (seed) => {
      const random = seeded(seed);
      const store = createAdding();

      for (let step = 0; step < 60; step += 1) {
        const id = random.pick(IDS);
        const phase = random.pick(PHASES);
        const before = new Map(store.getAddings());
        const wasOpen = openIn(store).map(([each]) => each);
        const act = random.pick(["close", "gone", "open", "report"] as const);

        ACTS[act](store, id, phase);

        expect(openIn(store).map(([each]) => each)).toEqual(
          leftOpen(act, id, wasOpen)
        );
        expect(
          [...store.getAddings().values()]
            .filter((adding) => adding.at === "hidden")
            .filter(({ phase: far }) => far === "idle" || far === "done")
        ).toEqual([]);
        expect(
          IDS.filter(
            (each) =>
              each !== id && isLost(before.get(each) ?? null, at(store, each))
          )
        ).toEqual([]);
      }
    }
  );

  test("comes back as it was when it was closed while it waited", () => {
    const store = createAdding();

    store.open("slack");
    store.report("slack", "going");
    store.close();

    expect(at(store, "slack")).toMatchObject({ at: "hidden", phase: "going" });

    store.report("slack", "stopped");
    store.open("slack");

    expect(at(store, "slack")).toEqual({
      at: "open",
      machine: null,
      phase: "stopped",
      turn: 1,
    });
  });

  test("goes by itself once the answer to a closed one is a yes", () => {
    const store = createAdding();

    store.open("slack");
    store.report("slack", "going");
    store.close();
    store.report("slack", "done");

    expect(at(store, "slack")).toBeNull();
  });

  test("waits with a token that was made while its dialog was closed", () => {
    const store = createAdding();

    store.open("mcp");
    store.report("mcp", "going");
    store.close();
    store.report("mcp", "held");

    expect(at(store, "mcp")).toMatchObject({ at: "hidden", phase: "held" });
  });

  test("fades out, and starts empty the next time", () => {
    const store = createAdding();

    store.open("claude", "edge-7");
    store.close();

    expect(at(store, "claude")).toMatchObject({ at: "leaving", turn: 1 });

    store.open("claude");
    store.gone("claude");

    expect(at(store, "claude")).toEqual({
      at: "open",
      machine: null,
      phase: "idle",
      turn: 2,
    });
  });
});
