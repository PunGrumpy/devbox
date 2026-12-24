import { describe, expect, test } from "bun:test";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  readFileSync,
  statSync,
} from "node:fs";
import path from "node:path";

import {
  carryWorkspace,
  HALF_GAP_MS,
  LOG_GAP_MS,
  REPORT_GAP_MS,
  STALE_MS,
  workspaceSocketIn,
  workspaceStateIn,
} from "@devbox/daemon/agent-socket.ts";
import type { Link, Pushed } from "@devbox/daemon/agent-socket.ts";
import { WorkspaceStatus } from "@devbox/machine/vitals.ts";
import { WorkspaceFrame } from "@devbox/machine/wire.ts";
import {
  AGENT_PROTOCOL,
  MAX_AGENT_LINE_BYTES,
  ToAgent,
} from "@devbox/machine/workspace.ts";
import { Effect, Fiber, Schema } from "effect";
import { constUndefined } from "effect/Function";
import { TestClock } from "effect/testing";

import { connectAgent, halfLine, HELLO } from "./support/agent.ts";
import type { FakeAgent } from "./support/agent.ts";
import { makeMachine } from "./support/host.ts";
import type { FakeMachine } from "./support/host.ts";
import { readJson } from "./support/json.ts";
import { PASSWD, writeRoot } from "./support/proc.ts";
import { poll, runWith } from "./support/run.ts";

const USER = "edge";
const HUB = "https://hub.example.com";
const KEY = "A".repeat(43);

const HALF = halfLine({ devbox: { version: "0.2.0", commit: "1a2b3c4" } });

const until = async <T>(look: () => T | undefined) => {
  const found = await poll(look, 400, 5);

  if (found === undefined) {
    throw new Error("waited two seconds and it did not happen");
  }

  return found;
};

const waitFor = <T>(look: () => T | undefined) =>
  Effect.promise(async () => await until(look));

const settle = Effect.promise(async () => {
  await Bun.sleep(30);
});

const runtimeOf = (m: FakeMachine) => path.join(m.base, "run", "devboxd");

const rootMachine = ({ runtime = true } = {}) => {
  const m = makeMachine({ uid: 0, systemd: true });
  writeRoot(m, "etc/passwd", PASSWD);

  if (runtime) {
    mkdirSync(runtimeOf(m), { recursive: true });
    chmodSync(runtimeOf(m), 0o755);
  }

  return m;
};

const agentOn = (m: FakeMachine) =>
  Effect.promise(
    async () => await connectAgent(workspaceSocketIn(runtimeOf(m)))
  );

const greeted = (m: FakeMachine) =>
  Effect.gen(function* () {
    const agent = yield* agentOn(m);
    agent.send(HELLO);
    yield* settle;

    return agent;
  });

const linked = async (
  m: FakeMachine,
  play: (link: Link) => Effect.Effect<void>,
  user = USER
) =>
  await runWith(
    m,
    Effect.scoped(
      Effect.gen(function* () {
        const link = yield* carryWorkspace({ user, runtime: runtimeOf(m) });
        yield* play(link);
      })
    ).pipe(Effect.provide(TestClock.layer()))
  );

const pushedSoFar = (link: Link) =>
  Effect.gen(function* () {
    const seen: Pushed[] = [];

    for (;;) {
      const next = yield* Effect.forkChild(link.pushed);
      yield* settle;
      const taken = next.pollUnsafe();

      if (taken === undefined) {
        yield* Fiber.interrupt(next);

        return seen;
      }

      seen.push(yield* Fiber.join(next));
    }
  });

const missingOf = (link: Link) =>
  Effect.map(link.status, (status) => status.missing);

const halfOf = (round: number) =>
  halfLine({ devbox: { version: `0.2.${round}`, commit: "1a2b3c4" } });

const collecting = (link: Link) =>
  Effect.gen(function* () {
    const seen: Pushed[] = [];
    yield* Effect.forkChild(
      Effect.forever(
        Effect.map(link.pushed, (pushed) => {
          seen.push(pushed);
        })
      )
    );

    return seen;
  });

const framesIn = (seen: readonly Pushed[]) =>
  seen.flatMap((pushed) => (pushed.kind === "frame" ? [pushed.text] : []));

