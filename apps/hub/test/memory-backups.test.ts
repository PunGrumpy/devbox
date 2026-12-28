import { beforeAll, describe, expect, test } from "bun:test";
import path from "node:path";

import { z } from "zod";

import type { BackupSetup, Machine } from "@/lib/machines";
import {
  firstBackup,
  isNoneSetUp,
  keptSettings,
  memoryAbout,
  memoryActsOn,
  partsDone,
  SETUP_PARTS,
  setupStand,
  STOP_WORDS,
  stopOf,
  takesText,
} from "@/lib/memory-backups";
import type { MemoryAct } from "@/lib/memory-backups";

import { machine } from "./support/machine";

const toldSchema = z.object({
  codes: z.record(z.string(), z.number()),
  sources: z.array(z.string()),
  steps: z.record(z.string(), z.string()),
});

let told: z.infer<typeof toldSchema> = { codes: {}, sources: [], steps: {} };

beforeAll(async () => {
  const ran = Bun.spawn(
    [process.execPath, path.join(import.meta.dir, "hub-side", "backups.ts")],
    { stdin: Response.json([]) }
  );

  told = toldSchema.parse(await new Response(ran.stdout).json());
});

const SETUP = {
  off: false,
  place: "r2",
  running: false,
  sealTo: "a-key",
  snapshots: [{ at: "2026-12-28T20:31:00Z", bytes: 48e6, id: "1a2b3c4d" }],
  takes: ["claude"],
  timer: "on",
  why: null,
} satisfies BackupSetup;

const having = (over: Partial<BackupSetup> = {}, own: Partial<Machine> = {}) =>
  machine("edge-7", { backupSetup: { ...SETUP, ...over }, ...own });

const { sealTo, ...KEYLESS } = SETUP;

const NEW = { place: null, snapshots: [], takes: [], timer: "off" };

describe("what a machine prints as its backups are turned on", () => {
  test("moves its row on, one part at a time, and is known by every word of it", () => {
    const { kept = "", opened = "", started = "", tried = "" } = told.steps;
    const lines = [opened, tried, kept, "up: installing", started];

    expect(Object.keys(told.steps)).toHaveLength(4);
    expect(
      lines.map((_, index) => partsDone(lines.slice(0, index + 1)))
    ).toEqual([1, 2, 2, 2, 3]);
    expect(partsDone([])).toBe(0);
    expect(SETUP_PARTS).toHaveLength(4);
    expect(keptSettings([opened, tried])).toBe(false);
    expect(keptSettings(lines)).toBe(true);
  });

  test("has words of its own for every way it can end", () => {
    expect(
      Object.values(told.codes).map((code) => String(stopOf(code)))
    ).toEqual(Object.keys(told.codes));
    expect(Object.keys(STOP_WORDS).toSorted()).toEqual(
      Object.keys(told.codes).toSorted()
    );

    const said = Object.values(STOP_WORDS).map((words) => words("edge-7"));

    expect(new Set(said.map(({ why }) => why)).size).toBe(said.length);
    expect(new Set(said.map(({ next }) => next)).size).toBe(said.length);
    expect(stopOf(1)).toBeNull();
    expect(stopOf(null)).toBeNull();
  });
});

test("a machine's sources have the names the page gives agents", () => {
  expect(takesText({ takes: told.sources })).toBe(
    "Claude Code, T3 Code, Codex, Gemini, Grok, Cursor, OpenCode and skills"
  );
  expect(takesText({ takes: ["claude", "code"] })).toBe("Claude Code and code");
  expect(takesText({ takes: [] })).toBeNull();
});

describe("what a row offers", () => {
  test.each<[string, Partial<BackupSetup>, MemoryAct[]]>([
    ["on", {}, ["back-up", "restore", "change", "turn-off"]],
    ["backing up now", { running: true }, ["restore", "change", "turn-off"]],
    [
      "on, with no backup yet",
      { snapshots: [] },
      ["back-up", "change", "turn-off"],
    ],
    [
      "turned off",
      { off: true, timer: "off" },
      ["turn-on", "restore", "change"],
    ],
    [
      "set up by hand, run from cron",
      { timer: "off" },
      ["turn-on", "restore", "change"],
    ],
    ["set up by hand, no systemd", { timer: "none" }, ["restore"]],
    ["not set up", NEW, ["set-up"]],
    ["not set up, no systemd", { ...NEW, timer: "none" }, []],
  ])("an owner where backups are %s", (_, over, acts) => {
    expect(memoryActsOn(having(over, { role: "owner" }))).toEqual(acts);
  });

  test("a member is a backup now and nothing else, and a viewer nothing", () => {
    expect(memoryActsOn(having({}, { role: "member" }))).toEqual(["back-up"]);
    expect(memoryActsOn(having({ timer: "off" }, { role: "member" }))).toEqual(
      []
    );
    expect(memoryActsOn(having({}, { role: "viewer" }))).toEqual([]);
  });

  test("nothing where the hub cannot ask", () => {
    expect(memoryActsOn(having({}, { state: "offline" }))).toEqual([]);
    expect(memoryActsOn(having({}, { spoke: "untrusted" }))).toEqual([]);
    expect(memoryActsOn(machine("edge-7"))).toEqual([]);
  });
});

