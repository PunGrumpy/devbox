import { describe, expect, test } from "bun:test";
import { createHmac, timingSafeEqual } from "node:crypto";

import type { MachineState, Snapshot } from "@devbox/machine/snapshot.ts";
import { Effect, Fiber, Option, Result } from "effect";
import { TestClock } from "effect/testing";

import { HISTORY_LIMIT } from "../src/hub/history.ts";
import { hookOf, notify } from "../src/hub/notify.ts";
import type { Hook } from "../src/hub/notify.ts";
import { restore } from "../src/hub/saved.ts";
import { nextWatch, sentence } from "../src/hub/watch.ts";
import type { Notice, Watch } from "../src/hub/watch.ts";
import { makeMachine } from "./support/host.ts";
import type { FakeMachine } from "./support/host.ts";
import { runWith } from "./support/run.ts";

const T0 = Date.parse("2026-11-27T00:00:00.000Z");
const MINUTE = 60_000;

const sampleAt = (minute: number, state: MachineState) =>
  ({
    generatedAt: new Date(T0 + minute * MINUTE).toISOString(),
    tailscale: true,
    machines: [
      {
        name: "edge-7",
        here: false,
        kind: "computer",
        tailscale: null,
        latencyMs: null,
        t3: null,
        vitals: null,
        spoke: null,
        rex: null,
        apps: [],
        chosen: null,
        installed: null,
        settingUp: false,
        backup: null,
        units: null,
        devbox: null,
        runs: null,
        lastHeard: null,
        state,
      },
    ],
  }) satisfies Snapshot;

const saidThrough = (
  last: number,
  stateAt: (minute: number) => MachineState,
  from?: Watch
) => {
  let watch = from;
  const said: (readonly [number, string])[] = [];

  for (let minute = 0; minute <= last; minute += 1) {
    const next = nextWatch(watch, sampleAt(minute, stateAt(minute)));
    ({ watch } = next);
    said.push(...next.notices.map((n) => [minute, sentence(n)] as const));
  }

  return said;
};

const offlineFrom =
  (down: number, up = Infinity) =>
  (minute: number) =>
    minute >= down && minute < up ? "offline" : "t3";

const answersOnceAtMinute20 = (minute: number) =>
  minute >= 1 && minute !== 20 ? "offline" : "t3";

describe("reminders while a machine stays down", () => {
  test("down for 31 minutes is one reminder, and for 61 minutes another", () => {
    expect(saidThrough(62, offlineFrom(1))).toEqual([
      [2, "edge-7 went offline"],
      [32, "edge-7 has been offline for 30 minutes"],
      [62, "edge-7 has been offline for 1 hour"],
    ]);
    expect(saidThrough(61, offlineFrom(1))).toHaveLength(2);
  });

  test("coming back is said, and no reminder follows", () => {
    expect(saidThrough(200, offlineFrom(1, 40))).toEqual([
      [2, "edge-7 went offline"],
      [32, "edge-7 has been offline for 30 minutes"],
      [41, "edge-7 is back online, and T3 Code answers"],
    ]);
  });

  test("one answer while down does not reset the reminder", () => {
    expect(saidThrough(32, answersOnceAtMinute20).at(-1)).toEqual([
      32,
      "edge-7 has been offline for 30 minutes",
    ]);
  });
});

const SAVED_BEFORE_REMINDERS = `${JSON.stringify({
  savedAt: "2026-11-27T00:00:00.000Z",
  history: {
    sampleSeconds: 60,
    startedAt: "2026-11-26T23:00:00.000Z",
    states: { "edge-7": "22" },
  },
  watch: {
    announced: { "edge-7": "t3" },
    pending: { "edge-7": { state: "offline", samples: 1 } },
  },
})}\n`;

describe("a hub.json saved before reminders", () => {
  test("restores, and a machine that goes down from there is reminded about", () => {
    const resumed = Option.getOrThrow(
      restore(SAVED_BEFORE_REMINDERS, T0 + MINUTE, HISTORY_LIMIT)
    );

    expect(resumed.watch).toEqual({
      announced: { "edge-7": "t3" },
      pending: { "edge-7": { state: "offline", samples: 1 } },
      down: {},
    });
    expect(
      saidThrough(31, offlineFrom(0), resumed.watch).map(([, s]) => s)
    ).toEqual([
      "edge-7 went offline",
      "edge-7 has been offline for 30 minutes",
    ]);
  });
});

