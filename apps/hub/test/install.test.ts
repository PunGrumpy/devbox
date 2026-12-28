import { describe, expect, test } from "bun:test";

import type { FetchLike } from "@/lib/auth";
import {
  appendChunk,
  atEnd,
  EMPTY_LOG,
  installersOf,
  MAX_LINES,
  MORE_MS,
  MOST_BACKOFF_MS,
  missedRead,
  POLL_MS,
  pollDelay,
  reports,
  requestInstall,
  requestLog,
} from "@/lib/install";
import type { InstallRequest, Job, LogChunk } from "@/lib/install";
import type { Machine } from "@/lib/machines";
import { refsOf } from "@/lib/skills";

const machine = (fields: Partial<Machine>) =>
  ({
    apps: [],
    chosen: null,
    devbox: null,
    here: false,
    installed: null,
    kind: "computer",
    name: "edge-1",
    rex: null,
    runs: null,
    spoke: "trusted",
    state: "online",
    t3: null,
    tailscale: null,
    tunnel: null,
    units: null,
    vitals: null,
    ...fields,
  }) satisfies Machine;

const chunk = (fields: Partial<LogChunk> = {}) =>
  ({
    code: null,
    endedAt: null,
    from: 0,
    lines: [],
    live: null,
    more: false,
    next: 0,
    status: "running",
    ...fields,
  }) satisfies LogChunk;

const JOB: Job = {
  installer: "edge 1",
  name: "edge-8",
  run: "20261203T101500Z-0a1b2c",
  target: "pun@edge-8.example.com",
};

const REQUEST: InstallRequest = {
  agents: ["claude"],
  apps: [],
  host: "edge-8.example.com",
  installer: "edge-1",
  jump: null,
  name: "edge-8",
  port: 22,
  skills: refsOf(["acme/skills@grill-me"]),
  tools: ["node"],
  user: "pun",
};

interface Seen {
  readonly init: RequestInit | undefined;
  readonly url: string;
}

const offline: FetchLike = () => {
  throw new Error("offline");
};

const recorder = (answer: () => Response) => {
  const seen: Seen[] = [];

  const request: FetchLike = (url, init) => {
    seen.push({ init, url });

    return answer();
  };

  return { request, seen };
};

describe("the log the page keeps", () => {
  test("adds each read's lines where the last one ended, and keeps the newest lines past the cap", () => {
    const first = appendChunk(
      EMPTY_LOG,
      chunk({ lines: ["one", "two"], next: 8 })
    );

    expect(first).toMatchObject({ lines: ["one", "two"], next: 8 });

    const many = Array.from({ length: MAX_LINES }, (_, index) => `${index}`);
    const full = appendChunk(first, chunk({ from: 8, lines: many, next: 90 }));

    expect(full.lines).toHaveLength(MAX_LINES);
    expect(full.lines.slice(0, 2)).toEqual(["0", "1"]);
    expect(full.dropped).toBe(2);
  });

  test("shows the line still being written after the others, as each read finds it", () => {
    const first = appendChunk(
      EMPTY_LOG,
      chunk({ lines: ["==> bun"], live: "downloading 20%", next: 8 })
    );

    expect(first).toMatchObject({
      lines: ["==> bun"],
      live: "downloading 20%",
      next: 8,
    });

    const redrawn = appendChunk(
      first,
      chunk({ from: 8, live: "downloading 30%", next: 8 })
    );

    expect(redrawn).toMatchObject({
      lines: ["==> bun"],
      live: "downloading 30%",
    });
    expect(
      appendChunk(
        redrawn,
        chunk({ from: 8, lines: ["downloading 30%"], next: 24 })
      )
    ).toMatchObject({ lines: ["==> bun", "downloading 30%"], live: null });
  });

  test("a read that starts anywhere but the log's end answers an older read, so it is dropped", () => {
    const log = appendChunk(EMPTY_LOG, chunk({ lines: ["one"], next: 4 }));

    expect(appendChunk(log, chunk({ lines: ["one"], next: 4 }))).toBe(log);
  });

  test("waits a second between reads, less while there is more, and backs off after failures to ten seconds", () => {
    expect(pollDelay(EMPTY_LOG)).toBe(POLL_MS);
    expect(pollDelay({ ...EMPTY_LOG, more: true })).toBe(MORE_MS);

    const delays = [1, 2, 3, 4, 5].map((misses) =>
      pollDelay({ ...EMPTY_LOG, misses })
    );

    expect(delays).toEqual([
      2000,
      4000,
      8000,
      MOST_BACKOFF_MS,
      MOST_BACKOFF_MS,
    ]);
    expect(pollDelay(missedRead(EMPTY_LOG, "x"))).toBe(2000);
  });

  test("keeps the view at its end only while the person left it there", () => {
    expect(
      atEnd({ clientHeight: 200, scrollHeight: 1000, scrollTop: 790 })
    ).toBe(true);
    expect(
      atEnd({ clientHeight: 200, scrollHeight: 1000, scrollTop: 400 })
    ).toBe(false);
  });
});

