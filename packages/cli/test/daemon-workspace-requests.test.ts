import { describe, expect, test } from "bun:test";
import { generateKeyPairSync, sign } from "node:crypto";
import type { KeyObject } from "node:crypto";
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import path from "node:path";

import { actionLogFile } from "@devbox/daemon/action-log.ts";
import {
  carryWorkspace,
  workspaceSocketIn,
} from "@devbox/daemon/agent-socket.ts";
import type { Link } from "@devbox/daemon/agent-socket.ts";
import { answerer } from "@devbox/daemon/answer.ts";
import type { Allowing, Carried } from "@devbox/daemon/answer.ts";
import { agent } from "@devbox/daemon/workspace.ts";
import type { Output } from "@devbox/machine/output.ts";
import { fingerprint, publicKeyOf, ROOT_OPS } from "@devbox/machine/signed.ts";
import type { RootOp } from "@devbox/machine/signed.ts";
import { MAX_FRAME_BYTES } from "@devbox/machine/wire.ts";
import type { Up } from "@devbox/machine/wire.ts";
import { ToAgent } from "@devbox/machine/workspace.ts";
import { Clock, Effect, Fiber, Option, Schema } from "effect";
import type { FileSystem } from "effect";
import { TestClock } from "effect/testing";

import { cleanReader } from "../src/clean/reader.ts";
import { newSkillsReader } from "../src/machine/skills-here.ts";
import { t3Reader } from "../src/machine/t3-reader.ts";
import { connectAgent, HELLO } from "./support/agent.ts";
import type { FakeAgent, Json } from "./support/agent.ts";
import { makeMachine } from "./support/host.ts";
import type { FakeMachine } from "./support/host.ts";
import { readJson } from "./support/json.ts";
import { PASSWD, writeRoot } from "./support/proc.ts";
import { runWith, waitFor } from "./support/run.ts";
import type { Provided } from "./support/run.ts";

const USER = "edge";
const HUB = "https://hub.example.com";
const HUB_KEY = generateKeyPairSync("ed25519").privateKey;
const OTHER_KEY = generateKeyPairSync("ed25519").privateKey;
const TRUSTED = publicKeyOf(HUB_KEY);
const OTHER = publicKeyOf(OTHER_KEY);
const RUN = "20261210T100000000Z-abcdef";
const TUNNEL_TOKEN = "made-up-tunnel-token-0123456789";
const SEALED_SETTINGS = "made-up-sealed-settings";
const PASTED_CODE = "made-up-pasted-code-0123#made-up-state-4567";
const SIGN_IN_LINK = "https://claude.ai/oauth/authorize?z-made-up-challenge";
const JOIN_CODE = "made-up-join-code-0123456789";
const PAIRING_LINK = "https://edge-7.example.com/pair#made-up-pairing-token";

const LogLine = Schema.Struct({
  at: Schema.String,
  op: Schema.String,
  key: Schema.String,
  event: Schema.String,
  as: Schema.optional(Schema.String),
  status: Schema.optional(Schema.Number),
  said: Schema.optional(Schema.String),
  why: Schema.optional(Schema.String),
  run: Schema.optional(Schema.String),
  params: Schema.optional(Schema.Unknown),
});

const runtimeOf = (m: FakeMachine) => path.join(m.base, "run", "devboxd");

const rootMachine = () => {
  const m = makeMachine({ uid: 0, systemd: true });
  writeRoot(m, "etc/passwd", PASSWD);
  mkdirSync(runtimeOf(m), { recursive: true });

  return m;
};

const logOf = (m: FakeMachine) =>
  existsSync(actionLogFile(m.base))
    ? readFileSync(actionLogFile(m.base), "utf-8")
        .trim()
        .split("\n")
        .map((line) => readJson(LogLine, line))
    : [];

const logText = (m: FakeMachine) =>
  existsSync(actionLogFile(m.base))
    ? readFileSync(actionLogFile(m.base), "utf-8")
    : "";

type Answer = ReturnType<typeof answerer>;

const signedDown = (
  answer: Answer,
  body: (nonce: string, at: string) => string,
  key: KeyObject = HUB_KEY
) =>
  Effect.gen(function* () {
    const challenged = yield* answer({ id: "c-1", ask: "challenge" });
    const nonce = "nonce" in challenged ? challenged.nonce : "";
    const at = new Date(yield* Clock.currentTimeMillis).toISOString();
    const text = body(nonce, at);

    return {
      id: "d-1",
      ask: "do",
      body: text,
      key: fingerprint(publicKeyOf(key)),
      signature: sign(null, Buffer.from(text), key).toString("base64url"),
    } as const;
  });

