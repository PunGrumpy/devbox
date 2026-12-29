import { describe, expect, test } from "bun:test";
import { setTimeout as rested } from "node:timers/promises";

import type { LogChunk } from "@/lib/install";
import { createTurningOn, isTurning } from "@/lib/turning-on";
import type { Turning } from "@/lib/turning-on";

const LINES = [
  "backups: opened the settings",
  "backups: the storage takes backups from this machine",
  "backups: kept the settings",
  "backups: started the first backup",
];

const chunk = (over: Partial<LogChunk> = {}) =>
  ({
    code: null,
    endedAt: null,
    from: 0,
    lines: [],
    live: null,
    more: false,
    next: 0,
    status: "running",
    ...over,
  }) satisfies LogChunk;

const ended = (lines: readonly string[], code: number) =>
  chunk({
    code,
    endedAt: "2026-12-29T01:00:00Z",
    lines: [...lines],
    next: 1,
    status: code === 0 ? "ok" : "failed",
  });

type Answer = LogChunk | "denied" | "no answer" | "signed out";

const SIGNED_OUT = {
  message: "Your session ended. Sign in again.",
  ok: false,
  signedOut: true,
} as const;

const SILENT = {
  message: "The hub is not answering.",
  ok: false,
  signedOut: false,
} as const;

const DENIED = { ...SILENT, denied: true } as const;

const askedFor = (...names: readonly string[]) =>
  names.map((name) => ({
    machine: { name, sealTo: "a-key" },
    place: null,
    was: null,
  }));

const storeWith = (
  answers: Readonly<Record<string, readonly Answer[]>>,
  refusals: Readonly<Record<string, "refused" | "signed out">> = {}
) => {
  const left = new Map(
    Object.entries(answers).map(([name, all]) => [name, [...all]])
  );

  const asked: string[] = [];
  const said: string[] = [];
  const seen: Turning[] = [];
  let atOnce = 0;
  let most = 0;

  const store = createTurningOn({
    onSignedOut: () => {
      said.push("signed out");
    },
    read: async ({ installer }) => {
      await Promise.resolve();
      const answer = left.get(installer)?.shift() ?? chunk();

      if (answer === "signed out") {
        return SIGNED_OUT;
      }

      if (answer === "denied") {
        return DENIED;
      }

      return answer === "no answer" ? SILENT : { chunk: answer, ok: true };
    },
    refresh: () => {
      said.push("refresh");
    },
    turnOn: async ({ name }) => {
      asked.push(name);
      atOnce += 1;
      most = Math.max(most, atOnce);
      await rested(1);
      atOnce -= 1;
      const refusal = refusals[name];

      if (refusal === "signed out") {
        return SIGNED_OUT;
      }

      return refusal === undefined
        ? { ok: true, value: `run-${name}` }
        : { message: `${name} did not.`, ok: false, signedOut: false };
    },
  });

  store.subscribe(() => {
    const turning = store.getTurnings().get("edge-7");

    if (turning !== undefined && turning !== seen.at(-1)) {
      seen.push(turning);
    }
  });

  return { asked, said, seen, store, mostAtOnce: () => most };
};

const settled = async (store: ReturnType<typeof createTurningOn>) => {
  const until = Date.now() + 8000;

  const look = async (): Promise<void> => {
    if (
      [...store.getTurnings().values()].some(isTurning) &&
      Date.now() < until
    ) {
      await rested(5);
      await look();
    }
  };

  await look();
};