const reportsIn = (seen: readonly Pushed[]) =>
  seen.filter((pushed) => pushed.kind === "report").length;

const goneAt = (link: Link, at: number) =>
  waitFor(() =>
    Effect.runSync(missingOf(link)) ===
    `the workspace agent disconnected at ${new Date(at).toISOString()}`
      ? true
      : undefined
  );

const closedAgent = (agent: FakeAgent) =>
  waitFor(() => (agent.closed() ? true : undefined));

describe("devboxd's socket for the workspace", () => {
  test("binds in the directory systemd made, sets it 0600, and only then gives it to the user's uid and gid", async () => {
    const m = rootMachine();
    const socket = workspaceSocketIn(runtimeOf(m));

    await linked(m, () =>
      Effect.sync(() => {
        expect(m.owners.get(socket)).toEqual({
          uid: 1000,
          gid: 1000,
          mode: 0o600,
        });
        expect(statSync(socket).isSocket()).toBe(true);
        expect(statSync(socket).mode & 0o777).toBe(0o600);
        expect(statSync(runtimeOf(m)).mode & 0o777).toBe(0o755);
      })
    );
  });

  test("makes no directory of its own: with none there, it binds nothing and missing says so", async () => {
    const m = rootMachine({ runtime: false });
    const socket = workspaceSocketIn(runtimeOf(m));

    const { err } = await linked(m, (link) =>
      Effect.gen(function* () {
        expect(yield* missingOf(link)).toBe(
          `devboxd could not take the workspace agent's connections at ${socket}`
        );
      })
    );

    expect(existsSync(runtimeOf(m))).toBe(false);
    expect(m.owners.size).toBe(0);
    expect(err).toContain(`devboxd: carries no workspace for ${USER}`);
  });

  test("a user who is not here, and root, get no socket, and missing says why", async () => {
    const m = rootMachine();

    await linked(
      m,
      (link) =>
        Effect.gen(function* () {
          expect(yield* missingOf(link)).toBe("there is no user dev here");
          expect(yield* link.status).toMatchObject({
            user: "dev",
            heardAt: null,
          });
        }),
      "dev"
    );

    await linked(
      m,
      (link) =>
        Effect.gen(function* () {
          expect(yield* missingOf(link)).toBe(
            "root is uid 0, and devboxd carries no workspace as root"
          );
        }),
      "root"
    );

    expect(existsSync(workspaceSocketIn(runtimeOf(m)))).toBe(false);
    expect(m.owners.size).toBe(0);
  });
});

describe("the hello", () => {
  test("of an older protocol closes the connection, and missing says to update devbox as the user", async () => {
    const m = rootMachine();

    await linked(m, (link) =>
      Effect.gen(function* () {
        const agent = yield* agentOn(m);
        agent.send(JSON.stringify({ kind: "hello", protocol: 0 }));
        yield* closedAgent(agent);

        expect(yield* missingOf(link)).toBe(
          `the workspace agent speaks protocol 0 and devboxd speaks ${AGENT_PROTOCOL}: update devbox as ${USER}`
        );
      })
    );
  });

  test("of a newer protocol closes it, missing says to update devboxd, and an agent that dials again and again is logged once", async () => {
    const m = rootMachine();
    const newer = AGENT_PROTOCOL + 1;

    const { err } = await linked(m, (link) =>
      Effect.gen(function* () {
        for (let i = 0; i < 3; i += 1) {
          const agent = yield* agentOn(m);
          agent.send(JSON.stringify({ kind: "hello", protocol: newer }));
          agent.send(HALF);
          yield* closedAgent(agent);
        }

        expect(yield* missingOf(link)).toBe(
          `the workspace agent speaks protocol ${newer} and devboxd speaks ${AGENT_PROTOCOL}: update devboxd with daemon.sh`
        );
        expect(yield* pushedSoFar(link)).toEqual([]);
      })
    );

    expect(err.split(`speaks protocol ${newer}`)).toHaveLength(2);
  });

  test("a first line that is not a hello closes the connection", async () => {
    const m = rootMachine();

    await linked(m, (link) =>
      Effect.gen(function* () {
        const agent = yield* agentOn(m);
        agent.send(HALF);
        yield* closedAgent(agent);

        expect(yield* missingOf(link)).toMatch(
          /^devboxd closed the workspace agent's connection at \S+, since it did not begin with a hello$/u
        );
        expect(yield* pushedSoFar(link)).toEqual([]);
      })
    );
  });
});