const bodyFor =
  (op: string, fields: { readonly [name: string]: Json } = {}) =>
  (nonce: string, at: string) =>
    JSON.stringify({ ...fields, at, nonce, do: op });

const answeredOf = (up: Up) => {
  if (!("status" in up)) {
    throw new Error(`devboxd answered no status: ${JSON.stringify(up)}`);
  }

  return { status: up.status, body: up.body };
};

const asking = (
  answer: Answer,
  op: string,
  fields?: { readonly [name: string]: Json },
  key?: KeyObject
) =>
  Effect.map(
    Effect.flatMap(signedDown(answer, bodyFor(op, fields), key), answer),
    answeredOf
  );

const errorOf = (body: string) =>
  readJson(Schema.Struct({ error: Schema.String }), body).error;

interface Playing {
  readonly answer: Answer;
  readonly link: Link;
}

interface Machine {
  readonly trust?: readonly string[];
  readonly untrust?: Allowing["untrust"];
  readonly workspace?: "allowed" | "reads" | "none";
  readonly ops?: readonly RootOp[];
}

const onMachine = async (
  m: FakeMachine,
  { trust = [TRUSTED], untrust, workspace = "allowed", ops = [] }: Machine,
  play: (
    playing: Playing
  ) => Effect.Effect<void, never, FileSystem.FileSystem | Provided | Output>
) =>
  await runWith(
    m,
    Effect.scoped(
      Effect.gen(function* () {
        const link = yield* carryWorkspace({
          user: USER,
          runtime: runtimeOf(m),
        });

        const carried = {
          link,
          user: USER,
          allowed: workspace === "allowed",
          hubUrl: HUB,
        } satisfies Carried;

        const allowing: Allowing = {
          trust,
          untrust,
          ops,
          log: actionLogFile(m.base),
        };

        const answer = answerer(
          workspace === "none" ? allowing : { ...allowing, workspace: carried }
        );

        yield* play({ answer, link });
      })
    ).pipe(Effect.provide(TestClock.layer()))
  );

const settle = Effect.promise(async () => {
  await Bun.sleep(30);
});

const forwardedOf = (line: string) => Schema.decodeUnknownSync(ToAgent)(line);

const agentAnswering = (
  m: FakeMachine,
  reply: (
    asked: ToAgent
  ) => { readonly status: number; readonly body: string } | null
) =>
  Effect.gen(function* () {
    const fake = yield* Effect.promise(
      async () =>
        await connectAgent(
          workspaceSocketIn(runtimeOf(m)),
          (line, self: FakeAgent) => {
            const asked = forwardedOf(line);
            const replied = reply(asked);

            if (replied !== null) {
              self.send(JSON.stringify({ id: asked.id, ...replied }));
            }
          }
        )
    );

    fake.send(HELLO);
    yield* settle;

    return fake;
  });

const started = () => ({
  status: 202,
  body: JSON.stringify({ asked: true, run: RUN }),
});

describe("a workspace request on a machine that names no workspace", () => {
  test("gets 409, and one that changes the workspace is logged as refused, while a read is not logged", async () => {
    const m = rootMachine();

    await onMachine(m, { workspace: "none" }, ({ answer }) =>
      Effect.gen(function* () {
        for (const op of ["apply", "frobnicate", "log", "board"]) {
          const answered = yield* asking(answer, op);
          expect(answered.status).toBe(409);
          expect(errorOf(answered.body)).toBe(
            "this machine names no workspace user, and devboxd does not do that itself"
          );
        }
      })
    );

    expect(logOf(m)).toMatchObject([
      { op: "apply", event: "refused", status: 409 },
      { op: "frobnicate", event: "refused", status: 409 },
    ]);
  });
});

