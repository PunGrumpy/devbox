import { afterEach, describe, expect, test } from "bun:test";
import { generateKeyPairSync } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { FIRST_LOOK_MS } from "@devbox/daemon/doctor.ts";
import { agent, HALF_MS } from "@devbox/daemon/workspace.ts";
import { t3PackageFile } from "@devbox/machine/apps.ts";
import {
  ALREADY_RUNNING,
  fingerprint,
  newNonce,
  publicKeyOf,
} from "@devbox/machine/signed.ts";
import { WorkspaceFrame } from "@devbox/machine/wire.ts";
import { workspaceHubFile } from "@devbox/machine/workspace-unit.ts";
import {
  AGENT_PROTOCOL,
  AdoptCheck,
  agentLine,
  MAX_AGENT_LINE_BYTES,
  ToAgent,
} from "@devbox/machine/workspace.ts";
import { Clock, Effect, Fiber, Option, Schema } from "effect";

import { cleanReader } from "../src/clean/reader.ts";
import { newSkillsReader } from "../src/machine/skills-here.ts";
import { t3Reader } from "../src/machine/t3-reader.ts";
import { leftIn, machineToSignInOn } from "./support/agent-sign-in.ts";
import type { FakeAccount } from "./support/agent-sign-in.ts";
import { clockAt } from "./support/clock.ts";
import { TUNNEL_TOKEN } from "./support/cloudflare.ts";
import { dataOf, recordFile, recordUp, recordedUp } from "./support/files.ts";
import { endRun, makeMachine, SELF, UNIT_SELF } from "./support/host.ts";
import type { FakeMachine } from "./support/host.ts";
import { dashedHubKey } from "./support/keys.ts";
import { writeRoot } from "./support/proc.ts";
import {
  devbox,
  devboxInTrouble,
  runWith,
  waitFor,
  withT3,
} from "./support/run.ts";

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

const runsDirOf = (m: FakeMachine) =>
  path.join(dataOf(m), ".devbox-logs", "runs");

const setUpMachine = (up: readonly string[] = ["--name", "edge-7"]) => {
  const m = makeMachine();
  recordUp(m, up);

  return m;
};

type Time = ReturnType<typeof clockAt>;

const asleepFor = (time: Time, ms: number) =>
  Effect.promise(async () => {
    await time.asleepFor(ms);
  });

const growsAt = (time: Time, ms: number, count: () => number) =>
  Effect.gen(function* () {
    yield* asleepFor(time, ms);
    const before = count();
    time.skip(ms - 1);
    yield* asleepFor(time, 1);
    const early = count() - before;
    time.skip(1);
    yield* waitFor(() => (count() > before ? true : undefined));

    return early;
  });

