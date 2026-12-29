import { describe, expect, test } from "bun:test";
import { setTimeout as rested } from "node:timers/promises";

import type { requestCopy } from "@/lib/actions";
import type { CopyAsk } from "@/lib/copy-ask";
import { copyingTo, createCopying, isCopying } from "@/lib/copying";
import type { Copying } from "@/lib/copying";
import type { LogChunk } from "@/lib/install";
import type { Run } from "@/lib/machines";
import { refsOf } from "@/lib/skills";

import { machine } from "./support/machine";

const NOTHING: CopyAsk = {
  accounts: [],
  agents: [],
  apps: [],
  restart: false,
  skills: [],
  tools: [],
};

const FIRST: CopyAsk = { ...NOTHING, agents: ["claude"] };
const SECOND: CopyAsk = { ...NOTHING, skills: refsOf(["acme/skills"]) };

const ended = (code: number, ...lines: string[]) =>
  ({
    code,
    lines,
    endedAt: "2026-12-29T01:00:00Z",
    from: 0,
    live: null,
    more: false,
    next: 1,
    status: code === 0 ? "ok" : "failed",
  }) satisfies LogChunk;

type Outcome = Awaited<ReturnType<typeof requestCopy>>;

const taken = (run: string) =>
  ({
    run,
    message: "",
    ok: true,
    signedOut: false,
    url: null,
  }) satisfies Outcome;

const DENIED = {
  denied: true,
  message: "This takes the role of member.",
  ok: false,
  signedOut: false,
} as const;

const storeWith = (
  outcomes: readonly Outcome[],
  logs: Readonly<Record<string, LogChunk | typeof DENIED>> = {}
) => {
  const asked: CopyAsk[] = [];
  const said: string[] = [];
  const seen: (Copying | undefined)[] = [];

  const store = createCopying({
    copy: async (_to, ask: CopyAsk) => {
      await Promise.resolve();
      asked.push(ask);

      return outcomes[asked.length - 1] ?? taken("run-late");
    },
    onSignedOut: () => {
      said.push("signed out");
    },
    read: async ({ run }) => {
      await Promise.resolve();

      const log = logs[run] ?? ended(0);

      return "ok" in log ? log : { chunk: log, ok: true };
    },
    refresh: (to, run) => {
      said.push(`${to} ${run ?? "none"}`);
    },
  });

  store.subscribe(() => {
    seen.push(store.getCopyings().get("build-2"));
  });

  return { asked, said, seen, store };
};

const settled = async (store: ReturnType<typeof createCopying<CopyAsk>>) => {
  const until = Date.now() + 4000;

  const look = async (): Promise<void> => {
    if (isCopying(store.getCopyings().get("build-2")) && Date.now() < until) {
      await rested(5);
      await look();
    }
  };

  await look();
};

const start = (
  store: ReturnType<typeof createCopying<CopyAsk>>,
  ...asks: CopyAsk[]
) => {
  store.start({ asks, keys: ["agents/claude"], to: "build-2" });
};

const KEYS = new Set(["agents/claude"]);

