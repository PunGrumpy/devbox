import { afterEach, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { agent, HALF_MS } from "@devbox/daemon/workspace.ts";
import {
  ALREADY_RUNNING,
  newNonce,
  publicKeyOf,
} from "@devbox/machine/signed.ts";
import { WorkspaceFrame } from "@devbox/machine/wire.ts";
import {
  AGENT_PROTOCOL,
  agentLine,
  MAX_AGENT_LINE_BYTES,
  ToAgent,
} from "@devbox/machine/workspace.ts";
import { Effect, Fiber, Option, Schema } from "effect";
import { TestClock } from "effect/testing";

import { endRun, makeMachine, SELF } from "./support/host.ts";
import type { FakeMachine } from "./support/host.ts";
import { dashedHubKey } from "./support/keys.ts";
import { poll, runWith } from "./support/run.ts";

const hubKey = dashedHubKey();
const KEY = publicKeyOf(hubKey);
const HUB = "https://hub.example.com";

interface Connection {
  readonly lines: string[];
  buffered: string;
  readonly send: (text: string) => void;
  readonly close: () => void;
}

const fakeDevboxd = (
  socket: string,
  onOpen: (connection: Connection) => void = () => {}
) => {
  const connections: Connection[] = [];

  const server = Bun.listen<Connection>({
    unix: socket,
    socket: {
      open: (s) => {
        const connection: Connection = {
          lines: [],
          buffered: "",
          send: (text) => {
            s.write(`${text}\n`);
          },
          close: () => {
            s.end();
          },
        };

        s.data = connection;
        connections.push(connection);
        onOpen(connection);
      },
      data: (s, chunk) => {
        const connection = s.data;
        connection.buffered += chunk.toString();
        const lines = connection.buffered.split("\n");
        connection.buffered = lines.pop() ?? "";
        connection.lines.push(...lines);
      },
    },
  });

  return {
    connections,
    stop: () => {
      server.stop(true);
    },
  };
};

const stops: (() => void)[] = [];

afterEach(() => {
  for (const stop of stops.splice(0)) {
    stop();
  }
});

const socketIn = () =>
  path.join(mkdtempSync(path.join(tmpdir(), "ws-")), "workspace.sock");

const devboxdAt = (socket: string, onOpen?: (c: Connection) => void) => {
  const devboxd = fakeDevboxd(socket, onOpen);
  stops.push(devboxd.stop);

  return devboxd;
};

const dataOf = (m: FakeMachine) => path.join(m.base, "data");

const runsDirOf = (m: FakeMachine) =>
  path.join(dataOf(m), ".devbox-logs", "runs");

const setUpMachine = (up: readonly string[] = ["--name", "edge-7"]) => {
  const m = makeMachine();
  mkdirSync(path.join(m.home, ".config", "devbox"), { recursive: true });
  writeFileSync(
    path.join(m.home, ".config", "devbox", "machine.json"),
    JSON.stringify({
      name: "edge-7",
      port: 3773,
      data: dataOf(m),
      baseDir: path.join(dataOf(m), ".t3"),
      t3: path.join(dataOf(m), ".local", "bin", "t3"),
      up,
    })
  );

  return m;
};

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
  await Bun.sleep(20);
});

const growsAt = (ms: number, count: () => number) =>
  Effect.gen(function* () {
    const before = count();
    yield* TestClock.adjust(ms - 1);
    yield* settle;
    const early = count() - before;
    yield* TestClock.adjust(1);
    yield* waitFor(() => (count() > before ? true : undefined));
    yield* settle;

    return early;
  });

const withAgent = async (
  m: FakeMachine,
  socket: string,
  play: () => Effect.Effect<void>
) =>
  await runWith(
    m,
    Effect.gen(function* () {
      const fiber = yield* Effect.forkChild(
        agent({
          socket,
          home: m.home,
          devbox: { version: "0.1.0", commit: "1a2b3c4" },
          t3: Option.none(),
          t3Port: 3773,
          t3Host: "127.0.0.1",
        })
      );

      yield* play();
      yield* Fiber.interrupt(fiber);
    }).pipe(Effect.provide(TestClock.layer()))
  );

const halvesOn = (connection: Connection | undefined) =>
  (connection?.lines ?? []).flatMap((line) => {
    const read = agentLine(line);

    return read.kind === "half" ? [read.frame] : [];
  });

const answersOn = (connection: Connection | undefined) =>
  (connection?.lines ?? []).flatMap((line) => {
    const read = agentLine(line);

    return read.kind === "answer" ? [read.answer] : [];
  });

const bodyOf = (action: string, fields: Record<string, string> = {}) =>
  JSON.stringify({
    ...fields,
    at: new Date().toISOString(),
    nonce: newNonce(),
    do: action,
  });