const withAgent = async (
  m: FakeMachine,
  socket: string,
  play: (time: Time, hasEnded: () => boolean) => Effect.Effect<void>
) => {
  const time = clockAt(0);

  return await runWith(
    m,
    Effect.gen(function* () {
      const fiber = yield* Effect.forkChild(
        agent({
          socket,
          cleanReader,
          skillsReader: newSkillsReader(),
          t3Reader,
          home: m.home,
          devbox: { version: "0.1.0", commit: "1a2b3c4" },
          t3: Option.none(),
          t3Port: 3773,
          t3Host: "127.0.0.1",
        })
      );

      yield* play(time, () => fiber.pollUnsafe() !== undefined);
      yield* Fiber.interrupt(fiber);
    }).pipe(Effect.provideService(Clock.Clock, time.clock))
  );
};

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

    await withAgent(m, socket, (time) =>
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
        expect(yield* growsAt(time, HALF_MS, halves)).toBe(0);
        expect(yield* growsAt(time, HALF_MS, halves)).toBe(0);
        expect(halves()).toBe(3);
        expect(devboxd.connections).toHaveLength(1);
      })
    );
  });

  test("its halves hold what t3os doctor found, from the first after it answered", async () => {
    const m = setUpMachine();
    writeRoot(m, "etc/os-release", 'ID=ubuntu\nVERSION_ID="26.04"\n');
    writeRoot(
      m,
      "var/lib/t3os/history.jsonl",
      JSON.stringify({ kind: "install", version: "0.0.5" })
    );
    m.respond = (argv) =>
      argv[0] === "t3os"
        ? {
            code: 1,
            stdout: JSON.stringify([
              { checks: { "limits.swap": { status: "WARN", detail: "none" } } },
            ]),
            stderr: "",
          }
        : undefined;

    const socket = socketIn();
    const devboxd = devboxdAt(socket);

    await withAgent(m, socket, (time) =>
      Effect.gen(function* () {
        const connection = yield* waitFor(() => devboxd.connections[0]);

        const doctors = () =>
          halvesOn(connection).map(
            (half) =>
              Schema.decodeUnknownSync(WorkspaceFrame)(half).workspace.doctor
          );

        yield* waitFor(() => (doctors().length === 1 ? true : undefined));
        yield* asleepFor(time, HALF_MS);
        yield* asleepFor(time, FIRST_LOOK_MS);
        expect(yield* growsAt(time, HALF_MS, () => doctors().length)).toBe(0);
        yield* asleepFor(time, HALF_MS);
        time.skip(HALF_MS);
        yield* waitFor(() => m.runs.find(({ argv }) => argv[0] === "t3os"));
        yield* waitFor(() => (doctors().length === 3 ? true : undefined));
        yield* growsAt(time, HALF_MS, () => doctors().length);

        expect(doctors()[0]).toBeUndefined();
        expect(doctors().at(-1)?.failed).toEqual([
          { check: "limits.swap", status: "WARN", detail: "none" },
        ]);
      })
    );
  });

  test("its half holds the links of the T3 Code devbox runs here, wherever that keeps its data", async () => {
    const m = setUpMachine();
    const t3 = t3PackageFile(dataOf(m));
    mkdirSync(path.dirname(t3), { recursive: true });
    writeFileSync(t3, JSON.stringify({ version: "0.2.0" }));
    m.binaries.add("t3");

    const link = {
      environmentId: "env-8",
      label: "edge-8",
      urls: ["https://edge-8.example.com"],
      access: "full-access",
      expiresAt: "2026-12-31T00:00:00.000Z",
      status: "reachable",
    };

    m.respond = (argv, env) =>
      argv[1] === "environment" &&
      env?.T3CODE_HOME === path.join(dataOf(m), ".t3")
        ? { code: 0, stdout: JSON.stringify([link]), stderr: "" }
        : undefined;

    const socket = socketIn();
    const devboxd = devboxdAt(socket);

    await withAgent(m, socket, () =>
      Effect.gen(function* () {
        const half = yield* waitFor(() => halvesOn(devboxd.connections[0])[0]);

        expect(
          Schema.decodeUnknownSync(WorkspaceFrame)(half).workspace.links
        ).toEqual([link]);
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

const copyingIn = (half: string) =>
  Schema.decodeUnknownSync(WorkspaceFrame)(half).workspace.copying;

const tagsFor = (connection: Connection) =>
  halvesOn(connection)
    .flatMap((half) => copyingIn(half)?.sameFor ?? [])
    .at(-1);

const untilTagged = (time: Time, connection: Connection) =>
  Effect.gen(function* () {
    for (let minutes = 0; minutes < 100; minutes += 1) {
      yield* growsAt(time, HALF_MS, () => halvesOn(connection).length);
      const key = tagsFor(connection);

      if (key !== undefined) {
        return key;
      }
    }

    throw new Error("the agent never sent a half with a tag");
  });

describe("the tags in a half", () => {
  test("come once the hub asked for something, whose key an agent that starts later knows, and `release` forgets", async () => {
    const work = {
      id: "claude_work",
      driver: "claudeAgent",
      isSeen: true,
      who: "work@example.com",
    } satisfies FakeAccount;

    const m = machineToSignInOn([work]);
    recordUp(m, ["--name", "edge-7"]);

    const socket = socketIn();
    const devboxd = devboxdAt(socket);

    await withAgent(m, socket, (time) =>
      Effect.gen(function* () {
        const connection = yield* waitFor(() => devboxd.connections[0]);
        const halves = () => halvesOn(connection).length;
        yield* growsAt(time, HALF_MS, halves);
        yield* growsAt(time, HALF_MS, halves);
        expect(tagsFor(connection)).toBeUndefined();
        expect(leftIn(m, work, "ran")).toBeNull();

        yield* forward(connection, "s1", bodyOf("sign-in", { act: "look" }));
        yield* answerTo(connection, "s1");
        expect(yield* untilTagged(time, connection)).toBe(fingerprint(KEY));
      })
    );

    expect(readFileSync(workspaceHubFile(m.home), "utf-8")).toBe(`${KEY}\n`);

    await withAgent(m, socket, (time) =>
      Effect.gen(function* () {
        const connection = yield* waitFor(() => devboxd.connections[1]);
        expect(yield* untilTagged(time, connection)).toBe(fingerprint(KEY));
      })
    );

    await workspaceAs(m, "release");
    expect(existsSync(workspaceHubFile(m.home))).toBe(false);
  });
});

test("adopt with two hub keys keeps neither, since it cannot tell which of them asks", async () => {
  const m = await spokeMachine();
  const other = `--trust=${publicKeyOf(dashedHubKey())}`;
  const r = await workspaceAs(m, "adopt", ...adopting, other);

  expect(r.code).toBe(0);
  expect(existsSync(workspaceHubFile(m.home))).toBe(false);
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

  test("a forwarded line it cannot read is answered 400 when its id can be read, and the requests after it are still answered", async () => {
    const m = setUpMachine();
    const socket = socketIn();
    const devboxd = devboxdAt(socket);

    await withAgent(m, socket, () =>
      Effect.gen(function* () {
        const connection = yield* waitFor(() => devboxd.connections[0]);

        connection.send(
          JSON.stringify({
            id: "b1",
            body: bodyOf("apply", APPLY),
            key: KEY,
            hubUrl: "not a url",
          })
        );
        const answer = yield* answerTo(connection, "b1");
        expect(answer.status).toBe(400);
        expect(JSON.parse(answer.body)).toEqual({
          error:
            "the workspace agent cannot read the request devboxd forwarded",
        });
        expect(m.detached).toEqual([]);

        connection.send("not a line of JSON");
        yield* forward(
          connection,
          "b2",
          bodyOf("log", { run: "20261210T100000000Z-abcdef", from: "0" })
        );
        expect((yield* answerTo(connection, "b2")).status).toBe(404);
        expect(answersOn(connection).map(({ id }) => id)).toEqual(["b1", "b2"]);
        expect(devboxd.connections).toHaveLength(1);
      })
    );
  });

  test("an op the agent does not know and a leave, which devboxd takes itself, answer 400, a root op, which reaches it only past a devboxd too old to know it, answers that devboxd does not do it, and none changes anything", async () => {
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

        for (const [id, action, status, error] of [
          ["u1", "frobnicate", 400, "this spoke does not do that"],
          ["u2", "leave", 400, "this spoke does not do that"],
          ["u3", "restart-unit", 404, "devboxd does not do restart-unit"],
        ] as const) {
          yield* forward(connection, id, bodyOf(action));
          const answer = yield* answerTo(connection, id);
          expect(answer.status).toBe(status);
          expect(JSON.parse(answer.body)).toEqual({ error });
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

const PAIRING_TOKEN = "made-up-pairing-token-0123";
const JOIN_CODE = "made-up-join-code-0123456789";

describe("the secrets a forwarded request carries", () => {
  test("a tunnel's token, a pairing link and an install's join code never reach the agent's log, and an install names the hub devboxd reports to", async () => {
    const m = setUpMachine();
    m.respond = (argv) =>
      argv[SELF.length] === "pair"
        ? {
            code: 0,
            stdout: `${JSON.stringify({ url: "http://edge-7.tail1234.ts.net:3773", token: PAIRING_TOKEN })}\n`,
            stderr: "",
          }
        : undefined;

    const socket = socketIn();
    const devboxd = devboxdAt(socket);

    const { err } = await withAgent(m, socket, () =>
      Effect.gen(function* () {
        const connection = yield* waitFor(() => devboxd.connections[0]);

        yield* forward(
          connection,
          "t1",
          bodyOf("tunnel", {
            token: TUNNEL_TOKEN,
            url: "https://edge-7.example.com",
          })
        );
        expect((yield* answerTo(connection, "t1")).status).toBe(202);
        endRun(m, 0);

        yield* forward(connection, "p1", bodyOf("pair"));
        const paired = yield* answerTo(connection, "p1");
        expect(paired.status).toBe(200);
        expect(paired.body).toContain(PAIRING_TOKEN);

        yield* forward(
          connection,
          "i1",
          bodyOf("install", {
            name: "edge-8",
            user: "pun",
            host: "edge-8.example.com",
            port: "22",
            join: JOIN_CODE,
            ...APPLY,
          })
        );
        expect((yield* answerTo(connection, "i1")).status).toBe(202);
      })
    );

    const ssh = m.detached.find(({ argv }) => argv[0] === "ssh");
    expect(ssh?.input).toContain(`--hub-url '${HUB}'`);
    expect(ssh?.input).toContain(`DEVBOX_JOIN='${JOIN_CODE}'`);
    expect(ssh?.argv.join(" ")).not.toContain(JOIN_CODE);

    expect(err).toContain("the hub asked to publish this machine");
    expect(err).toContain("the hub asked for a pairing link");
    expect(err).toContain("the hub asked to install devbox on pun@edge-8");

    for (const secret of [TUNNEL_TOKEN, PAIRING_TOKEN, JOIN_CODE]) {
      expect(err).not.toContain(secret);
    }
  });
});

const holding = (m: FakeMachine, socket: string, held: boolean) => {
  writeRoot(
    m,
    "proc/net/unix",
    [
      "Num       RefCount Protocol Flags    Type St Inode Path",
      "0000000000000000: 00000003 00000000 00000000 0001 03 41235 /run/other.sock",
      ...(held
        ? [
            `0000000000000000: 00000003 00000000 00000000 0001 03 41234 ${socket}`,
          ]
        : []),
      `0000000000000000: 00000002 00000000 00010000 0001 01  7895 ${socket}`,
      "",
    ].join("\n")
  );
};

describe("while another agent holds devboxd's socket", () => {
  test("devbox workspace run by hand says so and exits, and never connects", async () => {
    const m = setUpMachine();
    const socket = socketIn();
    const devboxd = devboxdAt(socket);
    writeRoot(m, "proc/self/cgroup", "0::/user.slice/t3code.service\n");
    holding(m, socket, true);

    const ran = await devbox(
      { HOME: m.home },
      ["workspace", "--socket", socket],
      {
        machine: m,
      }
    );

    expect(ran.code).toBe(1);
    expect(ran.err).toContain("another workspace agent holds devboxd's socket");
    expect(devboxd.connections).toEqual([]);
  });

  test("the unit's own agent takes the socket over at once", async () => {
    const m = setUpMachine();
    const socket = socketIn();
    const devboxd = devboxdAt(socket);
    writeRoot(
      m,
      "proc/self/cgroup",
      "0::/user.slice/user-1000.slice/user@1000.service/app.slice/devbox-workspace.service\n"
    );
    holding(m, socket, true);

    await withAgent(m, socket, () =>
      Effect.asVoid(waitFor(() => devboxd.connections[0]))
    );
  });

  test("one run by hand that loses the socket to the unit's does not take it back", async () => {
    const m = setUpMachine();
    const socket = socketIn();
    const devboxd = devboxdAt(socket);
    holding(m, socket, false);

    await withAgent(m, socket, (time, hasEnded) =>
      Effect.gen(function* () {
        const mine = yield* waitFor(() => devboxd.connections[0]);
        holding(m, socket, true);
        mine.close();
        yield* asleepFor(time, 1000);
        time.skip(1000);
        yield* waitFor(() => (hasEnded() ? true : undefined));

        expect(devboxd.connections).toHaveLength(1);
      })
    );
  });
});

describe("when the connection to devboxd drops", () => {
  test("an apply whose connection drops before it answers still starts its run, and the next half shows it", async () => {
    const m = setUpMachine();
    const socket = socketIn();

    const devboxd = devboxdAt(socket, (connection) => {
      if (devboxd.connections.length === 1) {
        connection.send(
          Schema.encodeSync(ToAgent)({
            id: "d1",
            body: bodyOf("apply", APPLY),
            key: KEY,
            hubUrl: HUB,
          })
        );
        connection.close();
      }
    });

    await withAgent(m, socket, (time) =>
      Effect.gen(function* () {
        yield* waitFor(() => (m.detached.length > 0 ? true : undefined));
        yield* asleepFor(time, 1000);
        time.skip(1000);
        const next = yield* waitFor(() => devboxd.connections[1]);
        const half = yield* waitFor(() => halvesOn(next)[0]);

        expect(answersOn(devboxd.connections[0])).toEqual([]);
        expect(m.detached).toHaveLength(1);
        expect(
          Schema.decodeUnknownSync(WorkspaceFrame)(half).workspace.runs?.map(
            ({ what }) => what
          )
        ).toEqual(["apply"]);
      })
    );
  });

  test("it dials again after 1 s, then 2, 4, 8 and 15, and 15 after that", async () => {
    const m = setUpMachine();
    const socket = socketIn();

    const devboxd = devboxdAt(socket, (connection) => {
      connection.close();
    });

    const dialed = () => devboxd.connections.length;

    await withAgent(m, socket, (time) =>
      Effect.gen(function* () {
        yield* waitFor(() => devboxd.connections[0]);

        for (const wait of [1000, 2000, 4000, 8000, 15_000, 15_000]) {
          expect(yield* growsAt(time, wait, dialed)).toBe(0);
        }

        yield* asleepFor(time, 15_000);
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

    await withAgent(m, socket, (time) =>
      Effect.gen(function* () {
        yield* waitFor(() => devboxd.connections[0]);

        for (const wait of [1000, 2000, 4000]) {
          yield* growsAt(time, wait, dialed);
        }

        keep = true;
        yield* growsAt(time, 8000, dialed);
        yield* asleepFor(time, HALF_MS);
        time.skip(HALF_MS);
        devboxd.connections[4]?.close();

        expect(yield* growsAt(time, 1000, dialed)).toBe(0);
        expect(dialed()).toBe(6);
      })
    );
  });

  test("a connection that lasted a minute counts as one, though the clock was set back meanwhile", async () => {
    const m = setUpMachine();
    const socket = socketIn();
    let keep = false;

    const devboxd = devboxdAt(socket, (connection) => {
      if (!keep) {
        connection.close();
      }
    });

    const dialed = () => devboxd.connections.length;

    await withAgent(m, socket, (time) =>
      Effect.gen(function* () {
        yield* waitFor(() => devboxd.connections[0]);
        yield* growsAt(time, 1000, dialed);

        keep = true;
        yield* growsAt(time, 2000, dialed);
        yield* asleepFor(time, HALF_MS);
        time.setTo(-60 * HALF_MS);
        time.skip(HALF_MS);
        devboxd.connections[2]?.close();

        expect(yield* growsAt(time, 1000, dialed)).toBe(0);
        expect(dialed()).toBe(4);
      })
    );
  });

  test("with no devboxd listening it dials again until one does", async () => {
    const m = setUpMachine();
    const socket = socketIn();

    await withAgent(m, socket, (time) =>
      Effect.gen(function* () {
        yield* asleepFor(time, 1000);
        time.skip(1000);
        yield* asleepFor(time, 2000);
        const devboxd = devboxdAt(socket);
        expect(
          yield* growsAt(time, 2000, () => devboxd.connections.length)
        ).toBe(0);
        const connection = yield* waitFor(() => devboxd.connections[0]);
        yield* waitFor(() => (connection.lines.length >= 2 ? true : undefined));
        expect(agentLine(connection.lines[0] ?? "").kind).toBe("hello");
      })
    );
  });
});

const OTHER_KEY = publicKeyOf(generateKeyPairSync("ed25519").privateKey);
const JOIN_TOKEN = "made-up-join-token-0123456789";

const joinFile = (m: FakeMachine) =>
  path.join(m.home, ".config", "devbox", "hub-join");

const userUnit = (m: FakeMachine, unit: string) =>
  path.join(m.home, ".config", "systemd", "user", unit);

const systemUnit = (m: FakeMachine, unit: string) =>
  path.join(m.etc, "systemd", "system", unit);

const SPOKE = "devbox-spoke.service";
const AGENT = "devbox-workspace.service";

const readOr = (file: string) =>
  existsSync(file) ? readFileSync(file, "utf-8") : null;

const upAs = async (m: FakeMachine, ...args: readonly string[]) =>
  await devbox(
    { HOME: m.home, PATH: "/usr/bin:/bin" },
    ["up", ...withT3(args)],
    {
      machine: m,
    }
  );

const workspaceAs = async (m: FakeMachine, ...args: readonly string[]) =>
  await devboxInTrouble(m, { HOME: m.home, PATH: "/usr/bin:/bin" }, [
    "workspace",
    ...args,
  ]);

const adopting = [`--hub`, HUB, `--trust=${KEY}`];

const carriedFile = (m: FakeMachine) => path.join(m.etc, "devbox", "workspace");

const carry = (m: FakeMachine, user: string) => {
  mkdirSync(path.dirname(carriedFile(m)), { recursive: true });
  writeFileSync(carriedFile(m), `${user}\n`);
};

const spokeMachine = async (
  spoke: readonly string[] = ["--spoke", `--trust=${KEY}`, "--hub-url", HUB],
  machine?: Partial<FakeMachine>
) => {
  const m = makeMachine(machine ?? { userBus: true });
  mkdirSync(path.dirname(joinFile(m)), { recursive: true });
  writeFileSync(joinFile(m), JOIN_TOKEN, { mode: 0o600 });

  const r = await upAs(
    m,
    ...spoke,
    "--name",
    "edge-7",
    "--no-setup",
    "--agents",
    "none",
    "--tools",
    "none"
  );

  expect(r.code).toBe(0);
  carry(m, "agent");

  return m;
};

const whatAdoptTouches = (m: FakeMachine) => ({
  record: readOr(recordFile(m)),
  join: readOr(joinFile(m)),
  spoke: [readOr(userUnit(m, SPOKE)), readOr(systemUnit(m, SPOKE))],
  agent: [readOr(userUnit(m, AGENT)), readOr(systemUnit(m, AGENT))],
  units: [...m.units.entries()].toSorted(([a], [b]) => a.localeCompare(b)),
});

const recordAgain = (
  m: FakeMachine,
  up: (was: readonly string[]) => readonly string[]
) => {
  const record = Schema.decodeUnknownSync(
    Schema.fromJsonString(Schema.Record(Schema.String, Schema.Unknown))
  )(readFileSync(recordFile(m), "utf-8"));

  writeFileSync(
    recordFile(m),
    JSON.stringify({ ...record, up: up(recordedUp(m)) })
  );
};

const goingRun = (m: FakeMachine) => {
  const dir = path.join(m.home, ".devbox-logs", "runs");
  const id = "20261210T100000000Z-abcdef";
  mkdirSync(dir, { recursive: true });
  writeFileSync(
    path.join(dir, `${id}.json`),
    JSON.stringify({ what: "apply", startedAt: "2026-12-10T10:00:00Z" })
  );
  const exit = path.join(dir, `${id}.exit`);
  m.processes.push({ pid: 4321, argv: ["sh", "-c", `devbox up > ${exit}`] });
};

const endGoingRun = (m: FakeMachine) => {
  writeFileSync(
    path.join(
      m.home,
      ".devbox-logs",
      "runs",
      "20261210T100000000Z-abcdef.exit"
    ),
    JSON.stringify({ code: 0, endedAt: "2026-12-10T10:01:00Z" })
  );
  m.processes = m.processes.filter((p) => p.pid !== 4321);
};

const failing =
  (...words: readonly string[]) =>
  (argv: readonly string[]) =>
    words.every((word) => argv.includes(word))
      ? { code: 1, stdout: "", stderr: "Failed to connect to bus\n" }
      : undefined;

const restartsOf = (m: FakeMachine, from: number, unit: string) =>
  m.calls
    .slice(from)
    .filter((argv) => argv.includes("restart") && argv.includes(unit));

const adopted = async (m: FakeMachine) => {
  const r = await workspaceAs(m, "adopt", ...adopting);
  expect(r.code).toBe(0);
};

const Checked = Schema.fromJsonString(
  Schema.Struct({ protocol: Schema.Number, spokeTookHub: Schema.Boolean })
);

describe("devbox workspace adopt --check", () => {
  test("prints the protocol and that the spoke took this hub's requests, as one JSON line, and changes nothing", async () => {
    const m = await spokeMachine();
    const before = whatAdoptTouches(m);
    const r = await workspaceAs(m, "adopt", "--check", ...adopting);

    expect(r.code).toBe(0);
    expect(r.out.split("\n")).toHaveLength(2);
    expect(Schema.decodeUnknownSync(Checked)(r.out.trim())).toEqual({
      protocol: AGENT_PROTOCOL,
      spokeTookHub: true,
    });
    expect(whatAdoptTouches(m)).toEqual(before);
  });

  test("passes a machine with no record of devbox up at all, and writes nothing", async () => {
    const m = makeMachine({ userBus: true });
    const before = whatAdoptTouches(m);
    const r = await workspaceAs(m, "adopt", "--check", ...adopting);

    expect(r.code).toBe(0);
    expect(Schema.decodeUnknownSync(Checked)(r.out.trim())).toEqual({
      protocol: AGENT_PROTOCOL,
      spokeTookHub: false,
    });
    expect(whatAdoptTouches(m)).toEqual(before);
  });

  test("passes a machine with no spoke, and says its spoke took no requests", async () => {
    const m = await spokeMachine([]);
    const r = await workspaceAs(m, "adopt", "--check", ...adopting);

    expect(r.code).toBe(0);
    expect(Schema.decodeUnknownSync(Checked)(r.out.trim())).toEqual({
      protocol: AGENT_PROTOCOL,
      spokeTookHub: false,
    });
  });

  test("says whether its record names a spoke, for enroll to refuse one", async () => {
    const spoke = await spokeMachine(["--spoke", "--hub-url", HUB]);
    const none = await spokeMachine([]);

    const said = await Promise.all(
      [spoke, none].map(async (m) => {
        const r = await workspaceAs(m, "adopt", "--check", ...adopting);

        return Schema.decodeUnknownSync(Schema.fromJsonString(AdoptCheck))(
          r.out.trim()
        ).spoke;
      })
    );

    expect(said).toEqual([true, false]);
  });

  test("passes a spoke that reports to the hub and trusts no key, and says it took no requests", async () => {
    const m = await spokeMachine(["--spoke", "--hub-url", HUB]);
    const r = await workspaceAs(m, "adopt", "--check", ...adopting);

    expect(r.code).toBe(0);
    expect(Schema.decodeUnknownSync(Checked)(r.out.trim()).spokeTookHub).toBe(
      false
    );
  });
});

const REFUSALS: readonly {
  readonly why: string;
  readonly says: string;
  readonly machine: () => Promise<FakeMachine>;
}[] = [
  {
    why: "a spoke a hub on a machine reads",
    says: "answers a hub on a machine",
    machine: async () => await spokeMachine(["--spoke", `--trust=${KEY}`]),
  },
  {
    why: "a spoke that reports to another Worker",
    says: "reports to the hub at https://other.example.com",
    machine: async () =>
      await spokeMachine([
        "--spoke",
        `--trust=${KEY}`,
        "--hub-url",
        "https://other.example.com",
      ]),
  },
  {
    why: "a spoke that listens on an address other machines reach",
    says: "listens on edge-7.tail1234.ts.net",
    machine: async () =>
      await spokeMachine([
        "--spoke",
        `--trust=${KEY}`,
        "--hub-url",
        HUB,
        "--host",
        "edge-7.tail1234.ts.net",
      ]),
  },
  {
    why: "a spoke that trusts a key --trust does not name",
    says: `trusts the hub key ${OTHER_KEY}`,
    machine: async () =>
      await spokeMachine([
        "--spoke",
        `--trust=${KEY}`,
        `--trust=${OTHER_KEY}`,
        "--hub-url",
        HUB,
      ]),
  },
  {
    why: "a run that is still going",
    says: "a run the spoke started is still going",
    machine: async () => {
      const m = await spokeMachine();
      goingRun(m);

      return m;
    },
  },
  {
    why: "a user manager that does not answer",
    says: "systemd manager does not answer",
    machine: async () => {
      const m = await spokeMachine();
      m.userBus = false;

      return m;
    },
  },
  {
    why: "system units without passwordless sudo",
    says: "lost the passwordless sudo",
    machine: async () => {
      const m = await spokeMachine(undefined, { systemd: true, sudo: true });
      m.sudo = false;

      return m;
    },
  },
  {
    why: "a spoke that the hub on this machine reads, as --hub records",
    says: "a hub runs on this machine, and reads the spoke here over loopback",
    machine: async () => {
      const m = await spokeMachine();
      recordAgain(m, (up) => ["--hub", ...up]);

      return m;
    },
  },
  {
    why: "a spoke beside a hub unit the record does not name",
    says: "a hub runs on this machine, and reads the spoke here over loopback",
    machine: async () => {
      const m = await spokeMachine();
      writeFileSync(userUnit(m, "devbox-hub.service"), "[Unit]\n");

      return m;
    },
  },
  {
    why: "a spoke unit whose record cannot be read",
    says: `${SPOKE} is here, and devbox up's record does not say which hub it answers`,
    machine: async () => {
      const m = await spokeMachine();
      writeFileSync(recordFile(m), "{ not the record");

      return m;
    },
  },
  {
    why: "a spoke unit whose record names no --spoke",
    says: `${SPOKE} is here, and devbox up's record does not say which hub it answers`,
    machine: async () => {
      const m = await spokeMachine();
      recordAgain(m, () => ["--name", "edge-7"]);

      return m;
    },
  },
];

describe("what adopt refuses, with --check and without", () => {
  for (const { why, says, machine } of REFUSALS) {
    test(`${why} is refused, says so, and nothing changes`, async () => {
      const m = await machine();
      const before = whatAdoptTouches(m);

      const checked = await workspaceAs(m, "adopt", "--check", ...adopting);
      const tried = await workspaceAs(m, "adopt", ...adopting);

      for (const r of [checked, tried]) {
        expect(r.code).not.toBe(0);
        expect(r.out).toBe("");
        expect(r.err).toContain(says);
      }

      expect(whatAdoptTouches(m)).toEqual(before);
    });
  }

  test("adopt without a record of devbox up refuses and writes no unit", async () => {
    const m = makeMachine({ userBus: true });
    carry(m, "agent");
    const r = await workspaceAs(m, "adopt", ...adopting);

    expect(r.code).not.toBe(0);
    expect(r.err).toContain("devbox up has not recorded");
    expect(whatAdoptTouches(m).agent).toEqual([null, null]);
  });
});

describe("adopt before devboxd carries this user", () => {
  for (const [why, prepare] of [
    [
      "with no /etc/devbox/workspace",
      (m: FakeMachine) => {
        rmSync(carriedFile(m));
      },
    ],
    [
      "with /etc/devbox/workspace naming another user",
      (m: FakeMachine) => {
        carry(m, "dev");
      },
    ],
  ] as const) {
    test(`${why}, refuses and changes nothing, while --check still passes`, async () => {
      const m = await spokeMachine();
      prepare(m);
      const before = whatAdoptTouches(m);
      const r = await workspaceAs(m, "adopt", ...adopting);

      expect(r.code).not.toBe(0);
      expect(r.err).toContain("devboxd does not carry this user");
      expect(r.err).toContain("does not name agent");
      expect(whatAdoptTouches(m)).toEqual(before);
      expect(m.units.get(`user:${SPOKE}`)?.active).toBe(true);

      const checked = await workspaceAs(m, "adopt", "--check", ...adopting);
      expect(checked.code).toBe(0);
    });
  }
});

describe("devbox workspace adopt", () => {
  test("starts the agent as a user unit, then forgets the spoke's hub, deletes its join token and removes its unit, and leaves T3 Code alone", async () => {
    const m = await spokeMachine();
    const t3 = m.units.get("user:t3code.service");
    const from = m.calls.length;
    const r = await workspaceAs(m, "adopt", ...adopting);

    expect(r.code).toBe(0);
    expect(readFileSync(workspaceHubFile(m.home), "utf-8")).toBe(`${KEY}\n`);

    const unit = readFileSync(userUnit(m, AGENT), "utf-8");
    expect(unit).toContain(
      `ExecStart=${UNIT_SELF} workspace --t3 ${m.home}/.local/bin/t3 --t3-port 3773 --t3-host 127.0.0.1\n`
    );
    expect(unit).toContain("KillMode=process\n");
    expect(unit).toContain("WantedBy=default.target\n");
    expect(unit).not.toContain("User=");
    expect(m.units.get(`user:${AGENT}`)).toMatchObject({
      active: true,
      enabled: true,
    });

    expect(existsSync(userUnit(m, SPOKE))).toBe(false);
    expect(m.units.get(`user:${SPOKE}`)).toMatchObject({
      active: false,
      enabled: false,
    });
    expect(existsSync(joinFile(m))).toBe(false);

    const flags = recordedUp(m);
    expect(flags).not.toContain("--spoke");
    expect(flags).not.toContain("--hub-url");
    expect(flags.some((flag) => flag.startsWith("--trust"))).toBe(false);
    expect(flags).toContain("edge-7");

    expect(m.units.get("user:t3code.service")).toEqual(t3);
    expect(
      m.calls
        .slice(from)
        .filter((argv) => argv.some((arg) => arg.includes("t3code")))
        .filter((argv) => !argv.includes("is-active"))
        .filter((argv) => !argv.includes("is-enabled"))
    ).toEqual([]);
    expect(`${r.out}${r.err}`).not.toContain(JOIN_TOKEN);
  });

  test("twice leaves the same record and units, and restarts nothing the second time", async () => {
    const m = await spokeMachine();
    await adopted(m);
    const once = whatAdoptTouches(m);
    const from = m.calls.length;

    await adopted(m);
    expect(whatAdoptTouches(m)).toEqual(once);
    expect(
      m.calls.slice(from).filter((argv) => argv.includes("restart"))
    ).toEqual([]);
  });

  test("on a machine whose devbox runs system units, writes a system unit that runs as the user", async () => {
    const m = await spokeMachine(undefined, { systemd: true, sudo: true });
    expect(existsSync(systemUnit(m, SPOKE))).toBe(true);

    const r = await workspaceAs(m, "adopt", ...adopting);

    expect(r.code).toBe(0);
    const unit = readFileSync(systemUnit(m, AGENT), "utf-8");
    expect(unit).toContain("User=agent\n");
    expect(unit).toContain("WantedBy=multi-user.target\n");
    expect(m.units.get(`system:${AGENT}`)?.active).toBe(true);
    expect(existsSync(systemUnit(m, SPOKE))).toBe(false);
    expect(existsSync(userUnit(m, AGENT))).toBe(false);
  });

  for (const sudo of [false, true]) {
    test(`on a user-unit machine that kept inactive system unit files, writes a user unit as devbox up would${sudo ? ", with passwordless sudo" : ""}`, async () => {
      const m = await spokeMachine();
      mkdirSync(path.dirname(systemUnit(m, "devbox.service")), {
        recursive: true,
      });
      writeFileSync(systemUnit(m, "devbox.service"), "[Unit]\n");
      m.systemd = true;
      m.sudo = sudo;

      const r = await workspaceAs(m, "adopt", ...adopting);

      expect(r.code).toBe(0);
      expect(existsSync(userUnit(m, AGENT))).toBe(true);
      expect(existsSync(systemUnit(m, AGENT))).toBe(false);
      expect(m.units.get(`user:${AGENT}`)?.active).toBe(true);
    });
  }

  test("names the code it runs, so new code changes the unit and restarts the agent", async () => {
    const m = await spokeMachine();
    let tree = "a".repeat(40);
    m.respond = (argv) =>
      argv.at(-1) === "HEAD:packages"
        ? { code: 0, stdout: `${tree}\n`, stderr: "" }
        : undefined;

    await adopted(m);
    expect(readFileSync(userUnit(m, AGENT), "utf-8")).toContain(
      `Environment=DEVBOX_REVISION=${tree}\n`
    );

    tree = "b".repeat(40);
    const from = m.calls.length;
    await adopted(m);
    expect(readFileSync(userUnit(m, AGENT), "utf-8")).toContain(
      `Environment=DEVBOX_REVISION=${tree}\n`
    );
    expect(
      m.calls
        .slice(from)
        .filter((argv) => argv.includes("restart") && argv.includes(AGENT))
    ).toHaveLength(1);
  });
});

describe("a failed adopt or release, run again", () => {
  test("an adopt whose agent does not stay running fails, and leaves the spoke, its record and its token as they were", async () => {
    const m = await spokeMachine();
    m.respond = (argv) =>
      argv.includes("is-active") && argv.includes(AGENT)
        ? { code: 3, stdout: "failed\n", stderr: "" }
        : undefined;
    const before = whatAdoptTouches(m);

    const r = await workspaceAs(m, "adopt", ...adopting);

    expect(r.code).not.toBe(0);
    expect(r.err).toContain(`${AGENT} did not stay running, and is failed`);
    expect(whatAdoptTouches(m).record).toEqual(before.record);
    expect(whatAdoptTouches(m).join).toEqual(before.join);
    expect(whatAdoptTouches(m).spoke).toEqual(before.spoke);
    expect(m.units.get(`user:${SPOKE}`)).toMatchObject({
      active: true,
      enabled: true,
    });
  });

  test("an adopt whose reload failed after it wrote new code's unit restarts the agent when run again", async () => {
    const m = await spokeMachine();
    let tree = "a".repeat(40);

    const answer = (argv: readonly string[]) =>
      argv.at(-1) === "HEAD:packages"
        ? { code: 0, stdout: `${tree}\n`, stderr: "" }
        : undefined;

    m.respond = answer;
    await adopted(m);

    tree = "b".repeat(40);
    m.respond = (argv) => failing("daemon-reload")(argv) ?? answer(argv);
    const failed = await workspaceAs(m, "adopt", ...adopting);
    expect(failed.code).not.toBe(0);
    expect(failed.err).toContain("daemon-reload");

    m.respond = answer;
    const from = m.calls.length;
    await adopted(m);
    expect(restartsOf(m, from, AGENT)).toHaveLength(1);
    expect(m.units.get(`user:${AGENT}`)?.active).toBe(true);

    const again = m.calls.length;
    await adopted(m);
    expect(restartsOf(m, again, AGENT)).toEqual([]);
  });

  test("a spoke that starts a run while adopt stops it leaves adopt refused with the spoke stopped, and adopt again once the run ends finishes it", async () => {
    const m = await spokeMachine();
    m.respond = (argv) => {
      if (argv.includes("disable") && argv.includes(SPOKE)) {
        goingRun(m);
      }
    };

    const refused = await workspaceAs(m, "adopt", ...adopting);
    expect(refused.code).not.toBe(0);
    expect(refused.err).toContain("a run the spoke started is still going");
    expect(m.units.get(`user:${SPOKE}`)?.active).toBe(false);
    expect(recordedUp(m)).toContain("--spoke");
    expect(readOr(joinFile(m))).toBe(JOIN_TOKEN);
    expect(m.units.get(`user:${AGENT}`)?.active).toBe(true);

    m.respond = () => {};

    const whileItRuns = await workspaceAs(m, "adopt", ...adopting);
    expect(whileItRuns.code).not.toBe(0);

    endGoingRun(m);
    await adopted(m);
    expect(recordedUp(m)).not.toContain("--spoke");
    expect(existsSync(joinFile(m))).toBe(false);
    expect(existsSync(userUnit(m, SPOKE))).toBe(false);
  });

  test("a release whose disable fails keeps the unit and says so, and release again removes it", async () => {
    const m = await spokeMachine();
    await adopted(m);

    m.respond = failing("disable", AGENT);
    const failed = await workspaceAs(m, "release");
    expect(failed.code).not.toBe(0);
    expect(failed.err).toContain("disable --now");
    expect(existsSync(userUnit(m, AGENT))).toBe(true);
    expect(m.units.get(`user:${AGENT}`)?.active).toBe(true);

    m.respond = () => {};

    const again = await workspaceAs(m, "release");
    expect(again.code).toBe(0);
    expect(existsSync(userUnit(m, AGENT))).toBe(false);
    expect(m.units.get(`user:${AGENT}`)).toMatchObject({
      active: false,
      enabled: false,
    });
  });
});

describe("devbox workspace release", () => {
  test("stops and removes the agent's unit, and a second release finds none", async () => {
    const m = await spokeMachine();
    await adopted(m);

    const r = await workspaceAs(m, "release");
    expect(r.code).toBe(0);
    expect(existsSync(userUnit(m, AGENT))).toBe(false);
    expect(m.units.get(`user:${AGENT}`)).toMatchObject({
      active: false,
      enabled: false,
    });

    const again = await workspaceAs(m, "release");
    expect(again.code).toBe(0);
    expect(again.err).toContain(`there is no ${AGENT} here`);
  });

  test("on a machine whose devbox runs system units, stops and removes the agent's system unit", async () => {
    const m = await spokeMachine(undefined, { systemd: true, sudo: true });
    await adopted(m);
    expect(existsSync(systemUnit(m, AGENT))).toBe(true);

    const r = await workspaceAs(m, "release");

    expect(r.code).toBe(0);
    expect(existsSync(systemUnit(m, AGENT))).toBe(false);
    expect(m.units.get(`system:${AGENT}`)).toMatchObject({
      active: false,
      enabled: false,
    });
    expect(m.units.get("system:devbox.service")?.active).toBe(true);
  });

  test("leaves a system unit that runs another user's agent, and says who can remove it", async () => {
    const m = await spokeMachine(undefined, { systemd: true, sudo: true });
    await adopted(m);
    const file = systemUnit(m, AGENT);

    writeFileSync(
      file,
      readFileSync(file, "utf-8").replace(/^User=.*$/mu, "User=someone-else")
    );

    const before = readFileSync(file, "utf-8");
    const r = await workspaceAs(m, "release");

    expect(r.code).toBe(1);
    expect(r.err).toContain("runs the agent of another user");
    expect(readFileSync(file, "utf-8")).toBe(before);
    expect(m.units.get(`system:${AGENT}`)?.active).toBe(true);
  });
});