describe("a machine whose backups this page turns on", () => {
  test("goes through each part, and is on once its run ends well", async () => {
    const { said, seen, store } = storeWith({
      "edge-7": [
        chunk({ lines: LINES.slice(0, 1), more: true, next: 1 }),
        chunk({ from: 1, lines: LINES.slice(1, 3), more: true, next: 3 }),
        { ...ended(LINES.slice(3), 0), from: 3, next: 4 },
      ],
    });

    store.turnOn(askedFor("edge-7"));
    await settled(store);

    expect(seen).toEqual([
      { phase: "asking" },
      { parts: 0, phase: "going", run: "run-edge-7", trouble: null },
      { parts: 1, phase: "going", run: "run-edge-7", trouble: null },
      { parts: 2, phase: "going", run: "run-edge-7", trouble: null },
      { parts: 3, phase: "going", run: "run-edge-7", trouble: null },
      { phase: "on", was: null },
    ]);
    expect(said).toEqual(["refresh"]);
  });

  test("says what stopped it, and whether it kept the settings", async () => {
    const { store } = storeWith({
      "edge-7": [ended(LINES.slice(0, 1), 25)],
      "lab-3": [ended(LINES.slice(0, 3), 28)],
      "node-8": [ended([], 137)],
    });

    store.turnOn(askedFor("edge-7", "lab-3", "node-8"));
    await settled(store);

    expect(Object.fromEntries(store.getTurnings())).toEqual({
      "edge-7": {
        kept: false,
        parts: 1,
        phase: "stopped",
        run: "run-edge-7",
        stop: "wrong-password",
      },
      "lab-3": {
        kept: true,
        parts: 2,
        phase: "stopped",
        run: "run-lab-3",
        stop: "up",
      },
      "node-8": {
        kept: false,
        parts: 0,
        phase: "stopped",
        run: "run-node-8",
        stop: null,
      },
    });
  });

  test("is still at it where the hub does not answer for a while", async () => {
    const { seen, store } = storeWith({
      "edge-7": ["no answer", ended(LINES, 0)],
    });

    store.turnOn(askedFor("edge-7"));
    await settled(store);

    expect(seen.at(-3)).toMatchObject({
      phase: "going",
      trouble: "The hub is not answering.",
    });
    expect(seen.at(-1)).toEqual({ phase: "on", was: null });
  });

  test("is asked once while it is at it, and again once it ended", async () => {
    const { asked, store } = storeWith({
      "edge-7": [ended([], 23), ended(LINES, 0)],
    });

    store.turnOn(askedFor("edge-7"));
    store.turnOn(askedFor("edge-7"));
    await settled(store);
    expect(asked).toEqual(["edge-7"]);

    store.turnOn(askedFor("edge-7"));
    await settled(store);
    expect(asked).toEqual(["edge-7", "edge-7"]);
    expect(store.getTurnings().get("edge-7")).toEqual({
      phase: "on",
      was: null,
    });
  });
});

describe("many machines", () => {
  test("are asked a few at a time, and one that refuses holds up no other", async () => {
    const names = Array.from({ length: 40 }, (_, index) => `node-${index}`);

    const { asked, mostAtOnce, store } = storeWith(
      Object.fromEntries(names.map((name) => [name, [ended(LINES, 0)]])),
      { "node-3": "refused" }
    );

    store.turnOn(askedFor(...names));
    await settled(store);

    const phases = [...store.getTurnings().values()].map(({ phase }) => phase);

    expect(asked.toSorted()).toEqual(names.toSorted());
    expect(mostAtOnce()).toBeLessThanOrEqual(6);
    expect(phases.filter((phase) => phase === "on")).toHaveLength(39);
    expect(store.getTurnings().get("node-3")).toEqual({
      message: "node-3 did not.",
      phase: "refused",
    });

    store.forgetDone();
    expect([...store.getTurnings().keys()]).toEqual(["node-3"]);
  });

  test("are each let go of once the person may no longer read how it goes", async () => {
    const { said, store } = storeWith({
      "edge-7": ["denied"],
      "node-1": [ended(LINES, 0)],
    });

    store.turnOn(askedFor("edge-7", "node-1"));
    await settled(store);

    expect([...store.getTurnings().keys()]).toEqual(["node-1"]);
    expect(said).toEqual(["refresh", "refresh"]);
  });

  test("are all let go of when the session ends, and none is asked after", async () => {
    const names = Array.from({ length: 40 }, (_, index) => `node-${index}`);

    const { asked, said, store } = storeWith(
      {},
      Object.fromEntries(names.map((name) => [name, "signed out"]))
    );

    store.turnOn(askedFor(...names));
    await settled(store);

    expect(store.getTurnings().size).toBe(0);
    expect(asked.length).toBeLessThanOrEqual(6);
    expect(said[0]).toBe("signed out");
  });
});