describe("a workspace request without workspace in ops", () => {
  test("that is not a read gets 403 and its refusal line, and reaches no agent", async () => {
    const m = rootMachine();

    await onMachine(m, { workspace: "reads" }, ({ answer }) =>
      Effect.gen(function* () {
        const fake = yield* agentAnswering(m, started);

        for (const op of [
          "apply",
          "update",
          "tunnel",
          "install",
          "pair",
          "link",
        ]) {
          const answered = yield* asking(answer, op);
          expect(answered.status).toBe(403);
          expect(errorOf(answered.body)).toBe(
            "this machine allows a hub only the workspace's log and board reads"
          );
        }

        yield* settle;
        expect(fake.lines).toEqual([]);
      })
    );

    expect(logOf(m).map(({ event, status }) => ({ event, status }))).toEqual(
      Array.from({ length: 6 }, () => ({ event: "refused", status: 403 }))
    );
  });

  test("log and board are forwarded and answered, and neither is logged", async () => {
    const m = rootMachine();

    await onMachine(m, { workspace: "reads" }, ({ answer }) =>
      Effect.gen(function* () {
        yield* agentAnswering(m, (asked) => ({
          status: 200,
          body: JSON.stringify({ read: asked.body.includes('"do":"log"') }),
        }));

        expect(yield* asking(answer, "log", { run: RUN, from: "0" })).toEqual({
          status: 200,
          body: '{"read":true}',
        });
        expect(yield* asking(answer, "board")).toEqual({
          status: 200,
          body: '{"read":false}',
        });
      })
    );

    expect(logOf(m)).toEqual([]);
  });
});

describe("a workspace request devboxd forwards", () => {
  test("with no agent connected: 409, with its asked and answered lines", async () => {
    const m = rootMachine();

    await onMachine(m, {}, ({ answer }) =>
      Effect.gen(function* () {
        const answered = yield* asking(answer, "apply", { agents: "none" });
        expect(answered.status).toBe(409);
        expect(errorOf(answered.body)).toBe(
          "the workspace agent is not connected"
        );
      })
    );

    expect(logOf(m)).toMatchObject([
      { op: "apply", event: "asked", as: USER, params: { agents: "none" } },
      { op: "apply", event: "answered", as: USER, status: 409 },
    ]);
  });

  test("reaches the agent as its signed body byte for byte, with a field devboxd does not know, the key that signed it and the hub", async () => {
    const m = rootMachine();
    const seen: ToAgent[] = [];

    await onMachine(m, {}, ({ answer }) =>
      Effect.gen(function* () {
        yield* agentAnswering(m, (asked) => {
          seen.push(asked);

          return started();
        });

        const down = yield* signedDown(
          answer,
          (nonce, at) =>
            `{"agents":"none",  "fromAHubNewerThanDevboxd":{"x":[1,2]},"at":"${at}","nonce":"${nonce}","do":"apply"}`
        );

        const answered = answeredOf(yield* answer(down));

        expect(answered).toEqual(started());
        expect(seen).toEqual([
          { id: seen[0]?.id ?? "", body: down.body, key: TRUSTED, hubUrl: HUB },
        ]);
      })
    );

    expect(logOf(m)).toMatchObject([
      { op: "apply", event: "asked", as: USER, params: { agents: "none" } },
      {
        op: "apply",
        event: "answered",
        as: USER,
        status: 202,
        run: RUN,
        said: "the workspace agent answered",
      },
    ]);
  });

  test("an op devboxd has never heard of reaches the real agent, and the agent's 400 comes back", async () => {
    const m = rootMachine();

    await onMachine(m, {}, ({ answer }) =>
      Effect.gen(function* () {
        const running = yield* Effect.forkChild(
          agent({
            socket: workspaceSocketIn(runtimeOf(m)),
            home: m.home,
            devbox: { version: "0.2.0", commit: "1a2b3c4" },
            t3: Option.none(),
            t3Port: 3773,
            t3Host: "127.0.0.1",
            skillsReader: newSkillsReader(),
            cleanReader,
            t3Reader,
          })
        );

        const link = yield* waitForConnected(answer);
        expect(link).toEqual({
          status: 400,
          body: JSON.stringify({ error: "this spoke does not do that" }),
        });
        yield* Fiber.interrupt(running);
      })
    );
  });

  test("never answered: 504 at 4 s, 7 s for board and 28 s for pair, and the log says no answer came and the agent may have acted", async () => {
    const m = rootMachine();

    await onMachine(m, {}, ({ answer }) =>
      Effect.gen(function* () {
        const fake = yield* agentAnswering(m, () => null);

        for (const [op, ms] of [
          ["apply", 4000],
          ["board", 7000],
          ["pair", 28_000],
        ] as const) {
          const sent = fake.lines.length;
          const asked = yield* Effect.forkChild(asking(answer, op));
          yield* waitFor(() => fake.lines[sent]);
          yield* TestClock.adjust(ms - 1);
          yield* settle;
          expect(asked.pollUnsafe()).toBeUndefined();
          yield* TestClock.adjust(1);

          const answered = yield* Fiber.join(asked);
          expect(answered.status).toBe(504);
          expect(errorOf(answered.body)).toBe(
            "the workspace agent did not answer in time, and it may have acted on the request"
          );
        }
      })
    );

    expect(logOf(m).filter(({ event }) => event === "answered")).toMatchObject([
      {
        op: "apply",
        status: 504,
        said: "no answer came in time, and the workspace agent may have acted on the request",
      },
      {
        op: "pair",
        status: 504,
        said: "no answer came in time, and the workspace agent may have acted on the request",
      },
    ]);
  });

  test("when the agent drops while it waits: 502 at once, and the log says no answer came and the agent may have acted", async () => {
    const m = rootMachine();

    await onMachine(m, {}, ({ answer }) =>
      Effect.gen(function* () {
        const fake = yield* agentAnswering(m, () => null);
        const asked = yield* Effect.forkChild(asking(answer, "update"));
        yield* waitFor(() => fake.lines[0]);
        fake.close();

        const answered = yield* Fiber.join(asked);
        expect(answered.status).toBe(502);
        expect(errorOf(answered.body)).toBe(
          "the workspace agent disconnected before it answered, and it may have acted on the request"
        );
      })
    );

    expect(logOf(m).at(-1)).toMatchObject({
      op: "update",
      event: "answered",
      status: 502,
      said: "no answer came, since the workspace agent disconnected, and it may have acted on the request",
    });
  });

  test("an answer whose frame to the hub would be too long, or whose status is not one: 502, before it is sent", async () => {
    const m = rootMachine();

    await onMachine(m, {}, ({ answer }) =>
      Effect.gen(function* () {
        let reply = { status: 200, body: JSON.stringify({ pad: "" }) };
        yield* agentAnswering(m, () => reply);

        const head = JSON.stringify({
          id: "d-1",
          status: 200,
          body: JSON.stringify({ pad: "" }),
        });

        const fits = MAX_FRAME_BYTES - Buffer.byteLength(head);

        reply = {
          status: 200,
          body: JSON.stringify({ pad: "x".repeat(fits) }),
        };
        expect((yield* asking(answer, "apply")).status).toBe(200);

        reply = {
          status: 200,
          body: JSON.stringify({ pad: "x".repeat(fits + 1) }),
        };
        const tooLong = yield* asking(answer, "apply");
        expect(tooLong.status).toBe(502);
        expect(errorOf(tooLong.body)).toBe(
          "the workspace agent's answer is longer than a frame to the hub"
        );

        reply = { status: 600, body: "{}" };
        const badStatus = yield* asking(answer, "apply");
        expect(badStatus.status).toBe(502);
        expect(errorOf(badStatus.body)).toBe(
          "the workspace agent answered with a status outside 100 to 599"
        );
      })
    );
  });
});

