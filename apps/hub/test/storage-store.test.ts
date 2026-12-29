import { describe, expect, test } from "bun:test";
import { setImmediate as settled } from "node:timers/promises";

import { newestRun } from "@/lib/activity";
import { followRun } from "@/lib/follow-run";
import type { LogChunk } from "@/lib/install";
import type { Machine, Run, Snapshot, Storage } from "@/lib/machines";
import type { ListPage, Named } from "@/lib/storage-ops";
import { createStorageStore, progressOf } from "@/lib/storage-store";
import { restLeft, seenOf } from "@/lib/storage-view";

import { machine } from "./support/machine";
import {
  line,
  LINES,
  LIST,
  LOOKED_AT,
  NEWER,
  storage,
  storing,
} from "./support/storage";

const NOW = Date.parse("2026-12-29T12:00:00Z");
const OLD = "edge-7 has looked again since, so nothing went.";

const log = (over: Partial<LogChunk> = {}) =>
  ({
    code: null,
    endedAt: null,
    from: 0,
    lines: [],
    live: null,
    more: false,
    next: 1,
    status: "running",
    ...over,
  }) satisfies LogChunk;

const DONE = log({ code: 0, endedAt: "2026-12-29T12:00:00Z", status: "ok" });

type Cleared =
  | { readonly ok: true; readonly value: { isOld: false; run: string } }
  | { readonly ok: true; readonly value: { isOld: true; message: string } }
  | {
      readonly message: string;
      readonly ok: false;
      readonly signedOut: boolean;
    };

const took = (run: string) =>
  ({ ok: true, value: { isOld: false, run } }) satisfies Cleared;

const refused = (message: string, signedOut = false) =>
  ({ message, signedOut, ok: false }) as const;

const pagesOf =
  (lines: ListPage["lines"], list: string, size: number) => (from: number) =>
    ({
      ok: true,
      value: {
        list,
        lines: lines.filter(({ line: at }) => at >= from && at < from + size),
        next: from + size < lines.length ? from + size : null,
      } satisfies ListPage,
    }) as const;

const snapshotOf = (machines: readonly Machine[]) =>
  ({
    cloudflare: null,
    enroll: false,
    generatedAt: LOOKED_AT,
    history: {
      latency: {},
      vitals: {},
      sampleSeconds: 60,
      startedAt: LOOKED_AT,
      states: {},
    },
    key: null,
    latest: { t3: null, t3os: null },
    looping: {},
    machines: [...machines],
    tailscale: true,
  }) satisfies Snapshot;

interface Fake {
  clear: Cleared;
  hold: Promise<void> | null;
  list: (
    from: number
  ) => ReturnType<ReturnType<typeof pagesOf>> | ReturnType<typeof refused>;
  log: LogChunk | null;
  looked: string | null;
  machines: readonly Machine[];
}

const page = (over: Partial<Fake> = {}) => {
  const fake: Fake = {
    clear: took("run-1"),
    hold: null,
    list: pagesOf(LINES, LIST, 2),
    log: log(),
    looked: null,
    machines: [],
    ...over,
  };

  const sent: { lines: readonly Named[]; list: string; name: string }[] = [];
  const asked: string[] = [];
  const said: string[] = [];

  const store = createStorageStore({
    followRun,
    newestRun,
    clear: async (name, { lines, list }) => {
      sent.push({ lines, list, name });
      await fake.hold;

      return fake.clear;
    },
    list: async (name, from) => {
      asked.push(`${name} from ${from}`);
      await fake.hold;

      return fake.list(from);
    },
    look: async (name) => {
      asked.push(`${name} looks`);
      await fake.hold;

      return { ok: true, value: { looked: fake.looked } };
    },
    now: () => NOW,
    onSignedOut: () => {
      said.push("signed out");
    },
    read: async () => {
      await Promise.resolve();

      return fake.log === null
        ? { message: "It did not come.", ok: false, signedOut: false }
        : { chunk: fake.log, ok: true };
    },
    until: async (shows) => {
      await Promise.resolve();

      return shows(snapshotOf(fake.machines));
    },
  });

  const seen = (each: Machine) => seenOf(each, store.getStandings(), NOW);

  return { asked, fake, said, seen, sent, store };
};

const running = (id: string) =>
  ({
    id,
    endedAt: null,
    startedAt: "2026-12-29T11:59:00Z",
    status: "running",
    tail: [],
    what: "clean",
  }) satisfies Run;

const last = (over: Partial<NonNullable<Storage["last"]>> = {}) =>
  ({
    at: "2026-12-29T12:00:00Z",
    back: 9e9,
    run: "run-1",
    stayed: [],
    stayedCount: 0,
    went: [{ back: 6e9, count: 3, kind: "worktrees" }],
    ...over,
  }) satisfies Storage["last"];