describe("the machines an install involves", () => {
  test("installs from a machine whose spoke trusts this hub and answers, this hub's own first", () => {
    expect(
      installersOf([
        machine({ name: "edge-2" }),
        machine({ name: "edge-3", spoke: "untrusted" }),
        machine({ name: "edge-4", state: "offline" }),
        machine({ name: "edge-5", spoke: null }),
        machine({ here: true, name: "edge-1" }),
      ])
    ).toEqual(["edge-1", "edge-2"]);
  });

  test("a machine reports by that name, in any case, while its spoke trusts this hub and it is not offline", () => {
    expect(reports([machine({ name: "EDGE-8", spoke: null })], "edge-8")).toBe(
      false
    );
    expect(
      reports([machine({ name: "EDGE-8", state: "offline" })], "edge-8")
    ).toBe(false);
    expect(reports([machine({ name: "EDGE-8" })], "edge-8")).toBe(true);
  });
});

describe("requestInstall", () => {
  test("posts what to install to the installer's path, and gives the run it started", async () => {
    const { request, seen } = recorder(() =>
      Response.json({ run: JOB.run }, { status: 202 })
    );

    expect(await requestInstall(REQUEST, request)).toEqual({
      ok: true,
      run: JOB.run,
    });

    expect(
      seen.map(({ init, url }) => [url, init?.method, init?.body])
    ).toEqual([
      [
        "/api/machines/edge-1/install",
        "POST",
        JSON.stringify({
          agents: ["claude"],
          apps: [],
          host: "edge-8.example.com",
          jump: null,
          name: "edge-8",
          port: 22,
          skills: ["acme/skills@grill-me"],
          tools: ["node"],
          user: "pun",
        }),
      ],
    ]);
  });

  test("says the hub's words when it refuses, ends the session on 401, and says when the hub is gone", async () => {
    const busy = recorder(() =>
      Response.json(
        { error: "edge-1 runs an older devbox. Update it, then try again." },
        { status: 409 }
      )
    );

    expect(await requestInstall(REQUEST, busy.request)).toEqual({
      message: "edge-1 runs an older devbox. Update it, then try again.",
      ok: false,
      signedOut: false,
    });

    const out = recorder(() => new Response(null, { status: 401 }));

    expect(await requestInstall(REQUEST, out.request)).toMatchObject({
      ok: false,
      signedOut: true,
    });

    expect(await requestInstall(REQUEST, offline)).toEqual({
      message: "The hub is not answering.",
      ok: false,
      signedOut: false,
    });

    const odd = recorder(() => Response.json({}, { status: 202 }));

    expect(await requestInstall(REQUEST, odd.request)).toMatchObject({
      message:
        "The hub did not give an answer this page can read, and edge-1 may have acted on the request. Activity on its page shows whether a run started.",
      ok: false,
    });
  });
});

describe("requestLog", () => {
  test("reads the run from a byte through the installer's path, with its name encoded", async () => {
    const answer = chunk({ from: 40, lines: ["==> node"], next: 49 });
    const { request, seen } = recorder(() => Response.json(answer));

    expect(await requestLog(JOB, 40, request)).toEqual({
      chunk: answer,
      ok: true,
    });
    expect(seen.map(({ url }) => url)).toEqual([
      `/api/machines/edge%201/log?from=40&run=${JOB.run}`,
    ]);
  });

  test("a refusal or an answer that is not a log is a failed read with a reason", async () => {
    const late = recorder(() =>
      Response.json({ error: "edge 1 did not answer in time" }, { status: 504 })
    );

    expect(await requestLog(JOB, 0, late.request)).toMatchObject({
      message: "edge 1 did not answer in time.",
      ok: false,
    });

    const odd = recorder(() => Response.json({ lines: "no" }));

    expect(await requestLog(JOB, 0, odd.request)).toMatchObject({
      message: "The hub did not give an answer this page can read.",
      ok: false,
    });
  });
});
