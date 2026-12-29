import { describe, expect, test } from "bun:test";
import { mkdirSync } from "node:fs";
import path from "node:path";

import { clearInput, fitStorage, STORAGE_BYTES } from "@devbox/daemon/clean.ts";
import { lockFile } from "@devbox/machine/lock.ts";
import {
  CLEARED,
  KEPT,
  MAX_LINES,
  NAME_LENGTH,
  NAMED_STAYED,
  REASONS,
  Storage,
} from "@devbox/machine/storage.ts";
import { WorkspaceHalf } from "@devbox/machine/wire.ts";
import { Option, Schema } from "effect";

import { cleanReader } from "../src/clean/reader.ts";
import {
  endClear,
  makeCleanMachine,
  pageIn,
  withCleanAgent,
} from "./support/clean-agent.ts";
import {
  addTree,
  canLook,
  cleanCli,
  clearIn,
  inHome,
  lookIn,
  makeHome,
  makeRepo,
} from "./support/clean.ts";
import { readJson } from "./support/json.ts";
import { poll, statusOf } from "./support/run.ts";
import { ask, running } from "./support/spoke.ts";

const RUN = "20261210T100000000Z-abcdef";

const HUGE = 98_765_432_109_876;

const NOT_SIZED = new Set(["docker", "apt", "journal"]);

const full = (name: string) =>
  ({
    at: "2026-12-29T09:00:00.000Z",
    back: HUGE,
    goes: CLEARED.map((kind) => ({ kind, back: HUGE, count: MAX_LINES })),
    last: {
      at: "2026-12-29T09:00:00.000Z",
      back: HUGE,
      run: RUN,
      stayed: Array.from({ length: NAMED_STAYED }, () => ({
        name,
        kind: "worktrees",
        why: "no-default-branch",
      })),
      stayedCount: 99_999,
      went: CLEARED.map((kind) => ({ kind, back: HUGE, count: MAX_LINES })),
    },
    list: "0123456789abcdef01234567",
    partial: true,
    state: "clearing",
    stays: KEPT.map((kind, i) => ({
      kind,
      count: 99_999,
      reasons: REASONS.map((why) => ({ why, count: 99_999 })),
      size: NOT_SIZED.has(kind) ? null : HUGE - i,
    })),
  }) satisfies Storage;

const sizeOf = (json: string) => Buffer.byteLength(json);

const bytesOf = (storage: Storage) => sizeOf(JSON.stringify(storage));

const fit = (storage: Storage, most: number) =>
  fitStorage(storage, most, sizeOf);

describe("what a report says of storage", () => {
  test("is whole where it fits", () => {
    const storage = full("goes");
    expect(fit(storage, bytesOf(storage))).toEqual(storage);
  });

  test.each([
    ["short names", "a"],
    ["long names", "x".repeat(NAME_LENGTH)],
    ["names of three bytes a letter", "ก".repeat(NAME_LENGTH)],
    ["names of faces", "👨‍👩‍👧‍👦".repeat(8)],
    ["names of quotes", '"'.repeat(NAME_LENGTH)],
  ])("takes no more than its bytes with %s, and is still one", (_, name) => {
    const storage = full(name);
    const fitted = fit(storage, STORAGE_BYTES);

    expect(bytesOf(storage)).toBeGreaterThan(4 * STORAGE_BYTES);
    expect(bytesOf(fitted)).toBeLessThanOrEqual(STORAGE_BYTES);
    expect(Schema.is(Storage)(fitted)).toBe(true);
    expect(fitted.goes).toEqual(storage.goes);
    expect(fitted).toMatchObject({
      back: HUGE,
      last: { back: HUGE, run: RUN, stayedCount: 99_999 },
      list: storage.list,
      state: "clearing",
    });
  });

  test("gives up what a person misses least first, and never all but one reason", () => {
    const storage = full("a-long-name-that-says-what-it-is");
    const seen: string[] = [];

    for (let most = bytesOf(storage); most >= STORAGE_BYTES; most -= 10) {
      const { last, stays } = fit(storage, most);
      const fewest = Math.min(...stays.map(({ reasons }) => reasons.length));

      const now = [
        last?.stayed[0]?.name.endsWith("…") === false ? "names" : "",
        fewest > 2 ? "reasons" : "",
        stays.some(({ kind }) => NOT_SIZED.has(kind)) ? "docker" : "",
        (last?.stayed.length ?? 0) > 0 ? "stayed" : "",
        stays.length > 0 ? "stays" : "",
      ]
        .filter(Boolean)
        .join(" ");

      if (seen.at(-1) !== now) {
        seen.push(now);
      }

      expect(stays.length === 0 || fewest >= 2).toBe(true);
    }

    expect(seen.slice(0, 4)).toEqual([
      "names reasons docker stayed stays",
      "reasons docker stayed stays",
      "docker stayed stays",
      "stayed stays",
    ]);
  });
});

