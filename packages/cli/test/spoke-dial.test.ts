import { describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

import { REPORT_GAP_MS } from "@devbox/daemon/agent-socket.ts";
import { WATCH_MS } from "@devbox/daemon/clean.ts";
import {
  dial,
  hubJoinFile,
  MOST_ANSWERS,
  MOST_DOWN_CHARS,
  MOST_ID_CHARS,
  MOST_WAIT_MS,
  REPLACED,
  sha256,
  tradedFile,
} from "@devbox/daemon/dial.ts";
import type { Dialing } from "@devbox/daemon/dial.ts";
import { FIRST_LOOK_MS } from "@devbox/daemon/doctor.ts";
import { daemonReport } from "@devbox/daemon/main.ts";
import { AGENT_IDS, AGENTS } from "@devbox/machine/agent-list.ts";
import { APPS } from "@devbox/machine/app-list.ts";
import { RUN_ID } from "@devbox/machine/fields.ts";
import { Report } from "@devbox/machine/fleet.ts";
import { lockFile } from "@devbox/machine/lock.ts";
import {
  fingerprint,
  KEY_HEADER,
  publicKeyOf,
  SIGNATURE_HEADER,
  signRequest,
} from "@devbox/machine/signed.ts";
import type { Do } from "@devbox/machine/signed.ts";
import type { Storage } from "@devbox/machine/storage.ts";
import { MAX_OTHER_TOOLS_CHARS } from "@devbox/machine/tool-id.ts";
import { TOOL_IDS } from "@devbox/machine/tool-list.ts";
import { Down, HEARD, MAX_FRAME_BYTES, Up } from "@devbox/machine/wire.ts";
import { Effect, FileSystem, Fiber, Option, Schema } from "effect";
import type { Clock } from "effect";
import { TestClock } from "effect/testing";

import packageJson from "../package.json" with { type: "json" };
import { Calls, relay, signerOf } from "../src/hub/relay.ts";
import type { Line } from "../src/hub/relay.ts";
import { freePort } from "../src/machine/proxy.ts";
import { clockAt } from "./support/clock.ts";
import { recordUp } from "./support/files.ts";
import { makeMachine, SELF } from "./support/host.ts";
import type { FakeMachine, FakeSocket } from "./support/host.ts";
import { dashedHubKey } from "./support/keys.ts";
import { writeRoot } from "./support/proc.ts";
import { machineLayer, poll, runWith, start } from "./support/run.ts";
import { NO_SKILLS } from "./support/skill-homes.ts";
import { readAnswer } from "./support/spoke.ts";
import { sealToOf } from "./support/storage.ts";

const HUB = "https://hub.example.com";
const JOIN_TOKEN = "made-up-join-token-0123456789";
const NEWER_JOIN_TOKEN = "made-up-join-token-9876543210";
const hubKey = dashedHubKey();
const KEY = publicKeyOf(hubKey);
const SET_UP = ["--data", "/srv/data", "--spoke", "--hub-url", HUB];

const saveJoinToken = (m: FakeMachine, token = JOIN_TOKEN) => {
  const dir = path.join(m.home, ".config", "devbox");
  mkdirSync(dir, { recursive: true });
  writeFileSync(path.join(dir, "hub-join"), `${token}\n`, {
    mode: 0o600,
  });
};

const recordTrade = (m: FakeMachine, hub: string, token: string) => {
  writeFileSync(
    tradedFile(hubJoinFile(m.home)),
    JSON.stringify({
      hub,
      codeSha256: sha256("made-up-code"),
      tokenSha256: sha256(token),
    })
  );
};

const NEVER_LOOKED: Storage = {
  at: null,
  back: 0,
  goes: [],
  last: null,
  list: null,
  partial: false,
  state: "ready",
  stays: [],
};

const PEERS = {
  "node-a": {
    HostName: "edge-8",
    DNSName: "edge-8.tail1234.ts.net.",
    TailscaleIPs: ["100.64.0.22"],
    OS: "linux",
    Online: true,
  },
  "node-b": {
    HostName: "phone-1",
    DNSName: "phone-1.tail1234.ts.net.",
    TailscaleIPs: ["100.64.0.23"],
    OS: "iOS",
    Online: true,
  },
};

const LINK = {
  environmentId: "env-edge-8",
  label: "edge-8",
  urls: ["https://t3-edge-8.example.com"],
  access: "full",
  expiresAt: "2026-12-31T00:00:00.000Z",
  status: "active",
};

const said = (stdout: string) => ({ stdout, code: 0, stderr: "" });

const joinedMachine = () => {
  const m = makeMachine();
  m.binaries.add("tailscale");
  m.binaries.add("t3");
  m.pages.set(
    "http://127.0.0.1:3773/.well-known/t3/environment",
    JSON.stringify({
      environmentId: "env-edge-7",
      label: "edge-7",
      serverVersion: "0.2.0",
      platform: { os: "linux" },
    })
  );
  m.respond = (argv) => {
    if (argv[0] === "systemd-detect-virt") {
      return said("kvm\n");
    }

    if (argv.join(" ") === "tailscale status --json") {
      return said(
        JSON.stringify({
          Self: {
            HostName: "edge-7",
            DNSName: "edge-7.tail1234.ts.net.",
            TailscaleIPs: ["100.64.0.21"],
            OS: "linux",
          },
          Peer: PEERS,
        })
      );
    }

    if (argv.join(" ") === "t3 environment list --json") {
      return said(JSON.stringify([LINK]));
    }
  };

  saveJoinToken(m);
  recordUp(m, SET_UP);

  return m;
};

const reportsOn = (socket: FakeSocket) =>
  socket.sent.flatMap((frame) => {
    const report = Schema.decodeUnknownOption(Report)(frame);

    return report._tag === "Some" ? [report.value] : [];
  });

const answersOn = (socket: FakeSocket) =>
  socket.sent.flatMap((frame) => {
    const up = Schema.decodeUnknownOption(Schema.fromJsonString(Up))(frame);

    return up._tag === "Some" ? [up.value] : [];
  });

const spokeDialing = async (m: FakeMachine, clock?: Clock.Clock) => {
  const port = await Effect.runPromise(freePort);
  m.onDial = (socket) => {
    socket.open();
  };

  const spoke = start(
    { HOME: m.home },
    ["spoke", "--port", String(port), `--trust=${KEY}`, "--hub-url", HUB],
    clock === undefined ? { machine: m } : { machine: m, clock }
  );

  const socket = await poll(
    () => {
      const [first] = m.sockets;

      return first !== undefined && reportsOn(first).length > 0
        ? first
        : undefined;
    },
    100,
    20
  );

  if (socket === undefined) {
    await spoke.stop();
    throw new Error(`the spoke sent no report: ${spoke.err()}`);
  }

  return { spoke, socket, base: `http://127.0.0.1:${port}` };
};

const answerTo = async (socket: FakeSocket, id: string) =>
  await poll(() => answersOn(socket).find((a) => a.id === id), 100, 20);

const challenge = async (socket: FakeSocket, id: string) => {
  socket.frame(JSON.stringify({ id, ask: "challenge" }));
  const answer = await answerTo(socket, id);

  if (answer === undefined || !("nonce" in answer)) {
    throw new Error("the spoke handed out no nonce");
  }

  return answer.nonce;
};

const signedDown = (id: string, nonce: string, action: Do) => {
  const signed = signRequest(hubKey, new Date(), nonce, action);

  return JSON.stringify({
    id,
    ask: "do",
    body: signed.body,
    key: signed.headers[KEY_HEADER],
    signature: signed.headers[SIGNATURE_HEADER],
  });
};

const FULL_TOOLS = [
  ...TOOL_IDS,
  ...Array.from(
    { length: Math.floor((MAX_OTHER_TOOLS_CHARS + 1) / 5) },
    (_, i) => `t${100 + i}`
  ),
];

const updates = (m: FakeMachine) =>
  m.calls.filter((argv) => argv[0] === "<detached>");

describe("devbox spoke --hub-url", () => {
  test("a report with the longest runs a spoke keeps, and every agent and app and as many tools as a list holds chosen and installed, is still one frame the hub reads, and keeps the newest run whole", async () => {
    const m = joinedMachine();
    const data = path.join(m.base, "data");
    const runs = path.join(data, ".devbox-logs", "runs");
    mkdirSync(runs, { recursive: true });
    const config = path.join(data, ".config", "devbox");
    mkdirSync(config, { recursive: true });
    mkdirSync(path.join(data, ".local", "bin"), { recursive: true });

    for (const [file, key, ids] of [
      ["agents.json", "agents", AGENT_IDS],
      ["apps.json", "apps", APPS.map(({ id }) => id)],
      ["tools.json", "tools", FULL_TOOLS],
    ] as const) {
      writeFileSync(path.join(config, file), JSON.stringify({ [key]: ids }));
    }

    for (const { bin } of AGENTS) {
      writeFileSync(path.join(data, ".local", "bin", bin), "");
    }

    for (const id of FULL_TOOLS) {
      mkdirSync(
        path.join(data, ".local", "share", "mise", "installs", id, "1.0.0"),
        { recursive: true }
      );
    }

    const miseConfig = path.join(m.home, ".config", "mise", "config.toml");
    const named = FULL_TOOLS.map((id) => `${id} = "latest"\n`);
    mkdirSync(path.dirname(miseConfig), { recursive: true });
    writeFileSync(miseConfig, `[tools]\n${named.join("")}`);

    for (const i of [1, 2, 3, 4, 5, 6]) {
      const id = `20261202T10000${i}000Z-00000${i}`;
      writeFileSync(
        path.join(runs, `${id}.json`),
        JSON.stringify({ what: "apply", startedAt: "2026-12-02T10:00:00.000Z" })
      );
      writeFileSync(
        path.join(runs, `${id}.log`),
        Array.from(
          { length: 40 },
          (_, line) => `${i}:${line} ${"z".repeat(300)}\n`
        ).join("")
      );
      writeFileSync(
        path.join(runs, `${id}.exit`),
        JSON.stringify({ code: 1, endedAt: "2026-12-02T10:05:00Z" })
      );
    }

    const { spoke, socket } = await spokeDialing(m);

    try {
      const [frame = ""] = socket.sent;
      const [report] = reportsOn(socket);

      expect(Buffer.byteLength(frame)).toBeLessThanOrEqual(MAX_FRAME_BYTES);
      expect(report?.installed).toEqual({
        agents: AGENT_IDS,
        tools: FULL_TOOLS,
      });
      expect(report?.chosen?.apps).toHaveLength(APPS.length);
      expect(report?.runs?.map((r) => r.id.at(-1))).toEqual([
        "6",
        "5",
        "4",
        "3",
        "2",
      ]);
      expect(report?.runs?.[0]?.tail).toHaveLength(20);
      expect(report?.runs?.[0]?.tail.at(-1)).toBe(`6:39 ${"z".repeat(195)}`);
    } finally {
      await spoke.stop();
    }
  });

  test("dials the hub with its join token and reports what the machine is and sees", async () => {
    const m = joinedMachine();
    const { spoke, socket } = await spokeDialing(m);

    try {
      expect(socket.url).toBe("wss://hub.example.com/api/spoke");
      expect(socket.headers).toEqual({
        authorization: `Bearer ${JOIN_TOKEN}`,
      });

      const [report] = reportsOn(socket);

      expect(report).toEqual({
        name: "box-1.example.internal",
        kind: "vm",
        vitals: m.vitals,
        trusts: [fingerprint(KEY)],
        rex: null,
        apps: [],
        chosen: {
          agents: [],
          apps: [],
          tools: [],
          skills: [],
          anyTool: true,
          skillRefs: [],
        },
        installed: { agents: [], tools: [] },
        runs: [],
        settingUp: false,
        units: [],
        backupSetup: {
          off: false,
          place: null,
          running: false,
          sealTo: await sealToOf(m),
          snapshots: [],
          takes: [],
          timer: "none",
          why: null,
        },
        copying: { off: [], signsIn: true, unlisted: 0 },
        dotfiles: null,
        devbox: { version: packageJson.version, commit: m.head },
        t3: {
          environmentId: "env-edge-7",
          label: "edge-7",
          version: "0.2.0",
          url: "http://edge-7.tail1234.ts.net:3773",
          latencyMs: 12,
        },
        platform: "linux",
        links: [LINK],
        hubMs: null,
        skills: {
          ...NO_SKILLS,
          rev: report?.skills?.rev ?? "",
          readAt: report?.skills?.readAt ?? "",
        },
        storage: NEVER_LOOKED,
        tailnet: {
          self: {
            ip: "100.64.0.21",
            dns: "edge-7.tail1234.ts.net",
            os: "linux",
            online: true,
            lastSeen: null,
          },
          peers: [
            {
              name: "edge-8",
              ip: "100.64.0.22",
              dns: "edge-8.tail1234.ts.net",
              os: "linux",
              online: true,
              lastSeen: null,
            },
          ],
        },
      });
      expect(spoke.err()).toContain(`spoke: reporting to ${HUB}`);
      expect(spoke.err()).not.toContain(JOIN_TOKEN);
    } finally {
      await spoke.stop();
    }
  });

  test("says what t3os doctor found, to the hub and to who asks it, once the doctor has answered", async () => {
    const m = joinedMachine();
    const { respond } = m;
    writeRoot(m, "etc/os-release", "ID=ubuntu\n");
    writeRoot(
      m,
      "var/lib/t3os/history.jsonl",
      JSON.stringify({ kind: "install", version: "0.0.5" })
    );
    m.respond = (argv, env) =>
      argv[0] === "t3os"
        ? said(
            JSON.stringify([
              { checks: { "limits.swap": { status: "WARN", detail: "none" } } },
            ])
          )
        : respond(argv, env);

    const time = clockAt(Date.now());
    const { spoke, socket, base } = await spokeDialing(m, time.clock);

    const FOUND = [{ check: "limits.swap", status: "WARN", detail: "none" }];

    try {
      expect(reportsOn(socket)[0]).not.toHaveProperty("doctor");
      expect(await readAnswer(base)).not.toHaveProperty("doctor");

      await time.asleepFor(FIRST_LOOK_MS);
      time.skip(FIRST_LOOK_MS);

      const answered = await poll(
        () => (m.calls.some((argv) => argv[0] === "t3os") ? true : undefined),
        100,
        20
      );

      expect(answered).toBe(true);
      await time.asleepFor(60_000);
      time.skip(60_000);

      const report = await poll(
        () => reportsOn(socket).find(({ doctor }) => doctor !== undefined),
        100,
        20
      );

      expect(report?.doctor?.failed).toEqual(FOUND);

      const { doctor } = await readAnswer(base);
      expect(doctor?.failed).toEqual(FOUND);
    } finally {
      await spoke.stop();
    }
  });

  test("says within seconds that a look began, and does not report again while nothing changes", async () => {
    const m = joinedMachine();
    const time = clockAt(Date.now());
    const { spoke, socket } = await spokeDialing(m, time.clock);

    const storage: Storage = {
      ...NEVER_LOOKED,
      at: "2026-12-29T03:20:00.000Z",
      list: "0123456789abcdef01234567",
      state: "looking",
    };

    try {
      const [first] = reportsOn(socket);
      expect(first?.storage).toEqual(NEVER_LOOKED);

      await time.asleepFor(REPORT_GAP_MS);
      time.skip(REPORT_GAP_MS);
      await time.asleepFor(WATCH_MS);
      time.skip(WATCH_MS);
      await time.asleepFor(WATCH_MS);
      expect(reportsOn(socket)).toHaveLength(1);

      const own = path.join(m.base, "data", ".devbox-logs", "clean");
      mkdirSync(own, { recursive: true });
      const lock = await runWith(m, lockFile(path.join(own, "lock")));

      writeFileSync(path.join(own, "summary.json"), JSON.stringify(storage));
      time.skip(WATCH_MS);

      const told = await poll(() => reportsOn(socket)[1], 100, 20);
      lock.value.close();
      expect(told?.storage).toEqual(storage);
    } finally {
      await spoke.stop();
    }
  });

  test("a request the hub signed runs once, and the same request sent again is refused", async () => {
    const m = joinedMachine();
    const { spoke, socket } = await spokeDialing(m);

    try {
      const update = signedDown(
        "u-1",
        await challenge(socket, "c-1"),
        "update"
      );

      socket.frame(update);
      const accepted = await answerTo(socket, "u-1");

      if (accepted === undefined || !("body" in accepted)) {
        throw new Error("the spoke did not answer its update");
      }

      expect(accepted).toMatchObject({ id: "u-1", status: 202 });

      const body = Schema.decodeUnknownSync(
        Schema.Struct({ asked: Schema.Boolean, run: Schema.String })
      )(JSON.parse(accepted.body));

      expect(body.asked).toBe(true);
      expect(RUN_ID.test(body.run)).toBe(true);
      expect(updates(m)).toEqual([["<detached>", ...SELF, "update"]]);
      m.processes = [];

      socket.frame(update.replace('"u-1"', '"u-2"'));
      expect(await answerTo(socket, "u-2")).toEqual({
        id: "u-2",
        status: 403,
        body: JSON.stringify({
          error: "this spoke did not hand out that nonce, or already took it",
        }),
      });
      expect(updates(m)).toHaveLength(1);
    } finally {
      await spoke.stop();
    }
  });

  test("a request signed for the spoke's HTTP challenge cannot be replayed over the socket", async () => {
    const m = joinedMachine();
    const { spoke, socket } = await spokeDialing(m);

    try {
      const update = signedDown(
        "u-1",
        "made-up-nonce-never-handed-out",
        "update"
      );

      socket.frame(update);
      expect(await answerTo(socket, "u-1")).toMatchObject({ status: 403 });
      expect(updates(m)).toEqual([]);
    } finally {
      await spoke.stop();
    }
  });
});

const hubOn = (socket: FakeSocket) => {
  const calls = new Calls();
  const down: string[] = [];

  const line: Line = {
    send: (text) => {
      down.push(text);
      socket.frame(text);
    },
  };

  let read = 0;

  const timer = setInterval(() => {
    for (const up of answersOn({ ...socket, sent: socket.sent.slice(read) })) {
      calls.answer(line, up);
    }

    read = socket.sent.length;
  }, 10);

  return {
    calls,
    down,
    line,
    stop: () => {
      clearInterval(timer);
    },
  };
};

const signerFrom = (privateKey: typeof hubKey) =>
  Option.getOrThrow(
    signerOf(privateKey.export({ format: "pem", type: "pkcs8" }))
  );

describe("a signed action the hub relays over the socket", () => {
  test("an apply runs devbox up with the recorded flags and the choices it carries", async () => {
    const m = joinedMachine();
    const { spoke, socket } = await spokeDialing(m);
    const hub = hubOn(socket);

    try {
      const r = await relay(
        hub.calls,
        () => [hub.line],
        {
          name: "edge-7",
          action: "apply",
          fields: { agents: "codex", apps: "none", tools: "node,uv" },
          signer: signerFrom(hubKey),
        },
        Date.now
      );

      expect(r.status).toBe(202);
      expect(updates(m)).toEqual([
        [
          "<detached>",
          ...SELF,
          "up",
          ...SET_UP,
          "--agents",
          "codex",
          "--apps",
          "none",
          "--tools",
          "node,uv",
        ],
      ]);
    } finally {
      hub.stop();
      await spoke.stop();
    }
  });

  test("a leave drops the join token and the hub, and runs devbox up without the spoke", async () => {
    const m = joinedMachine();
    const { spoke, socket } = await spokeDialing(m);
    const hub = hubOn(socket);

    const leave = {
      name: "edge-7",
      action: "leave",
      fields: {},
      signer: signerFrom(hubKey),
    } as const;

    try {
      const r = await relay(hub.calls, () => [hub.line], leave, Date.now);

      expect(r.status).toBe(200);
      expect(JSON.parse(String(r.body))).toMatchObject({ left: true });
      expect(
        existsSync(path.join(m.home, ".config", "devbox", "hub-join"))
      ).toBe(false);
      expect(updates(m)).toEqual([
        ["<detached>", ...SELF, "up", "--data", "/srv/data"],
      ]);
      expect(
        JSON.parse(
          readFileSync(
            path.join(m.home, ".config", "devbox", "machine.json"),
            "utf-8"
          )
        )
      ).toMatchObject({ name: "edge-7", up: ["--data", "/srv/data"] });

      const again = await relay(hub.calls, () => [hub.line], leave, Date.now);

      expect(again.status).toBe(200);
      expect(JSON.parse(String(again.body))).toEqual({ left: true, run: null });
      expect(updates(m)).toHaveLength(1);
      expect(`${spoke.out()}${spoke.err()}`).not.toContain(JOIN_TOKEN);
    } finally {
      hub.stop();
      await spoke.stop();
    }
  });

  test("runs on the spoke once, and the same signed frame sent again is refused", async () => {
    const m = joinedMachine();
    const { spoke, socket } = await spokeDialing(m);
    const hub = hubOn(socket);

    try {
      const r = await relay(
        hub.calls,
        () => [hub.line],
        {
          name: "edge-7",
          action: "update",
          fields: {},
          signer: signerFrom(hubKey),
        },
        Date.now
      );

      expect(r.status).toBe(202);
      expect(updates(m)).toEqual([["<detached>", ...SELF, "update"]]);
      m.processes = [];

      const signed = hub.down.find((frame) => frame.includes('"ask":"do"'));

      if (signed === undefined) {
        throw new Error("the hub sent no signed request");
      }

      const again = await hub.calls.ask(
        hub.line,
        (id) => ({ ...Schema.decodeUnknownSync(Down)(signed), id }),
        2000
      );

      expect(again).toMatchObject({ kind: "answered", up: { status: 403 } });
      expect(updates(m)).toHaveLength(1);
    } finally {
      hub.stop();
      await spoke.stop();
    }
  });

  test("a hub whose key the spoke does not trust gets 502, and nothing runs", async () => {
    const m = joinedMachine();
    const { spoke, socket } = await spokeDialing(m);
    const hub = hubOn(socket);

    try {
      const r = await relay(
        hub.calls,
        () => [hub.line],
        {
          name: "edge-7",
          action: "update",
          fields: {},
          signer: signerFrom(dashedHubKey()),
        },
        Date.now
      );

      expect(r.status).toBe(502);
      expect(updates(m)).toEqual([]);
    } finally {
      hub.stop();
      await spoke.stop();
    }
  });
});

const onlyNonce = () => Effect.succeed({ id: "x", nonce: "made-up" });

const noFiles = FileSystem.makeNoop({});

const filesReadWithoutWaiting = FileSystem.makeNoop({
  readFileString: (file, encoding) =>
    existsSync(file)
      ? Effect.sync(() => readFileSync(file, "utf-8"))
      : noFiles.readFileString(file, encoding),
});

const asClockTick = <A, R>(effect: Effect.Effect<A, never, R>) =>
  Effect.gen(function* () {
    const fiber = yield* Effect.forkChild(Effect.delay(effect, 1));
    yield* TestClock.adjust(1);

    return fiber;
  });

const onTestClock = async (
  m: FakeMachine,
  play: () => Effect.Effect<void>,
  report: (hubMs: number | null) => Effect.Effect<string> = () =>
    Effect.succeed("made-up-report"),
  others: Partial<Pick<Dialing<never, never>, "answer" | "pushed">> = {}
) =>
  await runWith(
    m,
    Effect.gen(function* () {
      const fiber = yield* asClockTick(
        dial({
          report,
          hub: HUB,
          joinFile: hubJoinFile(m.home),
          who: "spoke",
          rejoin: `make a new code on the hub's page and run devbox up --hub-url ${HUB} --join <code>`,
          answer: onlyNonce,
          ...others,
        }).pipe(
          Effect.provideService(FileSystem.FileSystem, filesReadWithoutWaiting)
        )
      );

      yield* play();
      yield* Fiber.interrupt(fiber);
    }).pipe(Effect.provide(TestClock.layer()))
  );

const after = (ms: number) => TestClock.adjust(ms);

const silence = (m: FakeMachine, silent: boolean) =>
  asClockTick(
    Effect.sync(() => {
      const socket = m.sockets.at(-1);

      if (socket !== undefined) {
        socket.silent = silent;
      }

      if (!silent) {
        socket?.pong();
      }
    })
  );

describe("how a spoke holds its socket", () => {
  test("it reports when the socket opens and each minute after", async () => {
    const m = makeMachine();
    saveJoinToken(m);
    m.onDial = (socket) => {
      socket.open();
    };

    await onTestClock(m, () =>
      Effect.gen(function* () {
        expect(m.sockets[0]?.sent).toEqual(["made-up-report"]);
        yield* after(59_000);
        expect(m.sockets[0]?.sent).toHaveLength(1);
        yield* after(1000);
        expect(m.sockets[0]?.sent).toHaveLength(2);
        yield* after(60_000);
        expect(m.sockets[0]?.sent).toHaveLength(3);
        expect(m.sockets).toHaveLength(1);
      })
    );
  });

  test("a dropped socket is dialed again within a second, with the token read again", async () => {
    const m = makeMachine();
    saveJoinToken(m);
    m.onDial = (socket) => {
      socket.open();
    };

    const { err } = await onTestClock(m, () =>
      Effect.gen(function* () {
        yield* after(90_000);
        saveJoinToken(m, NEWER_JOIN_TOKEN);
        yield* asClockTick(
          Effect.sync(() => {
            m.sockets[0]?.end({ kind: "closed", code: 1006, reason: "" });
          })
        );
        expect(m.sockets).toHaveLength(1);
        yield* after(1000);
        expect(m.sockets).toHaveLength(2);
        expect(m.sockets[1]?.headers).toEqual({
          authorization: `Bearer ${NEWER_JOIN_TOKEN}`,
        });
        expect(m.sockets[1]?.sent).toEqual(["made-up-report"]);
      })
    );

    expect(err).toContain(
      `spoke: lost the hub at ${HUB} (1006), dialing again`
    );
  });

  test("a hub that cannot be reached is dialed less often each time, up to five minutes apart", async () => {
    const m = makeMachine();
    saveJoinToken(m);
    m.onDial = (socket) => {
      socket.end({ kind: "unreachable" });
    };

    const { err } = await onTestClock(m, () =>
      Effect.gen(function* () {
        yield* after(60 * 60_000);
        const dialed = m.sockets.length;
        expect(dialed).toBeGreaterThan(10);
        expect(dialed).toBeLessThan(30);
        yield* after(MOST_WAIT_MS);
        expect(m.sockets.length - dialed).toBeLessThanOrEqual(2);
      })
    );

    expect(err.split(`cannot reach the hub at ${HUB}`)).toHaveLength(2);
  });

  test("a socket that held for a minute is dialed again within a second, though the clock was set back meanwhile", async () => {
    const m = makeMachine();
    saveJoinToken(m);
    m.onDial = (socket) => {
      if (m.sockets.length <= 5) {
        socket.end({ kind: "unreachable" });
      } else {
        socket.open();
      }
    };

    await onTestClock(m, () =>
      Effect.gen(function* () {
        yield* after(MOST_WAIT_MS);
        expect(m.sockets).toHaveLength(6);

        yield* TestClock.setTime(-60 * 60_000);
        yield* after(90_000);
        yield* asClockTick(
          Effect.sync(() => {
            m.sockets[5]?.end({ kind: "closed", code: 1006, reason: "" });
          })
        );
        yield* after(1000);
        expect(m.sockets).toHaveLength(7);
      })
    );
  });

  test("a socket that went silent after it answered is closed and dialed again within three minutes and a second", async () => {
    const m = openedMachine();

    const { err } = await onTestClock(m, () =>
      Effect.gen(function* () {
        yield* after(60_000);
        yield* silence(m, true);
        yield* after(3 * 60_000);
        expect(m.sockets).toHaveLength(1);
        expect(m.sockets[0]?.closed).toBe(true);
        yield* after(1000);
        expect(m.sockets).toHaveLength(2);
        expect(m.sockets[1]?.sent).toEqual(["made-up-report"]);
      })
    );

    expect(err).toContain(
      `spoke: lost the hub at ${HUB} (1006), dialing again`
    );
  });

  test("a machine whose reports take 5 s to make dials a lost hub again within three and a half minutes of its last report, too soon for a notice", async () => {
    const m = openedMachine();

    await onTestClock(
      m,
      () =>
        Effect.gen(function* () {
          yield* after(785_000);
          expect(m.sockets[0]?.sent).toHaveLength(13);
          yield* after(56_000);
          yield* silence(m, true);
          yield* after(3.5 * 60_000 - 56_000);
          expect(m.sockets).toHaveLength(2);
        }),
      () => Effect.as(Effect.sleep(5000), "made-up-report")
    );
  });

  test("a hub that is slow for two minutes, time and again, keeps its socket", async () => {
    const m = openedMachine();

    const slowOnce = Effect.gen(function* () {
      yield* silence(m, true);
      yield* after(2 * 60_000);
      yield* silence(m, false);
      yield* after(60_000);
    });

    await onTestClock(m, () => Effect.repeat(slowOnce, { times: 9 }));

    expect(m.sockets).toHaveLength(1);
  });

  test("a hub that answers no report, as an older one does, keeps its socket", async () => {
    const m = openedMachine();

    await onTestClock(m, () => after(60 * 60_000));

    expect(m.sockets).toHaveLength(1);
  });

  test("a socket that never answered a ping is not taken for a dead one", async () => {
    const m = makeMachine();
    saveJoinToken(m);
    m.onDial = (socket) => {
      socket.silent = true;
      socket.open();
    };

    await onTestClock(m, () => after(60 * 60_000));

    expect(m.sockets).toHaveLength(1);
  });

  test("a hub that stops answering pings but still answers reports keeps its socket", async () => {
    const m = openedMachine();

    await onTestClock(m, () =>
      Effect.gen(function* () {
        yield* after(1000);
        yield* silence(m, true);
        yield* Effect.repeat(Effect.andThen(answer(m, HEARD), after(60_000)), {
          times: 59,
        });
      })
    );

    expect(m.sockets).toHaveLength(1);
  });

  test("a hub that goes silent on every socket is dialed no more than once in three minutes", async () => {
    const m = makeMachine();
    saveJoinToken(m);
    m.onDial = (socket) => {
      socket.onSent = () => {
        socket.silent = true;
      };

      socket.open();
    };

    await onTestClock(m, () => after(60 * 60_000));

    expect(m.sockets.length).toBeGreaterThan(10);
    expect(m.sockets.length).toBeLessThanOrEqual(20);
  });

  test("a request still going when the socket drops goes to its end, and holds up no dial", async () => {
    const m = openedMachine();
    const done: string[] = [];

    await onTestClock(
      m,
      () =>
        Effect.gen(function* () {
          yield* answer(m, JSON.stringify({ id: "x", ask: "challenge" }));
          yield* asClockTick(
            Effect.sync(() => {
              m.sockets[0]?.end({ kind: "closed", code: 1006, reason: "" });
            })
          );
          yield* after(1000);
          const dialed = m.sockets.length;
          const doneThen = [...done];
          yield* after(28_000);

          expect(dialed).toBe(2);
          expect(doneThen).toEqual([]);
          expect(done).toEqual(["x"]);
          expect(m.sockets[1]?.sent).toEqual(["made-up-report"]);
        }),
      undefined,
      {
        answer: ({ id }) =>
          Effect.uninterruptible(
            Effect.sleep(28_000).pipe(
              Effect.andThen(
                Effect.sync(() => {
                  done.push(id);

                  return { id, nonce: "made-up" };
                })
              )
            )
          ),
      }
    );
  });

  test("a socket replaced by a newer one waits five minutes before it dials again, and says so once each time", async () => {
    const m = makeMachine();
    saveJoinToken(m);
    m.onDial = (socket) => {
      socket.open();
      socket.end({ kind: "closed", code: REPLACED, reason: "replaced" });
    };

    const { err } = await onTestClock(m, () =>
      Effect.gen(function* () {
        expect(m.sockets).toHaveLength(1);
        yield* after(MOST_WAIT_MS - 1000);
        expect(m.sockets).toHaveLength(1);
        yield* after(1000);
        expect(m.sockets).toHaveLength(2);
        yield* after(MOST_WAIT_MS);
        expect(m.sockets).toHaveLength(3);
      })
    );

    expect(err.split("took its place")).toHaveLength(4);
  });

  test("a join token the hub refuses is said once, and tried again only every five minutes", async () => {
    const m = makeMachine();
    saveJoinToken(m);
    m.onDial = (socket) => {
      socket.end({ kind: "refused", status: 401 });
    };

    const { err } = await onTestClock(m, () =>
      Effect.gen(function* () {
        yield* after(3 * MOST_WAIT_MS);
        expect(m.sockets).toHaveLength(4);
      })
    );

    expect(err.split("refused this machine's join token")).toHaveLength(2);
    expect(err).toContain(`--hub-url ${HUB} --join <code>`);
    expect(err).not.toContain(JOIN_TOKEN);
  });

  test("with no join token saved it dials nothing and says how to join", async () => {
    const m = makeMachine();

    const { err } = await onTestClock(m, () =>
      Effect.gen(function* () {
        yield* after(2 * MOST_WAIT_MS);
        expect(m.sockets).toEqual([]);
      })
    );

    expect(err.split("no join token")).toHaveLength(2);
  });

  test.each([
    ["another hub gave", "https://other-hub.example.com", JOIN_TOKEN],
    ["its record does not belong to", HUB, NEWER_JOIN_TOKEN],
  ])("it never sends its hub a token %s", async (_, hub, token) => {
    const m = makeMachine();
    saveJoinToken(m);
    recordTrade(m, hub, token);

    const { err } = await onTestClock(m, () => after(2 * MOST_WAIT_MS));

    expect(m.sockets).toEqual([]);
    expect(err).toContain(`--hub-url ${HUB} --join <code>`);
    expect(err).not.toContain(JOIN_TOKEN);
  });

  test("it sends its hub the token that hub gave", async () => {
    const m = makeMachine();
    saveJoinToken(m);
    recordTrade(m, HUB, JOIN_TOKEN);

    await onTestClock(m, () => after(1));

    expect(m.sockets).toHaveLength(1);
  });
});

const timedReport = (hubMs: number | null) =>
  Effect.succeed(JSON.stringify({ hubMs }));

const hubMsSent = (m: FakeMachine, socket = 0) =>
  (m.sockets[socket]?.sent ?? []).map(
    (frame) => Schema.decodeUnknownSync(HubMs)(frame).hubMs
  );

const HubMs = Schema.fromJsonString(
  Schema.Struct({ hubMs: Schema.NullOr(Schema.Number) })
);

const openedMachine = () => {
  const m = makeMachine();
  saveJoinToken(m);
  m.onDial = (socket) => {
    socket.open();
  };

  return m;
};

const answer = (m: FakeMachine, frame: string) =>
  asClockTick(
    Effect.sync(() => {
      m.sockets.at(-1)?.frame(frame);
    })
  );

const challenges = (from: number, count: number) =>
  Array.from({ length: count }, (_, i) =>
    JSON.stringify({ id: `c-${from + i}`, ask: "challenge" })
  );

const asking = (action: Do, count: number) =>
  Array.from({ length: count }, (_, i) =>
    JSON.stringify({
      id: `${action}-${i}`,
      ask: "do",
      body: JSON.stringify({ do: action }),
      key: "",
      signature: "",
    })
  );

const sends = (m: FakeMachine, frames: readonly string[]) =>
  asClockTick(
    Effect.sync(() => {
      const socket = m.sockets.at(-1);

      for (const frame of frames) {
        socket?.frame(frame);
      }
    })
  );

const statusesOn = (socket: FakeSocket | undefined) =>
  (socket === undefined ? [] : answersOn(socket)).map((up) =>
    "status" in up ? up.status : 200
  );

describe("how a machine holds up against its hub", () => {
  test("a report that cannot be made, or never ends, stops no report after it", async () => {
    const m = openedMachine();
    let made = 0;

    const { err } = await onTestClock(
      m,
      () => after(20 * 60_000),
      () =>
        Effect.suspend(() => {
          made += 1;

          if (made === 2) {
            throw new Error("a made-up reader broke");
          }

          return made === 4 ? Effect.never : Effect.succeed(`report ${made}`);
        })
    );

    expect(m.sockets).toHaveLength(1);
    expect(m.sockets[0]?.sent.slice(0, 4)).toEqual([
      "report 1",
      "report 3",
      "report 5",
      "report 6",
    ]);
    expect(err).toContain("so it tries again in a minute");
    expect(err).not.toContain("made-up reader");
  });

  test("a hub that asks more at once than a machine answers gets 503 for the rest, but for a challenge and a leave, and is served again once those end", async () => {
    const m = openedMachine();
    const go = Promise.withResolvers<null>();

    await onTestClock(
      m,
      () =>
        Effect.gen(function* () {
          yield* sends(m, asking("deploy", MOST_ANSWERS + 3));
          expect(statusesOn(m.sockets[0])).toEqual([503, 503, 503]);
          yield* sends(m, [...challenges(0, 1), ...asking("leave", 1)]);
          expect(statusesOn(m.sockets[0])).toEqual([503, 503, 503, 200, 202]);
          go.resolve(null);
          yield* Effect.promise(async () => {
            await Bun.sleep(5);
          });
          yield* sends(m, asking("deploy", 1));
        }),
      undefined,
      {
        answer: (down) =>
          Effect.promise(async () => {
            if (down.ask === "challenge") {
              return { id: down.id, nonce: "made-up" };
            }

            await (down.body.includes("leave") ? null : go.promise);

            return { id: down.id, status: 202, body: "{}" };
          }),
      }
    );

    expect(statusesOn(m.sockets[0]).filter((s) => s === 202)).toHaveLength(
      MOST_ANSWERS + 2
    );
  });

  test("a frame longer than any request, or with an id as long, is passed over, and the next is answered", async () => {
    const m = openedMachine();

    await onTestClock(m, () =>
      Effect.asVoid(
        sends(m, [
          JSON.stringify({
            id: "long",
            ask: "do",
            body: "x".repeat(MOST_DOWN_CHARS),
            key: "",
            signature: "",
          }),
          JSON.stringify({
            id: "x".repeat(MOST_ID_CHARS + 1),
            ask: "challenge",
          }),
          JSON.stringify({ id: "short", ask: "challenge" }),
        ])
      )
    );

    expect(statusesOn(m.sockets[0])).toEqual([200]);
  });

  test("a hub keeps its socket however many frames it sends in turn", async () => {
    const m = openedMachine();

    await onTestClock(m, () =>
      Effect.forEach(
        [0, 900, 1800],
        (from) => sends(m, challenges(from, 900)),
        { discard: true }
      )
    );

    expect(m.sockets).toHaveLength(1);
    expect(statusesOn(m.sockets[0])).toHaveLength(2700);
  });

  test("a hub that sends frames faster than they are read loses its socket, and is dialed again", async () => {
    const m = openedMachine();

    await onTestClock(m, () =>
      Effect.gen(function* () {
        yield* sends(
          m,
          Array.from({ length: 5000 }, () => "{}")
        );
        yield* after(1000);
      })
    );

    expect(m.sockets).toHaveLength(2);
    expect(m.sockets[0]?.closed).toBe(true);
  });
});

describe("how a spoke times the hub", () => {
  test("each report carries how long the hub took to answer the one before, and none before the first answer", async () => {
    const m = openedMachine();

    await onTestClock(
      m,
      () =>
        Effect.gen(function* () {
          yield* after(39);
          yield* answer(m, HEARD);
          yield* after(60_000 - 40);
          yield* after(119);
          yield* answer(m, HEARD);
          yield* after(60_000 - 120);
        }),
      timedReport
    );

    expect(hubMsSent(m)).toEqual([null, 40, 120]);
  });

  test("a hub that never answers leaves every report without a time, and the spoke keeps reporting", async () => {
    const m = openedMachine();

    await onTestClock(
      m,
      () =>
        Effect.gen(function* () {
          yield* after(3 * 60_000);
        }),
      timedReport
    );

    expect(hubMsSent(m)).toEqual([null, null, null, null]);
    expect(m.sockets).toHaveLength(1);
  });

  test("a report the hub does not answer keeps the time of the last it did, and an answer with none waiting changes nothing", async () => {
    const m = openedMachine();

    await onTestClock(
      m,
      () =>
        Effect.gen(function* () {
          yield* after(24);
          yield* answer(m, HEARD);
          yield* answer(m, HEARD);
          yield* after(2 * 60_000 - 26);
        }),
      timedReport
    );

    expect(hubMsSent(m)).toEqual([null, 25, 25]);
  });

  test("a report asked for while the hub still answers the one before leaves the time of that one right", async () => {
    const m = openedMachine();

    await onTestClock(
      m,
      () =>
        Effect.gen(function* () {
          yield* after(24);
          yield* answer(m, HEARD);
          yield* after(60_000 - 25 + 99);
          yield* answer(m, HEARD);
          yield* after(29);
          yield* answer(m, HEARD);
          yield* after(60_000 - 130);
        }),
      timedReport,
      { pushed: [Effect.as(Effect.sleep(60_030), { kind: "report" })] }
    );

    expect(hubMsSent(m)).toEqual([null, 25, 25, 100]);
  });

  test("a hub that takes longer than the time between two reports is timed right on each", async () => {
    const m = openedMachine();

    await onTestClock(
      m,
      () =>
        Effect.gen(function* () {
          yield* after(14_999);
          yield* answer(m, HEARD);
          yield* after(9999);
          yield* answer(m, HEARD);
          yield* after(5000);
        }),
      timedReport,
      { pushed: [Effect.as(Effect.sleep(10_000), { kind: "report" })] }
    );

    expect(hubMsSent(m)).toEqual([null, null, 15_000, 15_000]);
  });

  test("a report the hub never answered is given up on after a minute, so its answer to the next is timed right", async () => {
    const m = openedMachine();

    await onTestClock(
      m,
      () =>
        Effect.gen(function* () {
          yield* after(60_000 + 24);
          yield* answer(m, HEARD);
          yield* after(60_000 - 25);
        }),
      timedReport
    );

    expect(hubMsSent(m)).toEqual([null, null, 25]);
  });

  test("a frame that is neither the hub's answer nor a request is not taken for an answer", async () => {
    const m = openedMachine();

    await onTestClock(
      m,
      () =>
        Effect.gen(function* () {
          yield* after(9);
          yield* answer(m, '{"kind":"something-newer"}');
          yield* after(60_000 - 10);
        }),
      timedReport
    );

    expect(hubMsSent(m)).toEqual([null, null]);
  });

  test("a clock set back while the hub answers does not stop the reports, and the time is still right", async () => {
    const m = openedMachine();

    await onTestClock(
      m,
      () =>
        Effect.gen(function* () {
          yield* after(24);
          yield* TestClock.setTime(-5000);
          yield* answer(m, HEARD);
          yield* after(3 * 60_000);
        }),
      (hubMs) =>
        daemonReport({ name: "edge-7", kind: "vm", trusts: [] }, hubMs).pipe(
          Effect.provide(machineLayer(m))
        )
    );

    expect(hubMsSent(m).slice(0, 3)).toEqual([null, 25, 25]);
  });

  test("a socket dialed again starts with no time, though the one before was answered", async () => {
    const m = openedMachine();

    await onTestClock(
      m,
      () =>
        Effect.gen(function* () {
          yield* after(29);
          yield* answer(m, HEARD);
          yield* asClockTick(
            Effect.sync(() => {
              m.sockets[0]?.end({ kind: "closed", code: 1006, reason: "" });
            })
          );
          yield* after(1000);
        }),
      timedReport
    );

    expect(hubMsSent(m, 0)).toEqual([null]);
    expect(hubMsSent(m, 1)).toEqual([null]);
  });

  test("the frame the hub answers with is never read as a request", () => {
    expect(Option.isNone(Schema.decodeUnknownOption(Down)(HEARD))).toBe(true);
  });
});