describe("the half", () => {
  test("goes to the hub in a frame of its own, with a field devboxd does not know whole, then a nudge to report since it is no longer missing", async () => {
    const m = rootMachine();

    const half = {
      devbox: { version: "0.2.0", commit: "1a2b3c4" },
      chosen: { agents: [], apps: ["t3"], tools: [] },
      fieldFromTheFuture: { nested: [1, "two", null] },
    };

    await linked(m, (link) =>
      Effect.gen(function* () {
        const agent = yield* greeted(m);
        expect(yield* missingOf(link)).toMatch(
          /^the workspace agent connected at \S+ and has sent no half since$/u
        );

        agent.send(halfLine(half));
        yield* settle;

        const pushed = yield* pushedSoFar(link);
        expect(pushed).toEqual([
          { kind: "frame", text: halfLine(half) },
          { kind: "report" },
        ]);
        expect(
          Schema.decodeUnknownSync(WorkspaceFrame)(halfLine(half))
        ).toMatchObject({ kind: "workspace" });
        expect(yield* link.status).toEqual({
          user: USER,
          heardAt: new Date(0).toISOString(),
          missing: null,
        });
      })
    );
  });

  test("one whose frame would pass the hub's cap is not sent, and missing says it is too long", async () => {
    const m = rootMachine();
    const count = Math.floor((MAX_AGENT_LINE_BYTES - 100) / 4);
    const line = `{"kind":"workspace","workspace":{"units":[${Array.from({ length: count }, () => "1e5").join(",")}]}}`;

    expect(Buffer.byteLength(line)).toBeLessThanOrEqual(MAX_AGENT_LINE_BYTES);

    await linked(m, (link) =>
      Effect.gen(function* () {
        const agent = yield* greeted(m);
        agent.send(line);
        yield* settle;

        expect(agent.closed()).toBe(false);
        expect(yield* pushedSoFar(link)).toEqual([]);
        expect(yield* missingOf(link)).toBe(
          "the workspace agent's half is longer than the hub takes"
        );
      })
    );
  });

  test("one that fits, after one that was too long, goes to the hub and is no longer missing", async () => {
    const m = rootMachine();
    const count = Math.floor((MAX_AGENT_LINE_BYTES - 100) / 4);
    const long = `{"kind":"workspace","workspace":{"units":[${Array.from({ length: count }, () => "1e5").join(",")}]}}`;

    await linked(m, (link) =>
      Effect.gen(function* () {
        const agent = yield* greeted(m);
        agent.send(long);
        yield* settle;
        yield* TestClock.adjust(HALF_GAP_MS);
        agent.send(HALF);
        yield* settle;

        expect(yield* missingOf(link)).toBeNull();
        expect(framesIn(yield* pushedSoFar(link))).toEqual([HALF]);
      })
    );
  });

  test("one sooner than 30 s after the last on that connection closes it, and a new connection's goes to the hub once 30 s have passed since the last sent", async () => {
    const m = rootMachine();
    const later = halfLine({ devbox: { version: "0.2.1", commit: "5e6f7a8" } });

    await linked(m, (link) =>
      Effect.gen(function* () {
        const hub = yield* collecting(link);
        const first = yield* greeted(m);
        first.send(HALF);
        yield* settle;
        yield* TestClock.adjust(29_999);
        first.send(HALF);
        yield* closedAgent(first);

        expect(yield* missingOf(link)).toMatch(
          /, since it sent a half sooner than 30 s after its last$/u
        );

        const second = yield* greeted(m);
        second.send(later);
        yield* settle;

        expect(second.closed()).toBe(false);
        expect(yield* missingOf(link)).toBeNull();
        expect(framesIn(hub)).toEqual([HALF]);

        yield* TestClock.adjust(1);
        yield* settle;

        expect(framesIn(hub)).toEqual([HALF, later]);
      })
    );
  });

  test("an agent that connects, sends a half and goes, fifty times in a row, sends the hub one half and few nudges, logs few lines, and its newest half goes out after 30 s", async () => {
    const m = rootMachine();

    const { err } = await linked(m, (link) =>
      Effect.gen(function* () {
        const hub = yield* collecting(link);

        for (let round = 0; round < 50; round += 1) {
          yield* TestClock.adjust(1);
          const agent = yield* agentOn(m);
          agent.send(HELLO);
          agent.send(halfOf(round));
          agent.close();
          yield* goneAt(link, round + 1);
        }

        expect(framesIn(hub)).toEqual([halfOf(0)]);
        expect(reportsIn(hub)).toBe(1);

        yield* TestClock.adjust(30_000);
        yield* settle;

        expect(framesIn(hub)).toEqual([halfOf(0), halfOf(49)]);
        expect(reportsIn(hub)).toBe(2);
      })
    );

    const linkLines = err
      .split("\n")
      .filter((line) => line.includes("the workspace agent"));

    expect(linkLines).toHaveLength(2);
  });

  test("older than three minutes, missing says since when the agent sent none", async () => {
    const m = rootMachine();

    await linked(m, (link) =>
      Effect.gen(function* () {
        const agent = yield* greeted(m);
        agent.send(HALF);
        yield* settle;
        yield* TestClock.adjust(3 * 60_000);

        expect(yield* missingOf(link)).toBeNull();

        yield* TestClock.adjust(1);

        expect(yield* missingOf(link)).toBe(
          `the workspace agent has sent no half since ${new Date(0).toISOString()}`
        );
      })
    );
  });

  test("waits for a socket to the hub that opens late, however often the agent came and went meanwhile", async () => {
    const m = rootMachine();

    await linked(m, (link) =>
      Effect.gen(function* () {
        const agent = yield* greeted(m);
        agent.send(HALF);
        yield* settle;
        agent.close();
        yield* settle;
        yield* TestClock.adjust(REPORT_GAP_MS);
        yield* settle;

        expect(yield* pushedSoFar(link)).toEqual([
          { kind: "frame", text: HALF },
          { kind: "report" },
        ]);
      })
    );
  });

  test("one that waits for the hub gives way to a newer one", async () => {
    const m = rootMachine();

    await linked(m, (link) =>
      Effect.gen(function* () {
        const agent = yield* greeted(m);
        agent.send(halfOf(1));
        yield* settle;
        yield* TestClock.adjust(HALF_GAP_MS);
        agent.send(halfOf(2));
        yield* settle;

        expect(framesIn(yield* pushedSoFar(link))).toEqual([halfOf(2)]);
      })
    );
  });
});