describe("a press on Clear", () => {
  test("is sent once, however often it is pressed", async () => {
    const { seen, sent, store } = page();
    const edge = storing("edge-7");

    store.clear([edge]);
    store.clear([edge]);
    await settled();
    store.clear([edge]);

    expect(sent).toEqual([
      { lines: ["worktrees", "bun", "npm"], list: LIST, name: "edge-7" },
    ]);
    expect(seen(edge).view).toMatchObject({
      asked: { back: 10e9, used: 50e9 },
      kind: "clearing",
    });
  });

  test("for a part of a list reads the rest of it first, and is not lost", async () => {
    const { asked, sent, store } = page();
    const edge = storing("edge-7");

    store.tickLine(edge, line(0), false);
    store.clear([edge]);
    await settled();

    expect(asked).toEqual(["edge-7 from 0", "edge-7 from 2", "edge-7 from 4"]);
    expect(sent.map(({ lines }) => lines)).toEqual([[1, 2, "bun", "npm"]]);
  });

  test("says why when the rest cannot be read, and sends nothing", async () => {
    const { seen, sent, store } = page({
      list: () => refused("edge-7 did not answer."),
    });

    const edge = storing("edge-7");

    store.tickLine(edge, line(0), false);
    store.clear([edge]);
    await settled();

    expect(sent).toEqual([]);
    expect(seen(edge).standing.clearing).toEqual({
      message: "edge-7 did not answer.",
      phase: "refused",
    });
    expect(seen(edge).canClear).toBe(true);
  });

  test("on a list the machine replaced is told, and not sent again by itself", async () => {
    const { fake, seen, sent, store } = page({
      clear: { ok: true, value: { isOld: true, message: OLD } },
    });

    store.clear([storing("edge-7")]);
    await settled();

    const newer = storing("edge-7", { back: 4e9, list: NEWER });

    fake.machines = [newer];
    await settled();

    expect(sent).toHaveLength(1);
    expect(seen(newer).standing.clearing).toEqual({
      message: OLD,
      phase: "refused",
    });
    expect(seen(newer).view.kind).toBe("ready");

    store.clear([newer]);

    expect(sent.map(({ list }) => list)).toEqual([LIST, NEWER]);
  });

  test("while the machine makes a newer list clears nothing by the old one's numbers", async () => {
    const { seen, sent, store } = page({ list: pagesOf(LINES, NEWER, 50) });
    const edge = storing("edge-7");

    store.tickLine(edge, line(0), false);
    store.clear([edge]);
    await settled();

    expect(sent).toEqual([]);
    expect(seen(edge).standing.clearing).toMatchObject({ phase: "refused" });
  });

  test("on many machines is one request each, and one that refuses stops no other", async () => {
    const { fake, seen, sent, store } = page();
    const one = storing("edge-7");
    const two = storing("edge-8");

    fake.clear = refused("edge-7 is looking or clearing already.");
    store.clear([one]);
    await settled();
    fake.clear = took("run-2");
    store.clear([one, two]);
    await settled();

    expect(sent.map(({ name }) => name)).toEqual([
      "edge-7",
      "edge-7",
      "edge-8",
    ]);
    expect(seen(two).view.kind).toBe("clearing");
  });

  test("with nothing ticked sends nothing", () => {
    const { sent, store } = page();
    const edge = storing("edge-7");

    store.tickKinds(edge, ["worktrees", "bun", "npm"], false);
    store.clear([edge, storing("edge-8", { goes: [] }), machine("edge-9")]);

    expect(sent).toEqual([]);
  });

  test("from a page that is signed out leaves nothing behind", async () => {
    const { said, store } = page({ clear: refused("Sign in again.", true) });

    store.clear([storing("edge-7")]);
    await settled();

    expect(said).toEqual(["signed out"]);
    expect(store.getStandings().size).toBe(0);
  });
});

