import { describe, expect, test } from "bun:test";
import { setTimeout as rested } from "node:timers/promises";

import type { LogChunk } from "@/lib/install";
import { createRestoring, isRestoring } from "@/lib/restoring";

const ended = (code: number) =>
  ({
    code,
    endedAt: "2026-12-29T03:31:00Z",
    from: 0,
    lines: [],
    live: null,
    more: false,
    next: 0,
    status: code === 0 ? "ok" : "failed",
  }) satisfies LogChunk;

const SIGNED_OUT = {
  message: "Your session ended. Sign in again.",
  ok: false,
  signedOut: true,
} as const;

const REFUSED = {
  message: "It did not.",
  ok: false,
  signedOut: false,
} as const;

const DENIED = { ...REFUSED, denied: true } as const;

type Outcome = typeof REFUSED | typeof SIGNED_OUT | { ok: true; value: string };

const storeWith = (
  outcome: Outcome,
  read: LogChunk | typeof DENIED | typeof SIGNED_OUT = ended(0)
) => {
  const asked: string[] = [];
  const said: string[] = [];

  const store = createRestoring({
    onSignedOut: () => {
      said.push("signed out");
    },
    read: async () => {
      await rested(1);

      return "ok" in read ? read : { chunk: read, ok: true };
    },
    restore: async (machine, snapshot) => {
      asked.push(`${machine} ${snapshot}`);
      await rested(1);

      return outcome;
    },
  });

  return { asked, said, store };
};

const settled = async (store: ReturnType<typeof createRestoring>) => {
  const until = Date.now() + 5000;

  const look: () => Promise<void> = async () => {
    if (
      [...store.getRestorings().values()].some(isRestoring) &&
      Date.now() < until
    ) {
      await rested(5);
      await look();
    }
  };

  await look();
};

const RUN = { ok: true, value: "r-1" } as const;

describe("a backup this page has a machine restore", () => {
  test.each([
    [0, "done"],
    [1, "failed"],
  ] as const)(
    "that ends with %i is kept as %s with its run until the person closes it",
    async (code, phase) => {
      const { store } = storeWith(RUN, ended(code));

      void store.restore("edge-7", "1a2b3c4d");
      await settled(store);
      expect([...store.getRestorings()]).toEqual([
        ["edge-7", { phase, run: "r-1" }],
      ]);

      store.forget("edge-7");
      expect(store.getRestorings().size).toBe(0);
    }
  );

  test("is asked for once while the machine is at it", async () => {
    const { asked, store } = storeWith(RUN);

    void store.restore("edge-7", "1a2b3c4d");
    void store.restore("edge-7", "5e6f7a8b");
    await settled(store);

    expect(asked).toEqual(["edge-7 1a2b3c4d"]);
  });

  test("says what the machine answered where it took nothing", async () => {
    const { store } = storeWith(REFUSED);

    await store.restore("edge-7", "1a2b3c4d");

    expect(store.getRestorings().get("edge-7")).toEqual({
      message: "It did not.",
      phase: "refused",
    });
  });

  test("is let go of once the person may no longer read how it goes", async () => {
    const { said, store } = storeWith(RUN, DENIED);

    void store.restore("edge-7", "1a2b3c4d");
    await settled(store);

    expect(store.getRestorings().size).toBe(0);
    expect(said).toEqual([]);
  });

  test.each([
    ["the ask", SIGNED_OUT, ended(0)],
    ["a read", RUN, SIGNED_OUT],
  ] as const)(
    "is let go of when the session ends at %s",
    async (_, outcome, read) => {
      const { said, store } = storeWith(outcome, read);

      void store.restore("edge-7", "1a2b3c4d");
      await settled(store);

      expect(store.getRestorings().size).toBe(0);
      expect(said).toEqual(["signed out"]);
    }
  );
});