describe("when the machine's clock is set", () => {
  test("a half on a new connection goes to the hub once 30 s have passed since the last sent, though the clock was set back an hour", async () => {
    const m = rootMachine();

    await linked(m, (link) =>
      Effect.gen(function* () {
        const seen = yield* collecting(link);
        const first = yield* greeted(m);
        first.send(halfOf(1));
        yield* settle;
        first.close();
        yield* settle;
        yield* TestClock.setTime(-60 * 60_000);

        const second = yield* greeted(m);
        second.send(halfOf(2));
        yield* settle;
        yield* TestClock.adjust(HALF_GAP_MS);
        yield* settle;

        expect(framesIn(seen)).toEqual([halfOf(1), halfOf(2)]);
      })
    );
  });

  test("an agent that sends its half each minute keeps its connection, though the clock was set back in between", async () => {
    const m = rootMachine();

    await linked(m, (link) =>
      Effect.gen(function* () {
        const agent = yield* greeted(m);
        agent.send(halfOf(1));
        yield* settle;
        yield* TestClock.adjust(60_000);
        yield* TestClock.setTime(-60 * 60_000);
        agent.send(halfOf(2));
        yield* settle;

        expect(agent.closed()).toBe(false);
        expect(yield* missingOf(link)).toBeNull();
      })
    );
  });

  test("a half is as old as the time since it came, though the clock was set back an hour", async () => {
    const m = rootMachine();

    await linked(m, (link) =>
      Effect.gen(function* () {
        const agent = yield* greeted(m);
        agent.send(HALF);
        yield* settle;
        yield* TestClock.setTime(-60 * 60_000);
        yield* TestClock.adjust(STALE_MS + 1);
        expect(yield* missingOf(link)).toBe(
          `the workspace agent has sent no half since ${new Date(0).toISOString()}`
        );
      })
    );
  });
});