describe("root's own op on a machine whose workspace agent is connected", () => {
  test("runs as root, and never reaches the agent", async () => {
    const m = rootMachine();
    const printed = "2026-12-10T09:00:01+0000 edge-7 nginx[812]: started\n";

    m.respond = (argv) =>
      argv[0] === "journalctl"
        ? { code: 0, stdout: printed, stderr: "" }
        : undefined;

    await onMachine(m, { ops: ["journal"] }, ({ answer }) =>
      Effect.gen(function* () {
        const fake = yield* agentAnswering(m, started);
        const before = m.calls.length;

        const answered = yield* asking(answer, "journal", {
          unit: "nginx.service",
          lines: "50",
        });

        expect(answered).toEqual({
          status: 200,
          body: JSON.stringify({
            unit: "nginx.service",
            lines: [printed.trimEnd()],
            cut: false,
          }),
        });
        expect(m.calls.slice(before).map((argv) => argv[0])).toEqual([
          "journalctl",
        ]);

        yield* settle;
        expect(fake.lines).toEqual([]);
      })
    );

    expect(logOf(m)).toMatchObject([
      { op: "journal", event: "asked" },
      { op: "journal", event: "answered", status: 200 },
    ]);
    expect(logOf(m).some((line) => line.as !== undefined)).toBe(false);
  });
});

const AS_ANOTHER_USER = new Set(["sudo", "runuser", "setpriv", "su", "pkexec"]);

const USER_OPTION = /^(?:--uid=|--gid=|--machine|-M$|--user$|User=)/u;

const namesAUser = (argv: readonly string[]) =>
  AS_ANOTHER_USER.has(path.basename(argv[0] ?? "")) ||
  argv.some((word) => USER_OPTION.test(word));

