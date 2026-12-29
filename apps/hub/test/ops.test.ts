import { describe, expect, test } from "bun:test";

import type { FetchLike } from "@/lib/auth";
import {
  journalNote,
  refusalOf,
  replyOf,
  requestJournal,
  requestRestart,
} from "@/lib/ops";
import { NOT_ANSWERING } from "@/lib/wait";

interface Answer {
  readonly cut?: boolean;
  readonly error?: string;
  readonly lines?: number | readonly string[];
  readonly restarted?: string;
  readonly unit?: string;
}

const answering = (
  status: number,
  body: Answer,
  heard: [string, RequestInit?][] = []
) => {
  const request: FetchLike = (url, init) => {
    heard.push([url, init]);

    return Response.json(body, { status });
  };

  return request;
};

const down: FetchLike = async (url) =>
  await Promise.reject(new TypeError(`${url} is offline`));

describe("a refusal of a root op", () => {
  test("reads as the hub's own sentence, ended with a stop", () => {
    expect(
      refusalOf(
        403,
        replyOf(
          JSON.stringify({
            error:
              "edge-7 does not allow rebooting, so nothing was done. Root on edge-7 can allow it: docs/daemon.md and the page of edge-7 on this hub say how",
          })
        ),
        "edge-7 did not take the reboot."
      )
    ).toEqual({
      message:
        "edge-7 does not allow rebooting, so nothing was done. Root on edge-7 can allow it: docs/daemon.md and the page of edge-7 on this hub say how.",
      ok: false,
      signedOut: false,
    });
  });

  test("falls back to a plain sentence when the reply says nothing", () => {
    for (const body of ["", "not json", JSON.stringify({ error: "  " })]) {
      expect(
        refusalOf(502, replyOf(body), "edge-7 did not restart x.service.")
      ).toEqual({
        message: "edge-7 did not restart x.service.",
        ok: false,
        signedOut: false,
      });
    }
  });

  test("says the session ended on a 401, whatever the reply says", () => {
    expect(
      refusalOf(401, replyOf(JSON.stringify({ error: "no" })), "fallback.")
    ).toEqual({
      message: "Your session ended. Sign in again.",
      ok: false,
      signedOut: true,
    });
  });
});

describe("a restart asked of the hub", () => {
  test("posts the unit to the machine's restart-unit route, and says it restarted", async () => {
    const heard: [string, RequestInit?][] = [];

    expect(
      await requestRestart(
        "edge 7",
        "nginx.service",
        answering(200, { restarted: "nginx.service" }, heard)
      )
    ).toEqual({ ok: true, value: "edge 7 restarted nginx.service." });
    expect(heard[0]?.[0]).toBe("/api/machines/edge%207/restart-unit");
    expect(heard[0]?.[1]?.method).toBe("POST");
    expect(heard[0]?.[1]?.body).toBe(JSON.stringify({ unit: "nginx.service" }));
  });

  test("shows the reason the machine gave when it refused", async () => {
    const why =
      "edge-7 runs that unit as a one-off job, and a hub restarts services and runs no one-off jobs. If it should run again, run it on edge-7 yourself.";

    expect(
      await requestRestart(
        "edge-7",
        "backup.service",
        answering(409, { error: why })
      )
    ).toEqual({ message: why, ok: false, signedOut: false });
  });

  test("says the hub is not answering when the request fails", async () => {
    expect(await requestRestart("edge-7", "a.service", down)).toEqual({
      message: NOT_ANSWERING,
      ok: false,
      signedOut: false,
    });
  });
});

describe("a journal asked of the hub", () => {
  test("asks for the unit and the line count, and brings back its lines", async () => {
    const heard: [string, RequestInit?][] = [];
    const journal = { cut: false, lines: ["one", "two"], unit: "ssh.service" };

    expect(
      await requestJournal(
        "edge-7",
        "ssh.service",
        200,
        answering(200, journal, heard)
      )
    ).toEqual({ ok: true, value: journal });
    expect(heard[0]?.[0]).toBe(
      "/api/machines/edge-7/journal?lines=200&unit=ssh.service"
    );
  });

  test("is refused, with the hub's reason, when the answer is not a journal", async () => {
    expect(
      await requestJournal(
        "edge-7",
        "ssh.service",
        50,
        answering(403, {
          error:
            "edge-7 does not allow showing a journal, so nothing was done. Root on edge-7 can allow it: docs/daemon.md and the page of edge-7 on this hub say how.",
        })
      )
    ).toEqual({
      message:
        "edge-7 does not allow showing a journal, so nothing was done. Root on edge-7 can allow it: docs/daemon.md and the page of edge-7 on this hub say how.",
      ok: false,
      signedOut: false,
    });
    expect(
      await requestJournal(
        "edge-7",
        "ssh.service",
        50,
        answering(200, { lines: 3 })
      )
    ).toEqual({
      message: "edge-7 gave no journal for ssh.service.",
      ok: false,
      signedOut: false,
    });
  });

  test("says how many lines came, and when the machine cut the answer", () => {
    expect(
      journalNote({ cut: false, lines: ["a"], unit: "a.service" }, 50)
    ).toBe("1 line, newest last.");
    expect(
      journalNote({ cut: true, lines: ["a", "b", "c"], unit: "a.service" }, 500)
    ).toBe(
      "3 lines of the 500 asked for. The machine cut the rest to fit one answer, so the oldest are left out."
    );
  });
});