describe("the link's rules", () => {
  test("a line longer than the cap closes the connection once devboxd has read the cap, before it ends", async () => {
    const m = rootMachine();

    await linked(m, (link) =>
      Effect.gen(function* () {
        const agent = yield* greeted(m);
        agent.sendRaw(Buffer.alloc(MAX_AGENT_LINE_BYTES + 1, "x"));
        yield* closedAgent(agent);

        expect(yield* missingOf(link)).toMatch(
          new RegExp(
            `, since it sent a line longer than ${MAX_AGENT_LINE_BYTES} bytes$`,
            "u"
          )
        );
      })
    );
  });

  test("a line of the cap's length, ended, is read", async () => {
    const m = rootMachine();
    const head = halfLine({ note: "" });
    const pad = MAX_AGENT_LINE_BYTES - Buffer.byteLength(head);
    const line = halfLine({ note: "x".repeat(pad) });

    expect(Buffer.byteLength(line)).toBe(MAX_AGENT_LINE_BYTES);

    await linked(m, (link) =>
      Effect.gen(function* () {
        const agent = yield* greeted(m);
        agent.send(line);
        yield* settle;

        expect(agent.closed()).toBe(false);
        expect(yield* pushedSoFar(link)).toEqual([
          { kind: "frame", text: line },
          { kind: "report" },
        ]);
      })
    );
  });

  test("a line devboxd cannot read, and bytes that are not UTF-8, close the connection", async () => {
    const m = rootMachine();

    await linked(m, (link) =>
      Effect.gen(function* () {
        const first = yield* greeted(m);
        first.send("not json");
        yield* closedAgent(first);

        expect(yield* missingOf(link)).toMatch(
          /, since it sent a line devboxd cannot read$/u
        );

        const second = yield* greeted(m);
        second.sendRaw(Buffer.from([0x7b, 0xff, 0xfe, 0x7d, 0x0a]));
        yield* closedAgent(second);
      })
    );
  });

  test("a second hello on one connection closes it", async () => {
    const m = rootMachine();

    await linked(m, (link) =>
      Effect.gen(function* () {
        const agent = yield* greeted(m);
        agent.send(HELLO);
        yield* closedAgent(agent);

        expect(yield* missingOf(link)).toMatch(
          /, since it said hello a second time$/u
        );
      })
    );
  });

  test("an answer for an id devboxd never forwarded closes the connection", async () => {
    const m = rootMachine();

    await linked(m, (link) =>
      Effect.gen(function* () {
        const agent = yield* greeted(m);
        agent.send(JSON.stringify({ id: "1", status: 200, body: "{}" }));
        yield* closedAgent(agent);

        expect(yield* missingOf(link)).toMatch(
          /, since it answered a request devboxd did not forward to it$/u
        );
      })
    );
  });

  test("a second connection closes the first, and two that take it from each other are logged once", async () => {
    const m = rootMachine();

    const { err } = await linked(m, () =>
      Effect.gen(function* () {
        const first = yield* greeted(m);
        const second = yield* greeted(m);
        yield* closedAgent(first);
        expect(second.closed()).toBe(false);

        const third = yield* greeted(m);
        yield* closedAgent(second);
        expect(third.closed()).toBe(false);
      })
    );

    expect(
      err.split(
        "a new connection to the workspace's socket took the link from the one before"
      )
    ).toHaveLength(2);
  });

  test("a line about an agent that comes and goes is not said again within a minute", async () => {
    const m = rootMachine();

    const comesAndGoes = Effect.gen(function* () {
      const agent = yield* greeted(m);
      agent.close();
      yield* settle;
    });

    const { err } = await linked(m, () =>
      Effect.gen(function* () {
        yield* TestClock.adjust(LOG_GAP_MS - 1000);
        yield* comesAndGoes;
        yield* TestClock.adjust(1000);
        yield* comesAndGoes;
      })
    );

    expect(err.split("the workspace agent disconnected")).toHaveLength(2);
    expect(err.split(`the workspace agent of ${USER} connected`)).toHaveLength(
      2
    );
  });

  test("a disconnect says when, and devboxd says the agent is not connected", async () => {
    const m = rootMachine();

    await linked(m, (link) =>
      Effect.gen(function* () {
        expect(yield* missingOf(link)).toBe(
          "the workspace agent has not connected since devboxd started"
        );

        const agent = yield* greeted(m);
        agent.send(HALF);
        yield* settle;
        yield* TestClock.adjust(5000);
        agent.close();
        yield* settle;

        expect(yield* missingOf(link)).toBe(
          `the workspace agent disconnected at ${new Date(5000).toISOString()}`
        );
        expect(
          yield* link.forward({ body: "{}", key: KEY, hubUrl: HUB }, 4000)
        ).toEqual({ kind: "not-connected" });
      })
    );
  });

  test("keeps workspace.state as the report says it, readable by anyone", async () => {
    const m = rootMachine();
    const state = workspaceStateIn(runtimeOf(m));

    await linked(m, (link) =>
      Effect.gen(function* () {
        const agent = yield* greeted(m);
        agent.send(HALF);
        yield* settle;

        const status = yield* link.status;
        yield* waitFor(() =>
          readFileSync(state, "utf-8") === `${JSON.stringify(status)}\n`
            ? true
            : undefined
        );
        expect(statSync(state).mode & 0o777).toBe(0o644);
      })
    );
  });

  test("an agent that stops sending is missing in workspace.state too, and the hub hears of it and of its next half at once", async () => {
    const m = rootMachine();
    const state = workspaceStateIn(runtimeOf(m));

    const written = () =>
      readJson(WorkspaceStatus, readFileSync(state, "utf-8")).missing;

    await linked(m, (link) =>
      Effect.gen(function* () {
        const seen = yield* collecting(link);
        const agent = yield* greeted(m);
        agent.send(HALF);
        yield* settle;
        yield* waitFor(() => (written() === null ? true : undefined));
        expect(reportsIn(seen)).toBe(1);

        yield* TestClock.adjust(STALE_MS + REPORT_GAP_MS);
        yield* waitFor(() => (written() === null ? undefined : true));
        expect(written()).toBe(
          `the workspace agent has sent no half since ${new Date(0).toISOString()}`
        );
        expect(reportsIn(seen)).toBe(2);

        yield* TestClock.adjust(REPORT_GAP_MS);
        agent.send(HALF);
        yield* waitFor(() => (written() === null ? true : undefined));
        expect(reportsIn(seen)).toBe(3);
      })
    );
  });
});