describe("a clear", () => {
  test("shows what came back only once the machine says what went", async () => {
    const { seen, store } = page({ log: DONE });
    const edge = storing("edge-7");

    store.clear([edge]);
    await settled();

    expect(seen(edge).view).toMatchObject({ kind: "ended", ok: true });

    const after = storing("edge-7", { last: last() });

    expect(seen(after).view).toMatchObject({ kind: "cleared", was: 50e9 });
    expect(seen(after).filled).toEqual({
      came: 9e9,
      free: 50e9,
      goes: 0,
      percent: 41,
      stays: 41e9,
      wasPercent: 50,
    });
  });

  test("that another followed shows what the later one gave back", async () => {
    const { seen, store } = page({
      clear: took("20261229T115900000Z-abc123"),
      log: DONE,
    });

    const edge = storing("edge-7");

    store.clear([edge]);
    await settled();

    const later = last({ run: "20261229T115930000Z-0def45" });

    expect(seen(storing("edge-7", { last: later })).view).toMatchObject({
      kind: "cleared",
      last: { run: later.run },
    });
  });

  test.each(["a3f0c1", "0a11b2"])(
    "is not taken for %s, which a person ran on the machine itself",
    async (typed) => {
      const { seen, store } = page({
        clear: took("20261229T115900000Z-abc123"),
        log: DONE,
      });

      const edge = storing("edge-7");

      store.clear([edge]);
      await settled();

      const before = last({ at: "2026-12-29T11:58:00Z", run: typed });
      const after = last({ at: "2026-12-29T12:00:00Z", run: typed });

      expect(seen(storing("edge-7", { last: before })).view.kind).toBe("ended");

      expect(seen(storing("edge-7", { last: after })).view.kind).toBe(
        "cleared"
      );
    }
  );

  test("whose log cannot be read is over once the machine says what went", async () => {
    const { seen, store } = page({ log: null });
    const edge = storing("edge-7");
    const after = storing("edge-7", { last: last(), list: NEWER });

    store.clear([edge]);
    await settled();

    store.settle(edge);

    expect(seen(edge).view.kind).toBe("clearing");

    store.settle(after);

    expect(seen(after).view).toMatchObject({
      kind: "cleared",
      last: { back: 9e9 },
      ok: true,
    });
  });

  test("that runs already is followed after a reload, and not twice", async () => {
    const { seen, store } = page({
      log: log({ lines: ["clean: worktrees 42 of 63"] }),
    });

    const edge = storing("edge-7", {}, { runs: [running("run-9")] });

    store.join(edge);
    store.join(edge);
    await settled();

    expect(seen(edge).view).toMatchObject({
      asked: null,
      going: {
        run: "run-9",
        step: { at: 42, kind: "worktrees", of: 63 },
      },
      kind: "clearing",
    });
  });

  test("on a machine that goes away is said so, and not that nothing goes", async () => {
    const { seen, store } = page();
    const edge = storing("edge-7");

    store.clear([edge]);
    await settled();

    expect(seen({ ...edge, state: "offline" }).view).toEqual({
      isClearing: true,
      kind: "without",
      why: "away",
    });
  });

  test("is shown for a while after a newer list, until a person looks again", () => {
    const { seen, store } = page();

    const after = storing("edge-7", {
      at: "2026-12-29T12:01:00Z",
      last: last({ at: "2026-12-29T11:55:00Z" }),
      list: NEWER,
    });

    expect(seen(after).view.kind).toBe("cleared");

    store.look([after]);

    expect(seen(after).view.kind).toBe("ready");
  });

  test("of long ago gives way to what can go now", () => {
    const { seen } = page();

    const edge = storing("edge-7", {
      last: last({ at: "2026-12-29T09:00:00Z" }),
    });

    expect(seen(edge).view.kind).toBe("ready");
    expect(
      seen(storing("edge-7", { at: null, last: last(), list: null })).view.kind
    ).toBe("cleared");
  });
});

describe("Look again", () => {
  test("asks once, and shows it looks until its next list", async () => {
    const { asked, seen, store } = page();
    const edge = storing("edge-7");

    store.look([edge]);
    store.look([edge]);
    await settled();

    expect(asked).toEqual(["edge-7 looks"]);
    expect(seen(edge)).toMatchObject({
      canClear: false,
      view: { isLooking: true, kind: "ready" },
    });
    expect(
      seen(storing("edge-7", { at: "2026-12-29T12:01:00Z", list: NEWER })).view
    ).toEqual({ isLooking: false, kind: "ready" });
  });

  test("says when a machine that looked just now can look again", async () => {
    const { seen, store } = page({ looked: "2026-12-29T11:57:00Z" });
    const edge = storing("edge-7");

    store.look([edge]);
    await settled();

    const { look } = seen(edge).standing;

    expect(restLeft(look, NOW)).toBe(420_000);
    expect(restLeft(look, NOW + 420_000)).toBeNull();
  });
});

describe("what a person unticks", () => {
  test("is found again on the next list, under its new number", async () => {
    const { fake, seen, sent, store } = page();

    store.tickLine(storing("edge-7"), line(1), false);

    const newer = storing("edge-7", { list: NEWER });

    fake.list = pagesOf(
      [line(0, { name: "Thread 1" }), line(1, { name: "Thread 0" }), line(2)],
      NEWER,
      50
    );
    store.settle(newer);
    await settled();

    expect(seen(newer).back).toBe(8e9);

    store.clear([newer]);

    expect(sent.at(-1)?.lines).toEqual([1, 2, "bun", "npm"]);
  });

  test("cannot change while the machine clears", () => {
    const { seen, store } = page();
    const edge = storing("edge-7");

    store.clear([edge]);
    store.tickKinds(edge, ["bun"], false);

    expect(seen(edge).standing.choices.size).toBe(0);
  });
});

test("a state the page does not know clears nothing", () => {
  const { seen } = page();

  expect(seen(storing("edge-7", { state: "dreaming" }))).toMatchObject({
    canClear: false,
    view: { kind: "unknown", state: "dreaming" },
  });
});

test("a log says which thing it is at, and what it is done with", () => {
  expect(
    progressOf([
      "clean: worktrees 1 of 3",
      "clean: worktrees went 2, stayed 1",
      "npm says something",
      "clean: npm 1 of 1",
    ])
  ).toEqual({ step: { at: 1, kind: "npm", of: 1 }, went: ["worktrees"] });
  expect(progressOf(["clean: worktrees went 2, stayed 1"]).step).toBeNull();
});

test("a machine that said nothing of its disk has no bar", () => {
  const { seen } = page();

  expect(seen(storing("edge-7", {}, { vitals: null })).filled).toBeNull();
  expect(storage().at).toBe(LOOKED_AT);
});