const SECRET = `whsec_${Buffer.from("made-up-notify-secret-bytes").toString("base64")}`;
const URL_ = "https://ntfy.example.com/machines";

const WENT: Notice = {
  kind: "change",
  machine: "edge-7",
  from: "t3",
  to: "offline",
  at: "2026-11-27T00:02:00.000Z",
};

const verifies = (
  secret: string,
  headers: Readonly<Record<string, string>>,
  body: string
) => {
  const key = Buffer.from(secret.replace(/^whsec_/u, ""), "base64");
  const signedContent = `${headers["webhook-id"]}.${headers["webhook-timestamp"]}.${body}`;
  const expected = createHmac("sha256", key).update(signedContent).digest();

  return (headers["webhook-signature"] ?? "").split(" ").some((entry) => {
    const [version, signature = ""] = entry.split(",");
    const given = Buffer.from(signature, "base64");

    return (
      version === "v1" &&
      given.length === expected.length &&
      timingSafeEqual(given, expected)
    );
  });
};

const hook = (secret?: string) =>
  Option.getOrThrow(Result.getOrThrow(hookOf(URL_, secret)));

const sentAll = async (m: FakeMachine, to: Hook, notices: readonly Notice[]) =>
  await runWith(
    m,
    Effect.gen(function* () {
      const fiber = yield* Effect.forkChild(notify(to, notices));
      yield* TestClock.adjust("1 minute");

      return yield* Fiber.join(fiber);
    }).pipe(Effect.provide(TestClock.layer()))
  );

const notified = async (m: FakeMachine, secret?: string) =>
  await sentAll(m, hook(secret), [WENT]);

const BLOCKED: Notice = {
  kind: "program",
  machine: "edge-7",
  session: "session:1",
  block: "block:2",
  program: "claude",
  to: "blocked",
  at: "2026-11-27T00:02:00.000Z",
};