describe("every request a hub may make, with the workspace agent connected", () => {
  test("has root run nothing as another user, and reaches the agent only for the workspace's", async () => {
    const m = rootMachine();

    const workspaceOps = [
      "update",
      "pair",
      "tunnel",
      "untunnel",
      "apply",
      "install",
      "log",
      "board",
      "backup-memory",
      "copy",
      "sign-in",
      "clean",
      "link",
      "made-up-op",
    ];

    const rootFields: Record<RootOp, { readonly [name: string]: Json }> = {
      "restart-unit": { unit: "nginx.service" },
      reboot: {},
      updates: {},
      journal: { unit: "nginx.service", lines: "50" },
      project: {
        spec: JSON.stringify({
          name: "web",
          source: { kind: "image", image: "example/web:1" },
          port: 80,
          health: "/",
          domains: ["app.example.com"],
          https: true,
          data: [],
        }),
        by: "octocat",
      },
      "remove-project": { project: "web" },
      deploy: { project: "web", by: "octocat" },
      "project-log": { project: "web", log: "deploy", lines: "50" },
      "project-secret": { project: "web", name: "TOKEN" },
      "backup-project": { project: "web" },
      database: { act: "update", database: "main", by: "octocat" },
      "backup-database": { act: "dump", database: "main", by: "octocat" },
      "remove-database": { database: "main" },
      connections: {},
    };

    await onMachine(
      m,
      {
        ops: ROOT_OPS,
        untrust: () => Effect.succeedSome([]),
      },
      ({ answer }) =>
        Effect.gen(function* () {
          const fake = yield* agentAnswering(m, started);

          for (const op of workspaceOps) {
            yield* asking(answer, op, { agents: "none" });
          }

          for (const op of ROOT_OPS) {
            yield* asking(answer, op, rootFields[op]);
          }

          yield* asking(answer, "leave");
          yield* settle;

          expect(
            fake.lines.map((line) => {
              const { body } = forwardedOf(line);

              return readJson(Schema.Struct({ do: Schema.String }), body).do;
            })
          ).toEqual(workspaceOps);
        })
    );

    expect(m.calls.length).toBeGreaterThan(0);
    expect(m.calls.filter((argv) => namesAUser(argv))).toEqual([]);
  });
});

describe("a request to link skills", () => {
  test("reaches the agent of a machine that allows it, and the log has places and no name of what came back", async () => {
    const m = rootMachine();

    const places = {
      act: "link",
      list: "0123456789ab",
      lines: "0,12",
      accounts: "1",
    };

    await onMachine(m, {}, ({ answer }) =>
      Effect.gen(function* () {
        const told = {
          status: 200,
          body: '{"act":"link","skills":2,"accounts":[{"at":1,"count":2}],"left":{}}',
        };

        yield* agentAnswering(m, () => told);
        expect(yield* asking(answer, "link", places)).toEqual(told);
      })
    );

    expect(logOf(m)).toMatchObject([
      { op: "link", event: "asked", as: USER, params: places },
      { op: "link", event: "answered", as: USER, status: 200 },
    ]);
    expect(logText(m)).not.toContain('"count"');
  });
});