const storageOf = async (base: string) => {
  const response = await fetch(`${base}/api/spoke`);

  return readJson(Schema.Struct({ storage: Storage }), await response.text())
    .storage;
};

describe.skipIf(!canLook)("a machine that reports what it can clear", () => {
  test("says so in what a hub that polls it reads, and takes its three requests there too", async () => {
    const machine = makeCleanMachine();
    addTree(makeRepo(machine.of, "atlas"), "goes");
    const { base, spoke } = await running(machine.m);

    try {
      expect(await storageOf(base)).toMatchObject({ at: null });
      expect(await statusOf(ask(base, "clean", { act: "look" }))).toBe(202);
      await poll(() => machine.begun.at(0) !== undefined || undefined, 100, 5);
      await Promise.all(machine.begun);
      const listed = await ask(base, "clean", { act: "list", from: "0" });
      const { list } = pageIn({ body: await listed.text() });

      expect(await storageOf(base)).toMatchObject({
        list,
        goes: [{ kind: "worktrees", count: 1 }],
      });

      const picked = { act: "clear", lines: "worktrees", list };
      const more = { ...picked, path: "/etc" };
      expect(await statusOf(ask(base, "clean", more))).toBe(400);
      expect(await statusOf(ask(base, "clean", picked))).toBe(202);
      expect(await endClear(machine)).toMatchObject({ code: 0 });
      expect(await storageOf(base)).toMatchObject({ goes: [] });
    } finally {
      await spoke.stop();
    }
  });

  test("is read by a hub from before it as if it had said nothing of it", async () => {
    const machine = makeCleanMachine();
    addTree(makeRepo(machine.of, "atlas"), "goes");

    await withCleanAgent(machine, async ({ ask: asks, half, pass }) => {
      await asks({ act: "look" });
      await pass(60_000);
      const now = await half();
      const { storage, ...rest } = now;
      const { storage: _added, ...before } = WorkspaceHalf.fields;
      const old = Schema.Struct(before);

      expect(storage?.goes).toHaveLength(1);
      expect(Schema.decodeUnknownSync(old)(now)).toEqual(rest);
    });
  });
});

const listedIn = async () => {
  const of = makeHome();
  addTree(makeRepo(of, "atlas"), "goes");
  const { list } = await lookIn(of);
  const own = path.join(of.home, ".devbox-logs", "clean");

  const input = clearInput({
    act: "clear",
    lines: ["worktrees"],
    list: list.list,
  });

  return { input, list, of, own };
};

describe.skipIf(!canLook)("the clear the hub's page starts", () => {
  const cannot = "devbox stopped on something it did not expect";

  test.each([
    ["nothing", () => ""],
    ["no JSON", () => "npm"],
    ["a look", () => '{"act":"look"}'],
    ["a path", (input: string) => input.replace("worktrees", "/etc")],
    ["another act", (input: string) => input.replace("clear", "list")],
    ["part of it", (input: string) => input.slice(0, -1)],
  ])("clears nothing when it is given %s", async (_, given) => {
    const { input, of } = await listedIn();
    const ended = await cleanCli(of, ["listed", RUN], undefined, given(input));

    expect(ended).toMatchObject({ code: 1, out: "" });
    expect(ended.err).toContain("nothing was cleared");
    expect(ended.err).not.toContain(of.base);
  });

  test("says so when the list is not the newest, and leaves the machine at rest", async () => {
    const { input, list, of } = await listedIn();
    const old = { list: "0".repeat(24), lines: "worktrees" };
    const other = input.replace(list.list, old.list);
    const ended = await cleanCli(of, ["listed", RUN], undefined, other);

    expect(ended.code).toBe(1);
    expect(ended.err).toContain("this machine has made a newer list since");
    const refused = await clearIn(of, old).catch(String);
    expect(refused).toContain("ClearRefused");

    const now = await inHome(of, cleanReader.now(of.home));

    expect(Option.getOrThrow(now)).toMatchObject({
      isCut: false,
      storage: { last: null, list: list.list, state: "ready" },
    });
  });

  test("takes only the name of a run", async () => {
    const { input, of } = await listedIn();
    const ended = await cleanCli(of, ["listed", "../x"], undefined, input);

    expect(ended.code).not.toBe(0);
    expect(ended.err).toContain("that is not the name of a run");
  });

  test("names no path when the system stops it", async () => {
    const { input, of, own } = await listedIn();
    mkdirSync(path.join(own, "lock"));
    const locked = await cleanCli(of, ["listed", RUN], undefined, input);

    expect(locked.code).toBe(1);
    expect(locked.err).toContain(cannot);
    expect(locked.err).not.toContain(of.base);
  });

  test("says that another one goes", async () => {
    const { input, of, own } = await listedIn();
    const lock = await inHome(of, lockFile(path.join(own, "lock")));
    const ended = await cleanCli(of, ["listed", RUN], undefined, input);
    lock.close();

    expect(ended.err).toContain("looking or clearing already");
  });
});