const forward = (
  connection: Connection | undefined,
  id: string,
  body: string
) =>
  Effect.sync(() => {
    connection?.send(
      Schema.encodeSync(ToAgent)({ id, body, key: KEY, hubUrl: HUB })
    );
  });

const answerTo = (connection: Connection | undefined, id: string) =>
  waitFor(() => answersOn(connection).find((answer) => answer.id === id));

const APPLY = { agents: "none", apps: "t3", tools: "none" };

describe("what the agent says to devboxd", () => {
  test("its hello first, its half at once after it, and a half each minute after that", async () => {
    const m = setUpMachine();
    const socket = socketIn();
    const devboxd = devboxdAt(socket);

    await withAgent(m, socket, () =>
      Effect.gen(function* () {
        const connection = yield* waitFor(() => devboxd.connections[0]);
        yield* waitFor(() => (connection.lines.length >= 2 ? true : undefined));

        expect(agentLine(connection.lines[0] ?? "")).toEqual({
          kind: "hello",
          protocol: AGENT_PROTOCOL,
        });

        const [first] = halvesOn(connection);
        const half = Schema.decodeUnknownSync(WorkspaceFrame)(first);
        expect(half.workspace.devbox).toEqual({
          version: "0.1.0",
          commit: "1a2b3c4",
        });
        expect(half.workspace.chosen).toBeDefined();
        expect(Object.keys(half.workspace)).not.toContain("vitals");

        const halves = () => halvesOn(connection).length;
        expect(halves()).toBe(1);
        expect(yield* growsAt(HALF_MS, halves)).toBe(0);
        expect(yield* growsAt(HALF_MS, halves)).toBe(0);
        expect(halves()).toBe(3);
        expect(devboxd.connections).toHaveLength(1);
      })
    );
  });

  test("a half whose runs would pass the cap loses its oldest run lines first, and devboxd still reads it as a half", async () => {
    const m = setUpMachine();
    const dir = runsDirOf(m);
    mkdirSync(dir, { recursive: true });
    const wide = "✔".repeat(200);

    for (const n of [1, 2, 3, 4, 5]) {
      const id = `20261210T10000${n}000Z-00000${n}`;
      writeFileSync(
        path.join(dir, `${id}.json`),
        JSON.stringify({ what: "apply", startedAt: `2026-12-10T10:00:0${n}Z` })
      );
      writeFileSync(
        path.join(dir, `${id}.log`),
        Array.from({ length: 20 }, (_, i) => `${n}-${i} ${wide}\n`).join("")
      );
      writeFileSync(
        path.join(dir, `${id}.exit`),
        JSON.stringify({ code: 0, endedAt: `2026-12-10T10:01:0${n}Z` })
      );
    }

    const socket = socketIn();
    const devboxd = devboxdAt(socket);

    await withAgent(m, socket, () =>
      Effect.gen(function* () {
        const connection = yield* waitFor(() => devboxd.connections[0]);

        const line = yield* waitFor(() =>
          connection.lines.find((l) => l.includes('"kind":"workspace"'))
        );

        expect(new TextEncoder().encode(line).length).toBeLessThanOrEqual(
          MAX_AGENT_LINE_BYTES
        );
        expect(agentLine(line).kind).toBe("half");

        const runs =
          Schema.decodeUnknownSync(WorkspaceFrame)(line).workspace.runs ?? [];

        expect(runs.map((run) => run.id)).toEqual([
          "20261210T100005000Z-000005",
          "20261210T100004000Z-000004",
          "20261210T100003000Z-000003",
          "20261210T100002000Z-000002",
          "20261210T100001000Z-000001",
        ]);
        const kept = runs.toReversed().flatMap((run) => run.tail);

        const written = [1, 2, 3, 4, 5].flatMap((n) =>
          Array.from({ length: 20 }, (_, i) => `${n}-${i} `)
        );

        expect(runs[0]?.tail).toHaveLength(20);
        expect(kept.length).toBeLessThan(written.length);
        expect(
          kept.map((tail) => tail.slice(0, tail.indexOf(" ") + 1))
        ).toEqual(written.slice(-kept.length));
      })
    );
  });
});