describe("what a receiver is sent", () => {
  test("with no secret, the request is what it was before signing", async () => {
    const m = makeMachine();
    const { value } = await notified(m);
    expect(value).toBe(true);
    expect(m.posts).toEqual([
      {
        url: URL_,
        body: "edge-7 went offline",
        contentType: "text/plain; charset=utf-8",
      },
    ]);
  });

  test("with a secret, the signature verifies, and not with another secret or body", async () => {
    const m = makeMachine();
    await notified(m, SECRET);
    const [posted] = m.posts;
    const headers = posted?.headers ?? {};

    expect(posted?.body).toBe("edge-7 went offline");
    expect(headers["webhook-id"]).toMatch(/^msg_[0-9a-f]{32}$/u);
    expect(verifies(SECRET, headers, "edge-7 went offline")).toBe(true);
    expect(
      verifies(
        `whsec_${Buffer.from("another-made-up-secret").toString("base64")}`,
        headers,
        "edge-7 went offline"
      )
    ).toBe(false);
    expect(verifies(SECRET, headers, "edge-7 is back online")).toBe(false);
  });

  test("a send that fails is tried again with the same id", async () => {
    const m = makeMachine();
    let answered = 0;
    m.answerPost = () => {
      answered += 1;

      return answered > 1;
    };

    const { value } = await notified(m, SECRET);
    const ids = m.posts.map((p) => p.headers?.["webhook-id"]);

    expect(value).toBe(true);
    expect(ids).toHaveLength(2);
    expect(new Set(ids).size).toBe(1);
    expect(
      m.posts.every((p) => verifies(SECRET, p.headers ?? {}, p.body))
    ).toBe(true);
  });

  test("a receiver that never answers is tried three times in all", async () => {
    const m = makeMachine();
    m.webhookUp = false;
    const { value } = await notified(m, SECRET);
    expect(value).toBe(false);
    expect(m.posts).toHaveLength(3);
  });

  test("a receiver that answers 500 has not taken the notice, and is tried three times", async () => {
    const m = makeMachine();
    m.answerPost = () => ({ status: 500, body: "" });
    const { value } = await notified(m, SECRET);
    expect(value).toBe(false);
    expect(m.posts).toHaveLength(3);
  });

  test("a program notice says its kind in a header, and is signed like any other", async () => {
    const m = makeMachine();
    await sentAll(m, hook(SECRET), [BLOCKED]);
    const [posted] = m.posts;

    expect(posted?.body).toBe("claude on edge-7 is waiting for you");
    expect(posted?.headers?.["devbox-kind"]).toBe("program");
    expect(verifies(SECRET, posted?.headers ?? {}, posted?.body ?? "")).toBe(
      true
    );
  });

  test("a usage notice says its kind in a header, and is sent with programs left out", async () => {
    const m = makeMachine();

    await sentAll(m, { ...hook(SECRET), programs: false }, [
      BLOCKED,
      {
        kind: "usage",
        machine: "edge-7",
        reading: "disk",
        to: "high",
        percent: 96,
        at: "2026-11-27T00:02:00.000Z",
      },
    ]);

    expect(m.posts.map((p) => [p.body, p.headers?.["devbox-kind"]])).toEqual([
      ["The disk on edge-7 is 96% full", "usage"],
    ]);
  });

  test("a unit notice says its kind in a header, and is sent with programs left out", async () => {
    const m = makeMachine();

    await sentAll(m, { ...hook(SECRET), programs: false }, [
      {
        kind: "unit",
        machine: "edge-7",
        unit: "t3code.service",
        to: "looping",
        restarts: 3,
        at: "2026-11-27T00:03:00.000Z",
      },
    ]);

    expect(m.posts.map((p) => [p.body, p.headers?.["devbox-kind"]])).toEqual([
      ["t3code.service on edge-7 has restarted 3 times in 15 minutes", "unit"],
    ]);
  });

  test("a backup notice says its kind in a header, and is sent with programs left out", async () => {
    const m = makeMachine();

    await sentAll(m, { ...hook(SECRET), programs: false }, [
      {
        kind: "backup",
        machine: "edge-7",
        to: "failed",
        workedAt: null,
        at: "2026-11-27T00:03:00.000Z",
      },
    ]);

    expect(m.posts.map((p) => [p.body, p.headers?.["devbox-kind"]])).toEqual([
      ["The last backup on edge-7 failed", "backup"],
    ]);
  });

  test("a project notice says its kind in a header, and is sent with programs left out", async () => {
    const m = makeMachine();

    await sentAll(m, { ...hook(SECRET), programs: false }, [
      {
        kind: "project",
        machine: "edge-7",
        project: "web",
        to: "down",
        why: "nothing answers on port 3000",
        at: "2026-11-27T00:03:00.000Z",
      },
    ]);

    expect(m.posts.map((p) => [p.body, p.headers?.["devbox-kind"]])).toEqual([
      [
        "web on edge-7 stopped answering: nothing answers on port 3000",
        "project",
      ],
    ]);
  });

  test("two programs that block in one poll get two ids", async () => {
    const m = makeMachine();
    await sentAll(m, hook(SECRET), [BLOCKED, { ...BLOCKED, block: "block:5" }]);
    const ids = m.posts.map((p) => p.headers?.["webhook-id"]);

    expect(new Set(ids).size).toBe(2);
  });

  test("DEVBOX_HUB_NOTIFY_REX=0 sends machine notices and no program notices", async () => {
    const m = makeMachine();

    const quiet = Option.getOrThrow(
      Result.getOrThrow(hookOf(URL_, undefined, "0"))
    );

    await sentAll(m, quiet, [BLOCKED, WENT]);

    expect(m.posts.map((p) => p.body)).toEqual(["edge-7 went offline"]);
  });

  test("a secret that is not base64 sends nothing, and says so without the secret", () => {
    const refused = hookOf(URL_, "not base64!");
    expect(Result.isFailure(refused)).toBe(true);
    expect(Result.isFailure(refused) && refused.failure).not.toContain(
      "not base64!"
    );
  });
});
