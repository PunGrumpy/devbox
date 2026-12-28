import { describe, expect, test } from "bun:test";

import { setupCopy } from "@/lib/copy-setup";
import { standingOf } from "@/lib/copy-standing";
import type { Copying } from "@/lib/copying";
import type { Machine } from "@/lib/machines";

import { edge, setUp } from "./support/copying";

const RUN = "20261202-095900-aaaa";
const keys = new Set(["agents/claude"]);

const standing = (to: Machine, copying: Copying | null = null) =>
  standingOf(setupCopy(edge(), to), to, copying);

const bare = (over: Partial<Machine> = {}) => setUp("build-2", {}, over);

const same = (over: Partial<Machine> = {}) =>
  edge({ name: "build-2", ...over });

const updating = {
  runs: [
    {
      endedAt: null,
      id: RUN,
      startedAt: "2026-12-02T09:59:00Z",
      status: "running",
      tail: [],
      what: "update",
    },
  ],
};

describe("what a person can do about a copy", () => {
  test("is to start one where the machine lacks something and takes it", () => {
    expect(standing(bare())).toEqual({
      isAgain: false,
      kind: "ready",
      restarts: [],
      waits: false,
    });
  });

  test("is nothing where it takes none, with the reason", () => {
    expect(standing(bare({ state: "offline" }))).toEqual({
      kind: "blocked",
      why: "offline",
    });
    expect(standing(bare({ spoke: "untrusted" }))).toEqual({
      kind: "blocked",
      why: "untrusted",
    });
  });

  test("is to wait while the machine sets itself up, unless nothing is left to copy", () => {
    expect(standing(bare(updating))).toEqual({ kind: "busy" });
    expect(standing(same(updating))).toEqual({ kind: "settled" });
  });

  test("is to wait while one runs, and until the machine says what it has now", () => {
    expect(standing(bare(), { keys, hasMore: true, phase: "asking" })).toEqual({
      hasMore: true,
      kind: "going",
    });
    expect(
      standing(bare({ state: "offline" }), {
        keys,
        hasMore: false,
        line: null,
        phase: "going",
        run: RUN,
        trouble: null,
      })
    ).toEqual({ hasMore: false, kind: "going" });
    expect(standing(bare(), { keys, phase: "done", run: RUN })).toEqual({
      kind: "reporting",
    });
  });

  test("is to try again after one that stopped or was refused, or to say yes to a restart it waits for", () => {
    const stopped = { keys, phase: "stopped", run: RUN, why: null } as const;

    expect(standing(bare(), { ...stopped, waits: false })).toMatchObject({
      isAgain: true,
      kind: "ready",
      waits: false,
    });
    expect(standing(bare(), { ...stopped, waits: true })).toMatchObject({
      isAgain: true,
      kind: "ready",
      waits: true,
    });
    expect(
      standing(bare(), { keys, message: "Busy.", phase: "refused" })
    ).toMatchObject({ isAgain: true, kind: "ready", waits: false });
  });

  test("is nothing once the machine has it all, also after a copy that stopped", () => {
    expect(standing(same())).toEqual({ kind: "settled" });
    expect(
      standing(same(), {
        keys,
        phase: "stopped",
        run: RUN,
        waits: false,
        why: null,
      })
    ).toEqual({ kind: "settled" });
  });
});
