import { describe, expect, test } from "bun:test";

import { pollDelay } from "@/lib/install";
import type { LogChunk } from "@/lib/install";
import { delayOf, FOLLOW_START, followReducer } from "@/lib/run-log";

const chunk = (over: Partial<LogChunk> = {}) =>
  ({
    code: null,
    endedAt: null,
    from: 0,
    lines: ["line"],
    live: null,
    more: false,
    next: 5,
    status: "running",
    ...over,
  }) satisfies LogChunk;

describe("following a run's log", () => {
  test("a running chunk keeps reading", () => {
    const follow = followReducer(FOLLOW_START, {
      chunk: chunk(),
      type: "logged",
    });

    expect(follow.phase).toBe("reading");
    expect(follow.log.lines).toEqual(["line"]);
  });

  test("the last chunk of an ended run ends the follow", () => {
    const follow = followReducer(FOLLOW_START, {
      chunk: chunk({
        code: 0,
        endedAt: "2026-12-02T10:20:00Z",
        status: "ok",
      }),
      type: "logged",
    });

    expect(follow.phase).toBe("ended");
  });

  test("more log to read keeps following even when the run status is ok", () => {
    const follow = followReducer(FOLLOW_START, {
      chunk: chunk({ code: 0, more: true, status: "ok" }),
      type: "logged",
    });

    expect(follow.phase).toBe("reading");
  });

  test("three failed reads stop the follow", () => {
    const first = followReducer(FOLLOW_START, {
      message: "The hub is not answering.",
      type: "unread",
    });

    const second = followReducer(first, {
      message: "The hub is not answering.",
      type: "unread",
    });

    const stopped = followReducer(second, {
      message: "The hub is not answering.",
      type: "unread",
    });

    expect(stopped.phase).toBe("stopped");
    expect(stopped.log.misses).toBe(3);
  });

  test("retry clears trouble and reads again", () => {
    const stopped = followReducer(
      followReducer(
        followReducer(FOLLOW_START, {
          message: "The hub is not answering.",
          type: "unread",
        }),
        { message: "The hub is not answering.", type: "unread" }
      ),
      { message: "The hub is not answering.", type: "unread" }
    );

    const retrying = followReducer(stopped, { type: "retry" });

    expect(retrying.phase).toBe("reading");
    expect(retrying.log.misses).toBe(0);
    expect(retrying.log.trouble).toBeNull();
  });

  test("reads immediately until the first successful read, then uses the log poll delay", () => {
    expect(delayOf(FOLLOW_START)).toBe(0);

    const follow = followReducer(FOLLOW_START, {
      chunk: chunk(),
      type: "logged",
    });

    expect(delayOf(follow)).toBe(pollDelay(follow.log));
  });

  test("a run that has printed nothing yet is polled, not read again at once", () => {
    const quiet = followReducer(FOLLOW_START, {
      chunk: chunk({ lines: [], next: 0 }),
      type: "logged",
    });

    expect(quiet.phase).toBe("reading");
    expect(delayOf(quiet)).toBeGreaterThan(0);
  });
});