describe("the action log of a forwarded request", () => {
  test("holds a tunnel's url and no token, an install's target and no join code, what a backup is asked and no sealed settings, which account signs in and neither code nor link, and a pair's status and no link", async () => {
    const m = rootMachine();

    await onMachine(m, {}, ({ answer }) =>
      Effect.gen(function* () {
        yield* agentAnswering(m, (asked) => {
          if (asked.body.includes('"do":"pair"')) {
            return {
              status: 200,
              body: JSON.stringify({ link: PAIRING_LINK }),
            };
          }

          return asked.body.includes('"do":"sign-in"')
            ? { status: 200, body: JSON.stringify({ link: SIGN_IN_LINK }) }
            : started();
        });

        yield* asking(answer, "tunnel", {
          token: TUNNEL_TOKEN,
          url: "http://127.0.0.1:3773",
        });
        yield* asking(answer, "install", {
          join: JOIN_CODE,
          user: "dev",
          host: "edge-8.example.com",
          name: "edge-8",
          agents: "none",
        });
        yield* asking(answer, "backup-memory", {
          act: "turn-on",
          settings: SEALED_SETTINGS,
        });

        const signing = yield* asking(answer, "sign-in", {
          act: "code",
          name: "claude_work",
          token: PASTED_CODE,
        });

        expect(signing.body).toContain(SIGN_IN_LINK);
        const paired = yield* asking(answer, "pair");
        expect(paired.body).toContain(PAIRING_LINK);
      })
    );

    expect(
      logOf(m)
        .filter(({ event }) => event === "asked")
        .map(({ params }) => params)
    ).toEqual([
      { url: "http://127.0.0.1:3773" },
      {
        user: "dev",
        host: "edge-8.example.com",
        name: "edge-8",
        agents: "none",
      },
      { act: "turn-on" },
      { act: "code", name: "claude_work" },
      {},
    ]);

    const text = logText(m);
    expect(text).not.toContain(TUNNEL_TOKEN);
    expect(text).not.toContain(JOIN_CODE);
    expect(text).not.toContain(SEALED_SETTINGS);
    expect(text).not.toContain("made-up-pasted-code");
    expect(text).not.toContain("made-up-state");
    expect(text).not.toContain("claude.ai");
    expect(text).not.toContain(PAIRING_LINK);
    expect(text).not.toContain("made-up-pairing-token");
  });

  test("says how many skills a request names, and names none of them", async () => {
    const m = rootMachine();
    const skills = "acme/secret-client@one,acme/secret-client@two,acme/other";

    await onMachine(m, {}, ({ answer }) =>
      Effect.gen(function* () {
        const fake = yield* agentAnswering(m, started);

        for (const op of ["apply", "copy", "install"]) {
          yield* asking(answer, op, { agents: "none", skills });
        }

        yield* asking(answer, "apply", { agents: "none", skills: "none" });
        expect(fake.lines[0]).toContain("acme/secret-client@one");
      })
    );

    expect(
      logOf(m)
        .filter(({ event }) => event === "asked")
        .map(({ params }) => params)
    ).toEqual([
      { agents: "none", skills: 3 },
      { agents: "none", skills: 3 },
      { agents: "none", skills: 3 },
      { agents: "none", skills: 0 },
    ]);

    expect(logText(m)).not.toContain("acme");
  });
});

describe("leave", () => {
  test("drops the key that signed it and keeps the others, answers that it left, and that key is trusted no more", async () => {
    const m = rootMachine();
    const kept: (readonly string[])[] = [];
    let file: readonly string[] = [OTHER, TRUSTED];

    await onMachine(
      m,
      {
        trust: file,
        untrust: (key) =>
          Effect.sync(() => {
            file = file.filter((trusted) => trusted !== key);
            kept.push(file);

            return Option.some(file);
          }),
      },
      ({ answer }) =>
        Effect.gen(function* () {
          expect(yield* asking(answer, "leave")).toEqual({
            status: 200,
            body: JSON.stringify({ left: true }),
          });

          const again = yield* asking(answer, "leave");
          expect(again.status).toBe(403);
          expect(errorOf(again.body)).toBe(
            "this spoke does not trust that key"
          );

          expect((yield* asking(answer, "leave", {}, OTHER_KEY)).status).toBe(
            200
          );
        })
    );

    expect(kept).toEqual([[OTHER], []]);
    expect(logOf(m)).toMatchObject([
      { op: "leave", event: "asked", key: fingerprint(TRUSTED) },
      { op: "leave", event: "answered", status: 200 },
      { op: "leave", event: "asked", key: fingerprint(OTHER) },
      { op: "leave", event: "answered", status: 200 },
    ]);
  });

  test("that cannot write its settings answers 500, and still trusts the key", async () => {
    const m = rootMachine();

    await onMachine(m, { untrust: () => Effect.succeedNone }, ({ answer }) =>
      Effect.gen(function* () {
        const answered = yield* asking(answer, "leave");
        expect(answered.status).toBe(500);
        expect(errorOf(answered.body)).toBe(
          "devboxd could not drop that key from its settings, so it still trusts it"
        );

        expect((yield* asking(answer, "board")).status).toBe(409);
      })
    );
  });

  test("never reaches the agent, and needs neither workspace in ops nor a workspace", async () => {
    const m = rootMachine();

    await onMachine(
      m,
      {
        workspace: "none",
        untrust: () => Effect.succeedSome([]),
      },
      ({ answer }) =>
        Effect.gen(function* () {
          expect((yield* asking(answer, "leave")).status).toBe(200);
        })
    );
  });
});

const waitForConnected = (answer: Answer) =>
  Effect.gen(function* () {
    for (let i = 0; i < 200; i += 1) {
      const answered = yield* asking(answer, "frobnicate");

      if (answered.status !== 409) {
        return answered;
      }

      yield* settle;
    }

    return yield* Effect.die("the agent never connected");
  });