describe("a copy this page asked for", () => {
  test("goes from asking to done, and then reads the machine again", async () => {
    const { said, seen, store } = storeWith([taken("run-1")], {
      "run-1": ended(0, "installed Claude Code"),
    });

    start(store, FIRST);
    await settled(store);

    expect(seen).toEqual([
      { hasMore: false, keys: KEYS, phase: "asking" },
      {
        hasMore: false,
        keys: KEYS,
        line: null,
        phase: "going",
        run: "run-1",
        trouble: null,
      },
      {
        hasMore: false,
        keys: KEYS,
        line: "installed Claude Code",
        phase: "going",
        run: "run-1",
        trouble: null,
      },
      { keys: KEYS, phase: "done", run: "run-1" },
    ]);
    expect(said).toEqual(["build-2 run-1"]);
  });

  test("sends what one request could not hold once the part before it ended", async () => {
    const { asked, store } = storeWith([taken("run-1"), taken("run-2")]);

    start(store, FIRST, SECOND);
    await settled(store);

    expect(asked).toEqual([FIRST, SECOND]);
    expect(store.getCopyings().get("build-2")).toEqual({
      keys: KEYS,
      phase: "done",
      run: "run-2",
    });
  });

  test("says that more is to come until the last part is asked for", async () => {
    const { seen, store } = storeWith([taken("run-1"), taken("run-2")]);

    start(store, FIRST, SECOND);
    await settled(store);

    expect(
      seen.flatMap((each) =>
        each !== undefined && "hasMore" in each
          ? [[each.phase, "run" in each ? each.run : null, each.hasMore]]
          : []
      )
    ).toEqual([
      ["asking", null, true],
      ["going", "run-1", true],
      ["going", "run-1", true],
      ["going", "run-2", false],
      ["going", "run-2", false],
    ]);
  });

  test("sends no more after a part that stopped, and says why it did", async () => {
    const { asked, store } = storeWith([taken("run-1")], {
      "run-1": ended(
        1,
        "installing",
        "Error: the disk is full",
        "> free some space",
        "Error: devbox up ended with status 1",
        "> the accounts come after it, so none was added yet"
      ),
    });

    start(store, FIRST, SECOND);
    await settled(store);

    expect(asked).toEqual([FIRST]);
    expect(store.getCopyings().get("build-2")).toEqual({
      keys: KEYS,
      phase: "stopped",
      run: "run-1",
      waits: false,
      why: "The disk is full. Free some space.",
    });
  });

  test("tells a machine that waits for a yes to restart T3 Code from one that failed", async () => {
    const { store } = storeWith([taken("run-1")], {
      "run-1": ended(
        2,
        "Error: this run restarts T3 Code, so T3 Code runs on as it was"
      ),
    });

    start(store, FIRST);
    await settled(store);

    expect(store.getCopyings().get("build-2")).toMatchObject({
      phase: "stopped",
      waits: true,
    });
  });

  test("keeps a refusal until it is let go", async () => {
    const { said, store } = storeWith([
      { ...taken(""), message: "build-2 is busy.", ok: false, run: null },
    ]);

    start(store, FIRST);
    await settled(store);

    expect(store.getCopyings().get("build-2")).toEqual({
      keys: KEYS,
      message: "build-2 is busy.",
      phase: "refused",
    });
    expect(said).toEqual(["build-2 none"]);

    store.forgetRefused("build-2");
    expect(store.getCopyings().size).toBe(0);
  });

  test("is asked for once, however often the button is pressed", async () => {
    const { asked, store } = storeWith([taken("run-1")]);

    start(store, FIRST);
    start(store, FIRST);
    await settled(store);

    expect(asked).toHaveLength(1);
  });

  test("is let go with every other one when the session ends", async () => {
    const { said, store } = storeWith([
      { ...taken(""), ok: false, run: null, signedOut: true },
    ]);

    start(store, FIRST);
    await settled(store);

    expect(store.getCopyings().size).toBe(0);
    expect(said).toEqual(["signed out"]);
  });
});

describe("a copy whose log the person may no longer read", () => {
  test("is let go of, so the machine's reports say how it goes, and asks for no other part", async () => {
    const { asked, said, store } = storeWith([taken("run-1")], {
      "run-1": DENIED,
    });

    start(store, FIRST, SECOND);
    await settled(store);

    expect(store.getCopyings().size).toBe(0);
    expect(asked).toEqual([FIRST]);
    expect(said).toEqual(["build-2 run-1"]);
  });

  test("is not followed again, however often the machine reports it", async () => {
    const { said, store } = storeWith([taken("run-1")], { "run-1": DENIED });

    start(store, FIRST);
    await settled(store);
    store.join("build-2", { line: "installing", run: "run-1" });
    await settled(store);

    expect(store.getCopyings().size).toBe(0);
    expect(said).toEqual(["build-2 run-1"]);
  });

  test("is asked for again once the person may", async () => {
    const { store } = storeWith([taken("run-1"), taken("run-2")], {
      "run-1": DENIED,
    });

    start(store, FIRST);
    await settled(store);
    start(store, FIRST);
    await settled(store);

    expect(store.getCopyings().get("build-2")).toEqual({
      keys: KEYS,
      phase: "done",
      run: "run-2",
    });
  });
});