describe("the requests devboxd forwards", () => {
  test("an apply starts its run and answers 202 with its id, a second answers 409 while it runs, and its log reads back", async () => {
    const m = setUpMachine();
    const socket = socketIn();
    const devboxd = devboxdAt(socket);

    await withAgent(m, socket, () =>
      Effect.gen(function* () {
        const connection = yield* waitFor(() => devboxd.connections[0]);

        yield* forward(connection, "a1", bodyOf("apply", APPLY));
        const first = yield* answerTo(connection, "a1");
        expect(first.status).toBe(202);

        const { run } = Schema.decodeUnknownSync(
          Schema.fromJsonString(
            Schema.Struct({ asked: Schema.Boolean, run: Schema.String })
          )
        )(first.body);

        expect(m.detached.map(({ argv }) => argv.slice(SELF.length))).toEqual([
          [
            "up",
            "--name",
            "edge-7",
            "--agents",
            "none",
            "--apps",
            "t3",
            "--tools",
            "none",
          ],
        ]);

        yield* forward(connection, "a2", bodyOf("apply", APPLY));
        const second = yield* answerTo(connection, "a2");
        expect(second.status).toBe(409);
        expect(JSON.parse(second.body)).toEqual({ error: ALREADY_RUNNING });
        expect(m.detached).toHaveLength(1);

        endRun(m, 0, "set up edge-7\n");
        yield* forward(connection, "l1", bodyOf("log", { run, from: "0" }));
        const log = yield* answerTo(connection, "l1");
        expect(log.status).toBe(200);
        expect(JSON.parse(log.body)).toMatchObject({
          lines: ["set up edge-7"],
          status: "ok",
        });
      })
    );
  });

  test("a field the agent's build does not know does not stop the request", async () => {
    const m = setUpMachine();
    const socket = socketIn();
    const devboxd = devboxdAt(socket);

    const body = bodyOf("apply", {
      ...APPLY,
      later: "a field a newer hub sends",
    });

    await withAgent(m, socket, () =>
      Effect.gen(function* () {
        const connection = yield* waitFor(() => devboxd.connections[0]);
        yield* forward(connection, "n1", body);
        const answer = yield* answerTo(connection, "n1");
        expect(answer.status).toBe(202);
      })
    );
  });

  test("an op the agent does not know, and a leave, which devboxd takes itself, answer 400 and change nothing", async () => {
    const m = setUpMachine(["--spoke", `--trust=${KEY}`, "--name", "edge-7"]);

    const record = readFileSync(
      path.join(m.home, ".config", "devbox", "machine.json"),
      "utf-8"
    );

    const socket = socketIn();
    const devboxd = devboxdAt(socket);

    await withAgent(m, socket, () =>
      Effect.gen(function* () {
        const connection = yield* waitFor(() => devboxd.connections[0]);

        for (const [id, action] of [
          ["u1", "frobnicate"],
          ["u2", "leave"],
          ["u3", "restart-unit"],
        ] as const) {
          yield* forward(connection, id, bodyOf(action));
          const answer = yield* answerTo(connection, id);
          expect(answer.status).toBe(400);
          expect(JSON.parse(answer.body)).toEqual({
            error: "this spoke does not do that",
          });
        }

        expect(m.detached).toEqual([]);
        expect(
          readFileSync(
            path.join(m.home, ".config", "devbox", "machine.json"),
            "utf-8"
          )
        ).toBe(record);
      })
    );
  });
});

describe("when the connection to devboxd drops", () => {
  test("it dials again after 1 s, then 2, 4, 8 and 15, and 15 after that", async () => {
    const m = setUpMachine();
    const socket = socketIn();

    const devboxd = devboxdAt(socket, (connection) => {
      connection.close();
    });

    const dialed = () => devboxd.connections.length;

    await withAgent(m, socket, () =>
      Effect.gen(function* () {
        yield* waitFor(() => devboxd.connections[0]);
        yield* settle;

        for (const wait of [1000, 2000, 4000, 8000, 15_000, 15_000]) {
          expect(yield* growsAt(wait, dialed)).toBe(0);
        }

        expect(dialed()).toBe(7);
      })
    );
  });

  test("once a connection lasted a minute, it dials again after 1 s", async () => {
    const m = setUpMachine();
    const socket = socketIn();
    let keep = false;

    const devboxd = devboxdAt(socket, (connection) => {
      if (!keep) {
        connection.close();
      }
    });

    const dialed = () => devboxd.connections.length;

    await withAgent(m, socket, () =>
      Effect.gen(function* () {
        yield* waitFor(() => devboxd.connections[0]);
        yield* settle;

        for (const wait of [1000, 2000, 4000]) {
          yield* growsAt(wait, dialed);
        }

        keep = true;
        yield* growsAt(8000, dialed);
        yield* TestClock.adjust(HALF_MS);
        yield* settle;
        devboxd.connections[4]?.close();
        yield* settle;

        expect(yield* growsAt(1000, dialed)).toBe(0);
        expect(dialed()).toBe(6);
      })
    );
  });

  test("with no devboxd listening it dials again until one does", async () => {
    const m = setUpMachine();
    const socket = socketIn();

    await withAgent(m, socket, () =>
      Effect.gen(function* () {
        yield* TestClock.adjust(1000);
        yield* settle;
        const devboxd = devboxdAt(socket);
        expect(yield* growsAt(2000, () => devboxd.connections.length)).toBe(0);
        const connection = yield* waitFor(() => devboxd.connections[0]);
        yield* waitFor(() => (connection.lines.length >= 2 ? true : undefined));
        expect(agentLine(connection.lines[0] ?? "").kind).toBe("hello");
      })
    );
  });
});