const forwarding = (link: Link, body: string, waitMs = 4000) =>
  Effect.forkChild(link.forward({ body, key: KEY, hubUrl: HUB }, waitMs));

const forwardedOn = (agent: FakeAgent) =>
  waitFor(() => {
    const [line] = agent.lines;

    return line === undefined
      ? undefined
      : Schema.decodeUnknownSync(ToAgent)(line);
  });

describe("a request devboxd forwards", () => {
  test("reaches the agent with its signed body byte for byte, and its answer comes back", async () => {
    const m = rootMachine();
    const body = `{"made":"up" ,"do":"apply","new-field":[1, 2]}`;

    await linked(m, (link) =>
      Effect.gen(function* () {
        const agent = yield* greeted(m);
        const asked = yield* forwarding(link, body);
        const got = yield* forwardedOn(agent);

        expect(got).toEqual({ body, id: got.id, key: KEY, hubUrl: HUB });

        agent.send(
          JSON.stringify({ id: got.id, status: 202, body: '{"run":"r-1"}' })
        );

        expect(yield* Fiber.join(asked)).toEqual({
          kind: "answered",
          status: 202,
          body: '{"run":"r-1"}',
        });
      })
    );
  });

  test("when the agent drops while one waits: dropped at once", async () => {
    const m = rootMachine();

    await linked(m, (link) =>
      Effect.gen(function* () {
        const agent = yield* greeted(m);
        const asked = yield* forwarding(link, "{}", 60_000);
        yield* forwardedOn(agent);
        agent.close();

        expect(yield* Fiber.join(asked)).toEqual({ kind: "dropped" });
      })
    );
  });

  test("when the agent never answers: timed out at the time given, and a late answer closes nothing", async () => {
    const m = rootMachine();

    await linked(m, (link) =>
      Effect.gen(function* () {
        const agent = yield* greeted(m);
        const asked = yield* forwarding(link, "{}", 4000);
        const got = yield* forwardedOn(agent);
        yield* TestClock.adjust(3999);
        expect(asked.pollUnsafe()).toBeUndefined();
        yield* TestClock.adjust(1);

        expect(yield* Fiber.join(asked)).toEqual({ kind: "timed-out" });

        agent.send(JSON.stringify({ id: got.id, status: 200, body: "{}" }));
        yield* settle;
        expect(agent.closed()).toBe(false);
      })
    );
  });

  test("an agent that reads late gets every line whole, in order, though the socket took only part of them at first", async () => {
    const m = rootMachine();

    const bodies = Array.from({ length: 90 }, (_, i) =>
      JSON.stringify({ i, pad: "x".repeat(8000) })
    );

    await linked(m, (link) =>
      Effect.gen(function* () {
        const agent = yield* greeted(m);
        agent.pause();
        yield* Effect.forEach(bodies, (body) => forwarding(link, body));
        yield* settle;
        expect(agent.lines).toEqual([]);
        agent.resume();
        yield* waitFor(() =>
          agent.lines.length === bodies.length ? true : undefined
        );

        expect(
          agent.lines.map(
            (line) => Schema.decodeUnknownSync(ToAgent)(line).body
          )
        ).toEqual(bodies);
      })
    );
  });

  test("an agent that leaves 100 requests without an answer loses its connection, and the next request is not held for it", async () => {
    const m = rootMachine();

    await linked(m, (link) =>
      Effect.gen(function* () {
        const agent = yield* greeted(m);
        agent.pause();

        const asked = yield* Effect.forEach(Array.from({ length: 100 }), () =>
          forwarding(link, "{}", 60_000)
        );

        yield* settle;
        expect(asked.map((one) => one.pollUnsafe())).toEqual(
          asked.map(constUndefined)
        );

        const next = yield* forwarding(link, "{}", 60_000);
        yield* settle;
        expect(yield* missingOf(link)).toMatch(
          /, since it left 100 requests without an answer$/u
        );
        expect(yield* Fiber.join(next)).toEqual({ kind: "not-connected" });
        expect(yield* Effect.forEach(asked, Fiber.join)).toEqual(
          asked.map(() => ({ kind: "dropped" }))
        );

        agent.resume();
        yield* closedAgent(agent);
      })
    );
  });

  test("an agent that answers keeps its connection, however many requests it gets", async () => {
    const m = rootMachine();

    await linked(m, (link) =>
      Effect.gen(function* () {
        const agent = yield* greeted(m);

        for (let i = 0; i < 300; i += 1) {
          agent.lines.length = 0;
          const asked = yield* forwarding(link, "{}");
          const { id } = yield* forwardedOn(agent);
          agent.send(JSON.stringify({ id, status: 200, body: "{}" }));

          expect(yield* Fiber.join(asked)).toMatchObject({ kind: "answered" });
        }

        expect(agent.closed()).toBe(false);
      })
    );
  });

  test("an answer whose status is outside 100 to 599 is a bad status", async () => {
    const m = rootMachine();

    await linked(m, (link) =>
      Effect.gen(function* () {
        const agent = yield* greeted(m);

        for (const status of [99, 600, 200.5]) {
          agent.lines.length = 0;
          const asked = yield* forwarding(link, "{}");
          const got = yield* forwardedOn(agent);
          agent.send(JSON.stringify({ status, id: got.id, body: "{}" }));

          expect(yield* Fiber.join(asked)).toEqual({ kind: "bad-status" });
        }
      })
    );
  });

  test("an answer to the same id twice closes the connection", async () => {
    const m = rootMachine();

    await linked(m, (link) =>
      Effect.gen(function* () {
        const agent = yield* greeted(m);
        const asked = yield* forwarding(link, "{}");
        const got = yield* forwardedOn(agent);
        const answer = JSON.stringify({ id: got.id, status: 200, body: "{}" });
        agent.send(answer);
        yield* Fiber.join(asked);
        agent.send(answer);
        yield* closedAgent(agent);

        expect(yield* missingOf(link)).toMatch(
          /, since it answered a request devboxd did not forward to it$/u
        );
      })
    );
  });
});