describe("a copy this page did not ask for", () => {
  const seenGoing = { line: "installing", run: "run-1" };

  test("is followed to its end from the line the machine reported", async () => {
    const { asked, said, seen, store } = storeWith([], {
      "run-1": ended(0, "installed Claude Code"),
    });

    store.join("build-2", seenGoing);
    await settled(store);

    const keys = new Set<string>();

    expect(seen).toEqual([
      { ...seenGoing, hasMore: false, keys, phase: "going", trouble: null },
      {
        keys,
        hasMore: false,
        line: "installed Claude Code",
        phase: "going",
        run: "run-1",
        trouble: null,
      },
      { keys, phase: "done", run: "run-1" },
    ]);
    expect(asked).toEqual([]);
    expect(said).toEqual(["build-2 run-1"]);
  });

  test("is followed once, and never over one this page asked for", async () => {
    const { seen, store } = storeWith([taken("run-1")]);

    start(store, FIRST);
    store.join("build-2", seenGoing);
    await settled(store);
    const { length } = seen;
    store.join("build-2", seenGoing);

    expect(seen).toHaveLength(length);
    expect(store.getCopyings().get("build-2")).toEqual({
      keys: KEYS,
      phase: "done",
      run: "run-1",
    });
  });
});

const run = (id: string, status: string, over: Partial<Run> = {}) =>
  ({
    endedAt: null,
    id,
    startedAt: "2026-12-29T01:00:00Z",
    status,
    tail: [],
    what: "copy",
    ...over,
  }) satisfies Run;

const to = (...runs: Run[]) => machine("build-2", { runs });

describe("how a machine stands with a copy", () => {
  const going = {
    hasMore: false,
    keys: KEYS,
    line: null,
    phase: "going",
    run: "run-2",
    trouble: null,
  } satisfies Copying;

  const done = {
    keys: KEYS,
    phase: "done",
    run: "run-2",
  } satisfies Copying;

  test("is what the machine reports when this page asked for nothing", () => {
    expect(copyingTo(undefined, to())).toBeNull();
    expect(copyingTo(undefined, to(run("run-1", "ok")))).toMatchObject({
      phase: "ended",
      run: "run-1",
    });
    expect(
      copyingTo(undefined, to(run("run-1", "running", { tail: ["at it"] })))
    ).toMatchObject({ line: "at it", phase: "going", run: "run-1" });
    expect(
      copyingTo(
        undefined,
        to(run("run-1", "failed", { tail: ["Error: no room"] }))
      )
    ).toMatchObject({ phase: "stopped", waits: false, why: "No room." });
    expect(
      copyingTo(
        undefined,
        to(run("run-1", "failed"), run("run-2", "ok", { what: "update" }))
      )
    ).toBeNull();
  });

  test("is what this page follows until the machine reports its end", () => {
    expect(copyingTo(going, to())).toBe(going);
    expect(copyingTo(going, to(run("run-1", "ok")))).toBe(going);
    expect(copyingTo(done, to(run("run-2", "running")))).toBe(done);
    expect(copyingTo(done, to(run("run-2", "ok")))).toMatchObject({
      phase: "ended",
      run: "run-2",
    });
  });

  test("is what came after, once another run did", () => {
    const stopped = {
      keys: KEYS,
      phase: "stopped",
      run: "run-2",
      waits: false,
      why: null,
    } satisfies Copying;

    expect(copyingTo(stopped, to(run("run-2", "failed")))).toBe(stopped);
    expect(
      copyingTo(stopped, to(run("run-3", "ok", { what: "update" })))
    ).toBeNull();
    expect(copyingTo(done, to(run("run-3", "running")))).toMatchObject({
      phase: "going",
      run: "run-3",
    });
  });
});
