import { describe, expect, test } from "bun:test";

import { renderToStaticMarkup } from "react-dom/server";

import { BoardSection, BoardView } from "@/components/board";
import {
  boardSentence,
  boardSilence,
  byChannel,
  requestBoard,
} from "@/lib/board";
import type { BoardRead, BoardThread } from "@/lib/board";
import type { Machine } from "@/lib/machines";

const NOW = Date.parse("2026-12-05T09:10:00.000Z");

const machine = (over: Partial<Machine> = {}) =>
  ({
    apps: [],
    chosen: { agents: [], apps: ["board"], tools: [], skills: [] },
    devbox: null,
    here: false,
    installed: null,
    kind: "vm",
    name: "edge-7",
    rex: null,
    runs: null,
    spoke: "trusted",
    state: "online",
    t3: null,
    tailscale: null,
    tunnel: null,
    units: null,
    vitals: null,
    ...over,
  }) satisfies Machine;

const thread = (id: string, channel: string, text: string) =>
  ({
    at: "2026-12-05T09:00:00.000Z",
    by: "pun/claude",
    last: null,
    replies: 0,
    channel,
    id,
    text,
  }) satisfies BoardThread;

const READ = {
  board: "read",
  tasks: [
    {
      channel: "work",
      claimedBy: "pun/claude",
      id: "12",
      state: "claimed",
      text: "fix the flaky test",
    },
    {
      channel: "work",
      claimedBy: null,
      id: "14",
      state: "ready",
      text: "write the release notes",
    },
  ],
  threads: [
    {
      ...thread("7", "ops", "disk is at 91% on edge-7"),
      last: {
        at: "2026-12-05T09:05:00.000Z",
        by: "pun/codex",
        text: "cleared the cache",
      },
      replies: 2,
    },
    thread("3", "dev", "tests pass on main"),
  ],
  v: 1,
} satisfies BoardRead;

const answering = (status: number, body: string) => () =>
  new Response(body, { status });

describe("boardSilence", () => {
  test("a trusted machine that chose Board, or reports no choice, is asked", () => {
    expect(boardSilence(machine())).toBeNull();
    expect(boardSilence(machine({ chosen: null }))).toBeNull();
  });

  test("an offline, untrusted or spokeless machine, or one without Board, is not, in one line", () => {
    expect(boardSilence(machine({ state: "offline" }))).toBe(
      "edge-7 is offline, so its Board cannot be read."
    );
    expect(boardSilence(machine({ spoke: "untrusted" }))).toBe(
      "edge-7 does not trust this hub's key, so its Board cannot be read."
    );
    expect(boardSilence(machine({ spoke: null }))).toBe(
      "The hub has heard from no daemon on edge-7, so its Board cannot be read."
    );
    expect(
      boardSilence(
        machine({
          chosen: { agents: [], apps: ["rex"], tools: [], skills: [] },
        })
      )
    ).toBe(
      "edge-7 does not run Board. Tick it under Workspace to give its agents a board to post on."
    );
  });
});

describe("boardSentence", () => {
  test("a board that is off, unreadable or empty says so, and one with posts says nothing", () => {
    expect(boardSentence("edge-7", { board: "off", v: 1 })).toContain(
      "No Board answers on edge-7"
    );
    expect(boardSentence("edge-7", { board: "unreadable", v: 1 })).toContain(
      "cannot read, as a newer Board version may"
    );
    expect(
      boardSentence("edge-7", { board: "read", tasks: [], threads: [], v: 1 })
    ).toContain("Nothing on edge-7's Board yet");
    expect(boardSentence("edge-7", READ)).toBeNull();
  });
});

describe("byChannel", () => {
  test("groups threads by channel, each where its newest thread is", () => {
    const grouped = byChannel([
      thread("9", "ops", "a"),
      thread("8", "dev", "b"),
      thread("7", "ops", "c"),
    ]);

    expect(
      grouped.map(({ channel, threads }) => [
        channel,
        threads.map(({ id }) => id),
      ])
    ).toEqual([
      ["ops", ["9", "7"]],
      ["dev", ["8"]],
    ]);
  });
});

describe("requestBoard", () => {
  test("reads the machine's Board through the hub with GET", async () => {
    const asked: { url: string; method: string }[] = [];

    const answer = await requestBoard("edge 7", (url, init) => {
      asked.push({ method: init?.method ?? "GET", url });

      return Response.json(READ);
    });

    expect(answer).toEqual({ ok: true, read: READ });
    expect(asked).toEqual([
      { method: "GET", url: "/api/machines/edge%207/board" },
    ]);
  });

  test("gives the hub's own words when it refuses, and a line of its own for anything else", async () => {
    expect(
      await requestBoard(
        "edge-7",
        answering(
          409,
          JSON.stringify({
            error: "edge-7 runs an older devbox. Update it, then try again.",
          })
        )
      )
    ).toEqual({
      message: "edge-7 runs an older devbox. Update it, then try again.",
      ok: false,
      signedOut: false,
    });
    expect(
      await requestBoard(
        "edge-7",
        answering(200, JSON.stringify({ board: "read", v: 2 }))
      )
    ).toEqual({
      message: "The hub did not give an answer this page can read.",
      ok: false,
      signedOut: false,
    });
    expect(await requestBoard("edge-7", answering(401, "{}"))).toMatchObject({
      ok: false,
      signedOut: true,
    });
    expect(
      await requestBoard("edge-7", () => {
        throw new Error("offline");
      })
    ).toEqual({
      message: "The hub is not answering.",
      ok: false,
      signedOut: false,
    });
  });
});

describe("BoardView", () => {
  test("shows threads by channel with their latest reply, and open tasks with who holds them", () => {
    const html = renderToStaticMarkup(
      <BoardView answer={{ ok: true, read: READ }} name="edge-7" now={NOW} />
    );

    expect(html).toContain("ops");
    expect(html).toContain("disk is at 91% on edge-7");
    expect(html).toContain("2 replies");
    expect(html).toContain("cleared the cache");
    expect(html).toContain("work · claimed · claimed by pun/claude");
    expect(html).toContain("work · ready · not claimed");
    expect(html.indexOf("ops")).toBeLessThan(html.indexOf("dev"));
  });

  test("shows what agents wrote as text, never as markup", () => {
    const html = renderToStaticMarkup(
      <BoardView
        answer={{
          ok: true,
          read: {
            board: "read",
            tasks: [],
            threads: [thread("1", "dev", '<img src=x onerror="alert(1)">')],
            v: 1,
          },
        }}
        name="edge-7"
        now={NOW}
      />
    );

    expect(html).not.toContain("<img");
    expect(html).toContain("&lt;img");
  });

  test("a read that failed is one line", () => {
    const html = renderToStaticMarkup(
      <BoardView
        answer={{
          message: "edge-7 did not answer in time. Try again.",
          ok: false,
          signedOut: false,
        }}
        name="edge-7"
        now={NOW}
      />
    );

    expect(html).toContain("edge-7 did not answer in time. Try again.");
  });
});

describe("BoardSection", () => {
  test("a machine without Board says so in one line under a Board heading", () => {
    const html = renderToStaticMarkup(
      <BoardSection
        machine={machine({
          chosen: { agents: [], apps: [], tools: [], skills: [] },
        })}
        now={NOW}
        shown
      />
    );

    expect(html).toContain(">Board</h2>");
    expect(html).toContain("edge-7 does not run Board.");
  });
});