describe("who the setup picks", () => {
  test("is every machine that can and has none yet", () => {
    expect(setupStand(having(NEW))).toEqual({
      can: true,
      isNew: true,
      note: null,
    });
  });

  test("is no machine that has some, which can still be picked and says so", () => {
    for (const over of [{}, { off: true, timer: "off" }, { timer: "off" }]) {
      const { can, isNew, note } = setupStand(having(over));

      expect({ can, isNew }).toEqual({ can: true, isNew: false });
      expect(note).toContain("Cloudflare R2");
    }
  });

  test.each([
    ["offline", having(NEW, { state: "offline" }), /^Offline/u],
    ["not trusting", having(NEW, { spoke: "untrusted" }), /trust/u],
    ["without devbox", machine("edge-7", { spoke: null }), /not set up/u],
    ["too old", machine("edge-7"), /too old/u],
    ["a Mac", having({ ...NEW, timer: "none" }, { kind: "mac" }), /^A Mac/u],
    ["without systemd", having({ ...NEW, timer: "none" }), /no systemd/u],
    [
      "without a key",
      machine("edge-7", { backupSetup: { ...KEYLESS, ...NEW } }),
      /key/u,
    ],
  ])("is none that is %s, which says why", (_, one, why) => {
    const { can, isNew, note } = setupStand(one);

    expect({ can, isNew }).toEqual({ can: false, isNew: false });
    expect(note).toMatch(why);
  });
});

test("nothing is set up only where no machine reports settings or a backup", () => {
  expect(isNoneSetUp([])).toBe(true);
  expect(isNoneSetUp([machine("lab-3"), having(NEW)])).toBe(true);
  expect(isNoneSetUp([having(NEW), having({ off: true })])).toBe(false);
  expect(isNoneSetUp([machine("lab-3", { backup: { last: "never" } })])).toBe(
    false
  );
});

test("a row says where they go, and where no timer starts one", () => {
  expect(memoryAbout(machine("edge-7"))).toBe("Agent memory");
  expect(memoryAbout(having())).toBe("Agent memory, to Cloudflare R2");
  expect(memoryAbout(having({ off: true, timer: "off" }))).toBe(
    "Agent memory, to Cloudflare R2"
  );
  expect(memoryAbout(having({ place: "other", timer: "none" }))).toBe(
    "Agent memory, to a repository of its own, with no nightly timer"
  );
});

const failedAt = (at: string) =>
  ({ at, last: "failed", workedAt: null }) as const;

describe("the first backup after a machine is turned on", () => {
  const BEFORE = "2026-12-28T03:30:00Z";
  const AFTER = "2026-12-29T01:00:00Z";

  test.each([
    ["before the machine reports one", having({}, { backup: null }), null],
    ["while it runs", having({ running: true }), null],
    [
      "while it runs over one from before",
      having({ running: true }, { backup: { at: BEFORE, last: "ok" } }),
      BEFORE,
    ],
    [
      "while the machine still reports the one before",
      having({}, { backup: failedAt(BEFORE) }),
      BEFORE,
    ],
    [
      "where the setup let go of the one before",
      having({}, { backup: { last: "never" } }),
      BEFORE,
    ],
  ])("still goes %s", (_, shown, was) => {
    expect(firstBackup(shown, was)).toEqual({ phase: "going" });
  });

  test("ended once another run than the one before did, well or not", () => {
    expect(
      firstBackup(having({}, { backup: { at: AFTER, last: "ok" } }), BEFORE)
    ).toEqual({ phase: "done", size: "48 MB" });
    expect(
      firstBackup(
        having({ why: "no room left" }, { backup: failedAt(AFTER) }),
        BEFORE
      )
    ).toEqual({ phase: "failed", why: "no room left" });
  });
});
