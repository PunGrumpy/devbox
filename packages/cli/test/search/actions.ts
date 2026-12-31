import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";

import { Http } from "@devbox/machine/http.ts";
import type { Answer } from "@devbox/machine/http.ts";
import { publicKeyOf } from "@devbox/machine/signed.ts";
import type { Machine } from "@devbox/machine/snapshot.ts";
import { Up } from "@devbox/machine/wire.ts";
import type { PlatformError } from "effect";
import {
  Clock,
  Duration,
  Effect,
  Fiber,
  FileSystem,
  Layer,
  Option,
  Result,
  Schema,
  Semaphore,
} from "effect";

import { runCli } from "../../src/cli.ts";
import { fieldsFor } from "../../src/hub/act.ts";
import { answerRequest, heard } from "../../src/hub/api.ts";
import type { Edge } from "../../src/hub/api.ts";
import { answer } from "../../src/hub/ask.ts";
import { enroll, stillJoined, take } from "../../src/hub/enroll.ts";
import type { HubRequest, Reply } from "../../src/hub/login.ts";
import { askerOf } from "../../src/hub/record.ts";
import { Calls, signerOf } from "../../src/hub/relay.ts";
import type { Later, Line } from "../../src/hub/relay.ts";
import { served } from "../../src/hub/sample.ts";
import type { Attachment } from "../../src/hub/sample.ts";
import { HubStore } from "../../src/hub/store.ts";
import { freePort } from "../../src/machine/proxy.ts";
import { SIGNED_IN, SIGNED_OUT } from "../support/callers.ts";
import { noDotfiles } from "../support/dotfiles-store.ts";
import { recordFile } from "../support/files.ts";
import { NO_GIVER } from "../support/giving.ts";
import { endRun, makeMachine, SELF } from "../support/host.ts";
import type { FakeMachine, FakeSocket } from "../support/host.ts";
import { snapshotAt } from "../support/hubs.ts";
import { memoryKv } from "../support/kv.ts";
import { nobody } from "../support/people.ts";
import { noNoticePlaces } from "../support/places.ts";
import { emptyRecord } from "../support/record.ts";
import { capture, layerFor } from "../support/run.ts";
import { NOTHING_SET } from "../support/settings.ts";
import { NO_TOKENS } from "../support/tokens.ts";
import { keyFrom } from "./keys.ts";
import { noSpace } from "./process.ts";
import { firstBroken } from "./search.ts";
import type { Random, Search } from "./search.ts";

const HUB = "https://hub.example.com";
const START = Date.parse("2026-12-02T10:00:00.000Z");
const PRIVATE = keyFrom(1);
const KEY = publicKeyOf(PRIVATE);

const SIGNER = Option.getOrThrow(
  signerOf(PRIVATE.export({ format: "pem", type: "pkcs8" }))
);

const NAMES = ["edge-7", "edge-8"] as const;
const ADDRESSES = ["100.64.0.21", "100.64.0.22"];
const REPORT_MS = 60_000;
const NO_RUN = "20261130T120030000Z-a1b2c3";

const ASKS = [
  "update",
  "update",
  "update",
  "apply",
  "install",
  "install",
  "pair",
  "log",
  "leave",
  "reboot",
] as const;

type Asks = (typeof ASKS)[number];

type Via = "http" | "socket";

type Step =
  | {
      readonly do: "press";
      readonly machine: number;
      readonly via: Via;
      readonly what: Asks;
    }
  | { readonly do: "message arrives"; readonly at: number }
  | { readonly do: "connection breaks"; readonly at: number }
  | {
      readonly do: "socket drops";
      readonly machine: number;
      /** Whether the machine has just been handed the next request sent down it. */
      readonly handed: boolean;
      /** Whether the hub hears of it before the machine dials again. */
      readonly told: boolean;
    }
  | { readonly do: "hub restarts" }
  | { readonly do: "time passes"; readonly ms: number }
  | { readonly do: "run ends"; readonly machine: number }
  | {
      readonly do: "clock is set";
      readonly machine: number;
      readonly aheadMs: number;
    }
  | {
      readonly do: "disk fills";
      readonly machine: number;
      /** How many more writes it takes. */
      readonly room: number;
    }
  | { readonly do: "disk is emptied"; readonly machine: number };

const machineOf = (random: Random) => random.int(NAMES.length);

const STEPS: Readonly<Record<Step["do"], (random: Random) => Step>> = {
  press: (random) => ({
    do: "press",
    machine: random.chance(0.7) ? 0 : 1,
    via: random.pick(["http", "socket"]),
    what: random.pick(ASKS),
  }),
  "message arrives": (random) => ({
    do: "message arrives",
    at: random.int(4),
  }),
  "connection breaks": (random) => ({
    do: "connection breaks",
    at: random.int(4),
  }),
  "socket drops": (random) => ({
    do: "socket drops",
    machine: machineOf(random),
    handed: random.chance(0.5),
    told: random.chance(0.6),
  }),
  "hub restarts": () => ({ do: "hub restarts" }),
  "time passes": (random) => ({
    do: "time passes",
    ms: random.pick([1000, 2000, 5000, 30_000]),
  }),
  "run ends": (random) => ({ do: "run ends", machine: machineOf(random) }),
  "clock is set": (random) => ({
    do: "clock is set",
    machine: machineOf(random),
    aheadMs: random.pick([0, 0, 3_600_000, -3_600_000]),
  }),
  "disk fills": (random) => ({
    do: "disk fills",
    machine: machineOf(random),
    room: random.int(8),
  }),
  "disk is emptied": (random) => ({
    do: "disk is emptied",
    machine: machineOf(random),
  }),
};

const KINDS = [
  "press",
  "press",
  "press",
  "press",
  "press",
  "message arrives",
  "message arrives",
  "message arrives",
  "message arrives",
  "message arrives",
  "message arrives",
  "message arrives",
  "message arrives",
  "message arrives",
  "message arrives",
  "connection breaks",
  "connection breaks",
  "socket drops",
  "socket drops",
  "hub restarts",
  "time passes",
  "time passes",
  "run ends",
  "run ends",
  "run ends",
  "clock is set",
  "disk fills",
  "disk is emptied",
] as const satisfies readonly Step["do"][];

interface Press {
  readonly what: Asks;
  readonly box: Box;
  signed: boolean;
  answered: boolean;
  skewed: boolean;
  hindered: boolean;
  readonly runs: string[];
  readonly links: string[];
  left: boolean;
  alreadyLeft: boolean;
  crowded: boolean;
  uninvited: boolean;
  cut: boolean;
  on: Line | null;
  reply: Reply | null;
}

interface Message {
  readonly press: Press;
  readonly signed: boolean;
  readonly line: Line | null;
  readonly hand: () => Promise<() => void>;
  readonly fail: () => void;
  readonly awaited: () => boolean;
  hear: (() => void) | null;
}

interface Sleeper {
  readonly loop: number;
  readonly ms: number;
  readonly at: number;
  readonly wake: () => void;
}

interface Timer {
  readonly at: number;
  readonly press: Press | null;
  readonly run: () => void;
}

interface Box {
  readonly name: string;
  readonly m: FakeMachine;
  readonly port: number;
  readonly sleepers: Set<Sleeper>;
  readonly steady: Set<number>;
  readonly stop: () => Promise<void>;
  readonly ended: () => boolean;
  listed: Machine | null;
  aheadMs: number;
  reportedAt: number;
  room: number | null;
}

const PATIENCE_MS = 20_000;

const until = async (ready: () => boolean, what: string) => {
  const { promise, reject, resolve } = Promise.withResolvers<null>();
  const since = performance.now();

  const look = () => {
    if (ready()) {
      resolve(null);
    } else if (performance.now() - since > PATIENCE_MS) {
      reject(new Error(`waited too long for ${what}`));
    } else {
      setImmediate(look);
    }
  };

  look();
  await promise;
};

const TURNS_TO_HEAR = 5;
const TURNS_TO_RELEASE = 200;

const turnsPass: (turns: number) => Promise<void> = async (turns) => {
  if (turns > 0) {
    const { promise, resolve } = Promise.withResolvers<null>();
    setImmediate(resolve, null);
    await promise;
    await turnsPass(turns - 1);
  }
};

const loopsOf = (sleepers: Iterable<Sleeper>) =>
  new Set([...sleepers].map(({ loop }) => loop));

const awaitsFirstReport = (
  { sleepers }: Pick<Box, "sleepers">,
  before: ReadonlySet<Sleeper>
) => {
  const older = loopsOf(before);

  return [...sleepers].some(
    ({ loop, ms }) => ms === REPORT_MS && !older.has(loop)
  );
};

const sleepAgain = (
  { sleepers }: Pick<Box, "sleepers">,
  woken: Iterable<Sleeper>
) => loopsOf(woken).isSubsetOf(loopsOf(sleepers));

const waitsToDial = (
  { sleepers, steady }: Pick<Box, "sleepers" | "steady">,
  before: ReadonlySet<Sleeper>
) =>
  [...sleepers].some(
    (sleeper) => !steady.has(sleeper.loop) && !before.has(sleeper)
  );

const dialsAgain = (
  box: Pick<Box, "sleepers" | "steady">,
  woken: ReadonlySet<Sleeper>
) => {
  const loops = loopsOf(woken);

  return [...box.sleepers].some(
    ({ loop }) => loops.has(loop) && !box.steady.has(loop)
  );
};

const LOOPS_AT_START = 2;

const hasStarted = ({ sleepers }: Pick<Box, "sleepers">) =>
  loopsOf([...sleepers].filter(({ ms }) => ms === REPORT_MS)).size ===
  LOOPS_AT_START;

const nanos = (ms: number) => BigInt(ms) * 1_000_000n;

const clockOf = (box: Pick<Box, "aheadMs" | "sleepers">, now: () => number) => {
  const wall = () => now() + box.aheadMs;

  return {
    currentTimeMillisUnsafe: wall,
    currentTimeMillis: Effect.sync(wall),
    currentTimeNanosUnsafe: () => nanos(wall()),
    currentTimeNanos: Effect.sync(() => nanos(wall())),
    monotonicTimeNanosUnsafe: () => nanos(now()),
    monotonicTimeNanos: Effect.sync(() => nanos(now())),
    sleep: (duration) =>
      Effect.withFiber(({ id }) =>
        Effect.callback<null>((resume) => {
          const ms = Duration.toMillis(duration);

          const sleeper: Sleeper = {
            ms,
            loop: id,
            at: now() + ms,
            wake: () => {
              box.sleepers.delete(sleeper);
              resume(Effect.succeed(null));
            },
          };

          box.sleepers.add(sleeper);

          return Effect.sync(() => {
            box.sleepers.delete(sleeper);
          });
        })
      ).pipe(Effect.asVoid),
  } satisfies Clock.Clock;
};

const writingTo =
  (box: Pick<Box, "room">) =>
  <A, R>(
    method: string,
    file: string,
    effect: Effect.Effect<A, PlatformError.PlatformError, R>
  ) =>
    Effect.suspend(() => {
      if (box.room === 0) {
        return Effect.fail(noSpace(method, file));
      }

      box.room = box.room === null ? null : box.room - 1;

      return effect;
    });

const diskOf = (box: Pick<Box, "room">) =>
  Layer.effect(
    FileSystem.FileSystem,
    Effect.map(FileSystem.FileSystem, (fs) => {
      const writing = writingTo(box);

      return {
        ...fs,
        makeDirectory: (file, options) =>
          writing("makeDirectory", file, fs.makeDirectory(file, options)),
        writeFileString: (file, text, options) =>
          writing(
            "writeFileString",
            file,
            fs.writeFileString(file, text, options)
          ),
        rename: (from, to) => writing("rename", to, fs.rename(from, to)),
      } satisfies FileSystem.FileSystem;
    })
  );

const setUp = (m: FakeMachine, name: string, token: string) => {
  const dir = path.dirname(recordFile(m));
  mkdirSync(dir, { recursive: true });
  writeFileSync(path.join(dir, "hub-join"), token, { mode: 0o600 });
  writeFileSync(
    recordFile(m),
    JSON.stringify({
      name,
      port: 3773,
      data: m.home,
      baseDir: path.join(m.home, ".t3"),
      t3: path.join(m.home, ".local", "bin", "t3"),
      up: ["--spoke", `--trust=${KEY}`, "--hub-url", HUB],
    })
  );
};

const trustsHub = ({ m }: Box) =>
  readFileSync(recordFile(m), "utf-8").includes(KEY);

const goingOn = ({ m }: Box) => m.processes.length > 0;

const idIn = (exit = "") => path.basename(exit).replace(/\.exit$/u, "");

const lineOf = (name: string, run: string) => `${name} printed this in ${run}`;

const boxOf = async (name: string, token: string, now: () => number) => {
  const m = makeMachine();
  const port = await Effect.runPromise(freePort);
  let links = 0;

  m.respond = (argv) => {
    if (argv[SELF.length] !== "pair") {
      return;
    }

    links += 1;

    return {
      code: 0,
      stderr: "",
      stdout: JSON.stringify({
        url: `http://${name}.example.com:3773`,
        token: `made-up-pairing-token-${links}`,
      }),
    };
  };

  setUp(m, name, token);

  const state: Pick<
    Box,
    "aheadMs" | "listed" | "reportedAt" | "room" | "sleepers" | "steady"
  > = {
    aheadMs: 0,
    reportedAt: 0,
    room: null,
    listed: null,
    sleepers: new Set(),
    steady: new Set(),
  };

  const args = [
    "spoke",
    "--port",
    String(port),
    `--trust=${KEY}`,
    "--hub-url",
    HUB,
  ];

  const fiber = Effect.runFork(
    runCli(args).pipe(
      Effect.provide(
        diskOf(state).pipe(
          Layer.provideMerge(
            layerFor({ HOME: m.home }, capture().output, { machine: m })
          )
        )
      ),
      Effect.provideService(Clock.Clock, clockOf(state, now))
    )
  );

  let over = false;
  fiber.addObserver(() => {
    over = true;
  });

  return Object.assign(state, {
    m,
    name,
    port,
    ended: () => over,
    stop: async () => {
      await Effect.runPromise(Fiber.interrupt(fiber));
      rmSync(m.base, { recursive: true, force: true });
    },
  }) satisfies Box;
};

const Said = Schema.fromJsonString(
  Schema.Struct({
    error: Schema.optionalKey(Schema.String),
    run: Schema.optionalKey(Schema.NullOr(Schema.String)),
    url: Schema.optionalKey(Schema.String),
    lines: Schema.optionalKey(Schema.Array(Schema.String)),
  })
);

const NOTHING_SAID: typeof Said.Type = {};

const ChallengeOrDo = Schema.fromJsonString(
  Schema.Struct({ id: Schema.String, ask: Schema.String })
);

const upOf = Schema.decodeUnknownOption(Schema.fromJsonString(Up));

const READS = new Set<Asks>(["pair", "log"]);

const wrongTaken = (press: Press, said: typeof Said.Type) => {
  const { box, links, runs, what } = press;

  if (what === "pair") {
    return said.url ===
      `http://${box.name}.example.com:3773/pair#token=${links[0]}`
      ? null
      : "a page got a pairing link that was not made for it";
  }

  if (what === "log") {
    return said.lines?.every((line) => line.startsWith(`${box.name} `)) === true
      ? null
      : "a page got the log of another machine";
  }

  if (what === "leave") {
    return trustsHub(box) ? "a machine that left still trusts the hub" : null;
  }

  return runs.length === 1 && said.run === runs[0]
    ? null
    : `the page was told of a run that its ${what} did not start`;
};

const wrongRefused = (press: Press, text: string) => {
  const {
    alreadyLeft,
    answered,
    box,
    hindered,
    left,
    runs,
    signed,
    skewed,
    what,
  } = press;

  const unsure = /\bmay\b/u.test(text);

  if (NAMES.some((name) => name !== box.name && text.includes(name))) {
    return "a refusal names another machine";
  }

  if (!signed) {
    return unsure
      ? "a request that was never sent is said to have maybe run"
      : null;
  }

  if (!answered) {
    return unsure || READS.has(what)
      ? null
      : `a page that heard no answer to its ${what} is not told that it may have run`;
  }

  if (runs.length > 0 || left) {
    return `a page is told that its ${what} failed, and it ran`;
  }

  if (alreadyLeft && what === "leave") {
    return "a page is told that a machine that had left did not leave";
  }

  if (skewed && !hindered) {
    return text.includes("clock")
      ? null
      : "a machine whose clock is wrong refuses without that reason";
  }

  return hindered || what === "reboot" || what === "log"
    ? null
    : `a ${what} that nothing stood in the way of was refused`;
};

const wrongReply = (press: Press) => {
  const { reply } = press;

  if (reply === null || press.cut) {
    return null;
  }

  const said = Option.getOrElse(
    Schema.decodeUnknownOption(Said)(reply.body),
    () => NOTHING_SAID
  );

  return reply.status < 300
    ? wrongTaken(press, said)
    : wrongRefused(press, said.error ?? "");
};

const pathFor = (press: Press, lastRun: string) => {
  const last = press.what === "log" ? `log?run=${lastRun}&from=0` : press.what;

  return `/api/machines/${press.box.name}/${last}`;
};

const CHOSEN = { agents: [], apps: [], tools: [] };

const bodyFor = (what: Asks) => {
  if (what === "apply") {
    return JSON.stringify(CHOSEN);
  }

  return what === "install"
    ? JSON.stringify({
        ...CHOSEN,
        name: "edge-9",
        user: "dev",
        host: "edge-9.example.com",
        port: 22,
        jump: null,
      })
    : "";
};

const noHttp = Layer.succeed(Http, {
  request: () => Effect.succeed(Option.none()),
  fetchText: () => Effect.succeed(Option.none()),
  post: () => Effect.succeed(Option.none()),
  dial: () => Effect.die("this hub dials nothing"),
});

interface Open {
  readonly line: Line;
  readonly socket: FakeSocket;
  attachment: Attachment;
}

const world = async () => {
  const kv = memoryKv();
  const messages: Message[] = [];
  const presses: Press[] = [];
  const timers = new Set<Timer>();
  const open = new Map<string, Open>();
  const live = new Map<string, FakeSocket>();
  const boxes: Box[] = [];
  const ups = new Map<string, string>();
  let now = START;
  let acting: Press | null = null;
  let sends = 0;
  let accepted = 0;
  let reports = 0;

  const later: Later = (run, ms) => {
    const timer: Timer = { run, at: now + ms, press: acting };
    timers.add(timer);

    return () => {
      timers.delete(timer);
    };
  };

  const send = (message: Message) => {
    sends += 1;
    message.press.signed ||= message.signed;
    messages.push(message);
  };

  const remove = (gone: (message: Message) => boolean) => {
    const kept = messages.filter((message) => !gone(message));
    messages.splice(0, messages.length, ...kept);
  };

  let calls = new Calls(later);

  const edge: Edge = {
    kv,
    get calls() {
      return calls;
    },
    signer: SIGNER,
    sealer: Option.none(),
    tokens: NO_TOKENS,
    settings: NOTHING_SET,
    attachments: () =>
      stillJoined(
        kv,
        [...open.values()].map(({ attachment }) => attachment)
      ),
    listSkills: () => Effect.void,
    linesOf: (name) => {
      const held = open.get(name);

      return held === undefined ? [] : [held.line];
    },
    close: (name) => {
      hangUp(name, 1000);
    },
    atomically: (write) => write(),
    give: NO_GIVER,
    tunnels: Semaphore.makeUnsafe(1),
    record: emptyRecord(),
    people: nobody(),
    github: Option.none(),
    noticePlaces: noNoticePlaces(),
    dotfiles: noDotfiles(),
    now: () => now,
  };

  const hangUp = (name: string, code: number) => {
    const held = open.get(name);

    if (held === undefined) {
      return;
    }

    calls.drop(held.line);
    open.delete(name);
    remove(({ line }) => line === held.line);
    held.socket.end({ code, kind: "closed", reason: "" });

    if (live.get(name) === held.socket) {
      live.delete(name);
    }
  };

  const hears = (name: string, line: Line, text: string) => {
    const held = open.get(name);

    if (held?.line !== line) {
      return;
    }

    const meant = heard(held.attachment, text, now);

    if (meant.kind === "report") {
      held.attachment = meant.attachment;
      held.socket.frame(meant.reply);
    } else if (meant.kind === "answer") {
      calls.answer(line, meant.answer);
    } else if (meant.kind === "refused") {
      hangUp(name, meant.code);
    }
  };

  const sentDown = (box: Box, socket: FakeSocket, line: Line, text: string) => {
    const press = acting;

    if (press === null) {
      throw new Error("the hub asked a machine for no one");
    }

    press.on = line;

    const { id, ask } = Schema.decodeUnknownSync(ChallengeOrDo)(text);

    if (live.get(box.name) !== socket) {
      sends += 1;
      press.signed ||= ask === "do";

      return;
    }

    send({
      line,
      press,
      signed: ask === "do",
      hear: null,
      awaited: () => press.reply === null && !press.cut,
      fail: () => {
        hangUp(box.name, 1006);
      },
      hand: async () => {
        socket.frame(text);
        await until(() => ups.has(id), "a spoke to answer");
        const up = ups.get(id) ?? "";

        return () => {
          hears(box.name, line, up);
        };
      },
    });
  };

  const ask = async (
    request: Pick<HubRequest, "method" | "url" | "headers" | "body">,
    caller: HubRequest["caller"]
  ) =>
    await Effect.runPromise(
      answerRequest({ ...request, caller }, edge).pipe(Effect.provide(noHttp))
    );

  const dialed = async (box: Box, socket: FakeSocket) => {
    const answered = await ask(
      {
        method: "GET",
        url: "/api/spoke",
        body: "",
        headers: { ...socket.headers, upgrade: "websocket" },
      },
      SIGNED_OUT
    );

    if (!("accept" in answered)) {
      socket.end({ kind: "refused", status: answered.status });

      return;
    }

    hangUp(box.name, 4000);

    const line: Line = {
      send: (text) => {
        sentDown(box, socket, line, text);
      },
    };

    open.set(box.name, {
      line,
      socket,
      attachment: { name: box.name, latest: null },
    });
    live.set(box.name, socket);

    socket.onSent = (text) => {
      const up = upOf(text);

      if (Option.isSome(up)) {
        ups.set(up.value.id, text);
      } else {
        hears(box.name, line, text);
        reports += 1;
        box.reportedAt = now;
      }
    };

    accepted += 1;
    socket.open();
  };

  const hiredHttp = (press: Press) => {
    const asking = (
      url: string,
      init: RequestInit,
      timeoutMs: number,
      signed: boolean
    ) =>
      press.cut
        ? Effect.never
        : Effect.callback<Option.Option<Answer>>((resume) => {
            const { hostname, pathname } = new URL(url);

            const at = ADDRESSES.indexOf(hostname);
            const box = boxes[at === -1 ? 0 : at] ?? press.box;

            let done = false;

            const ends = (answered: Option.Option<Answer>) => {
              done = true;
              cancel();
              resume(Effect.succeed(answered));
            };

            const cancel = later(() => {
              ends(Option.none());
            }, timeoutMs);

            send({
              press,
              signed,
              line: null,
              hear: null,
              awaited: () => !done && !press.cut,
              fail: () => {
                ends(Option.none());
              },
              hand: async () => {
                const response = await fetch(
                  `http://127.0.0.1:${box.port}${pathname}`,
                  init
                );

                const answered = {
                  status: response.status,
                  body: await response.text(),
                } satisfies Answer;

                return () => {
                  ends(Option.some(answered));
                };
              },
            });
          });

    return Layer.succeed(Http, {
      request: () => Effect.succeed(Option.none()),
      dial: () => Effect.die("this hub dials nothing"),
      fetchText: (url, timeoutMs) =>
        Effect.map(
          asking(url, {}, timeoutMs, false),
          Option.flatMap(({ status, body }) =>
            status === 200 ? Option.some({ body, ms: 1 }) : Option.none()
          )
        ),
      post: (url, { body, contentType, headers = {} }, timeoutMs) =>
        asking(
          url,
          {
            body,
            method: "POST",
            headers: { ...headers, "content-type": contentType },
          },
          timeoutMs,
          true
        ),
    });
  };

  const overHttp = async (
    press: Press,
    request: Pick<HubRequest, "body" | "caller" | "url">
  ) => {
    const { listed } = press.box;

    if (listed === null) {
      throw new Error("the hub on a machine does not list this one");
    }

    const fields = fieldsFor(press.what, request, listed);

    if (Result.isFailure(fields)) {
      throw new Error("the hub on a machine cannot ask this");
    }

    return await Effect.runPromise(
      answer(
        { ask: press.what, machine: listed, fields: fields.success },
        {
          secrets: SIGNER,
          skillLists: memoryKv(),
          listSkills: () => Effect.void,
          spokePort: 3782,
          t3Port: 3773,
          give: edge.give,
          atomically: edge.atomically,
          tunnels: edge.tunnels,
          record: edge.record,
          people: edge.people,
          github: edge.github,
          noticePlaces: edge.noticePlaces,
          dotfiles: edge.dotfiles,
          agentTokens: edge.tokens,
          by: askerOf(SIGNED_IN),
          machines: snapshotAt(now).machines.flatMap((machine) =>
            NAMES.map((name) => ({ ...machine, name }))
          ),
        }
      ).pipe(
        Effect.provide(hiredHttp(press)),
        Effect.provide(HubStore.inKv(kv, Option.none())),
        Effect.provideService(
          Clock.Clock,
          clockOf({ aheadMs: 0, sleepers: new Set() }, () => now)
        )
      )
    );
  };

  const overSocket = async (
    request: Pick<HubRequest, "method" | "url" | "headers" | "body">
  ) => {
    const answered = await ask(request, SIGNED_IN);

    if ("accept" in answered) {
      throw new Error("a page's request opened a socket");
    }

    return answered;
  };

  const settledOrSent = async (press: Press, act: () => void) => {
    const before = sends;
    acting = press;
    act();
    await until(
      () => press.reply !== null || press.cut || sends > before,
      "a hub to go on"
    );
    acting = null;
  };

  const wrong = () => {
    const twice = presses.find(({ runs }) => runs.length > 1);

    if (twice !== undefined) {
      return `one ${twice.what} started two runs`;
    }

    const crowding = presses.find(({ crowded }) => crowded);

    if (crowding !== undefined) {
      return `${crowding.what} started a run while another went`;
    }

    if (presses.some(({ uninvited }) => uninvited)) {
      return "a machine started a run for a hub it had left";
    }

    if ([...timers].some(({ press }) => (press?.reply ?? null) !== null)) {
      return "a hub still waits for a machine after it answered the page";
    }

    return presses.map(wrongReply).find((why) => why !== null) ?? null;
  };

  const pressing = async (box: Box, via: Via, what: Asks) => {
    const press: Press = {
      box,
      what,
      signed: false,
      answered: false,
      skewed: false,
      hindered: false,
      runs: [],
      links: [],
      left: false,
      alreadyLeft: false,
      crowded: false,
      uninvited: false,
      cut: false,
      on: null,
      reply: null,
    };

    presses.push(press);

    const request = {
      method: what === "log" ? "GET" : "POST",
      url: pathFor(press, idIn(box.m.detached.at(-1)?.exit ?? NO_RUN)),
      body: bodyFor(what),
      caller: SIGNED_IN,
      headers: {},
    };

    await settledOrSent(press, () => {
      const replying =
        via === "http" ? overHttp(press, request) : overSocket(request);

      void (async () => {
        const reply = await replying;

        if (!press.cut) {
          press.reply = reply;
        }
      })();
    });

    return press;
  };

  const watching = async (press: Press, act: () => Promise<void>) => {
    const { box } = press;
    const before = box.m.detached.length;
    const trusted = trustsHub(box);
    press.skewed = box.aheadMs !== 0;
    const busy = goingOn(box);
    press.alreadyLeft = !trusted;
    press.hindered = busy || box.room !== null || !trusted;
    await act();

    for (const { exit, log } of box.m.detached.slice(before)) {
      const run = idIn(exit);
      press.runs.push(run);
      writeFileSync(log, `${lineOf(box.name, run)}\n`);
    }

    const ran = box.m.detached.length > before;
    press.crowded ||= busy && ran;
    press.uninvited ||= !trusted && ran;
    press.left ||= trusted && !trustsHub(box);
  };

  const handOver = async (message: Message) => {
    const { hand, press, signed } = message;

    if (!signed) {
      message.hear = await hand();

      return;
    }

    await watching(press, async () => {
      message.hear = await hand();
    });

    const link = linkOf(press.box);

    if (press.what === "pair" && link !== undefined) {
      press.links.push(link);
    }
  };

  const linkOf = ({ m }: Box) => {
    const made = m.calls.filter((argv) => argv[SELF.length] === "pair").length;

    return made === 0 ? undefined : `made-up-pairing-token-${made}`;
  };

  const arrives = async (message: Message | undefined) => {
    if (message === undefined) {
      return null;
    }

    const { awaited, hear, press, signed } = message;

    if (hear === null) {
      await handOver(message);

      return wrong();
    }

    remove((each) => each === message);

    if (awaited()) {
      press.answered ||= signed;
      await settledOrSent(press, hear);
    }

    return wrong();
  };

  const waiting = () =>
    presses.filter(({ cut, reply }) => !cut && reply === null);

  const released: (
    asked: readonly Press[],
    turns?: number
  ) => Promise<string | null> = async (asked, turns = TURNS_TO_RELEASE) => {
    if (asked.every(({ cut, reply }) => cut || reply !== null)) {
      return null;
    }

    if (turns === 0) {
      return "a page still waits for a machine whose socket is gone";
    }

    await turnsPass(1);

    return await released(asked, turns - 1);
  };

  const over = (line: Line | undefined) =>
    line === undefined ? [] : waiting().filter(({ on }) => on === line);

  const breaks = async (message: Message | undefined) => {
    if (message === undefined) {
      return null;
    }

    if (message.line === null) {
      remove((each) => each === message);

      if (message.awaited()) {
        await settledOrSent(message.press, message.fail);
      }

      return wrong();
    }

    return await drops(message.press.box, false, true);
  };

  const drops = async (box: Box, handed: boolean, told: boolean) => {
    const socket = live.get(box.name);
    const held = open.get(box.name);

    if (socket === undefined) {
      return null;
    }

    const end = () => {
      live.delete(box.name);
      socket.end({ code: 1006, kind: "closed", reason: "" });
    };

    const asleep = new Set(box.sleepers);

    const next = handed
      ? messages.find(
          ({ hear, line, signed }) =>
            hear === null && signed && line === held?.line
        )
      : undefined;

    const gone = async () => {
      const through = next?.hand();
      end();
      await until(
        () => waitsToDial(box, asleep),
        "a spoke to let go of its socket"
      );
      await through;
    };

    const asked = over(held?.line);

    await (next === undefined ? gone() : watching(next.press, gone));

    remove(({ line }) => line !== null && line === held?.line);

    if (told && held !== undefined) {
      hangUp(box.name, 1006);

      return (await released(asked)) ?? wrong();
    }

    return wrong();
  };

  const connects = async (box: Box) => {
    if (live.has(box.name)) {
      return;
    }

    const before = { accepted, reports };
    const asleep = new Set(box.sleepers);

    for (const { wake } of asleep) {
      wake();
    }

    await until(
      () => accepted > before.accepted || dialsAgain(box, asleep),
      "a spoke to dial"
    );

    if (accepted > before.accepted) {
      await until(
        () => reports > before.reports && awaitsFirstReport(box, asleep),
        "a first report"
      );
      await turnsPass(TURNS_TO_HEAR);
    }
  };

  const reportsDue = async (box: Box) => {
    const due = [...box.sleepers].filter(
      ({ at, ms }) => ms === REPORT_MS && at <= now
    );

    if (!live.has(box.name) || due.length === 0) {
      return;
    }

    for (const { wake } of due) {
      wake();
    }

    await until(
      () => now - box.reportedAt < REPORT_MS && sleepAgain(box, due),
      "a report that is due"
    );
    await turnsPass(TURNS_TO_HEAR);
  };

  const firesDue: () => Promise<void> = async () => {
    const [timer] = [...timers]
      .filter(({ at }) => at <= now)
      .toSorted((one, other) => one.at - other.at);

    if (timer === undefined) {
      return;
    }

    timers.delete(timer);

    if (timer.press === null) {
      timer.run();
    } else {
      await settledOrSent(timer.press, timer.run);
    }

    await firesDue();
  };

  const passes = async (ms: number) => {
    now += ms;
    await firesDue();

    return (
      (await firstBroken(boxes, async (box) => {
        const asked = live.has(box.name) ? [] : over(open.get(box.name)?.line);
        await connects(box);
        await reportsDue(box);

        return await released(asked);
      })) ?? wrong()
    );
  };

  const restarts = () => {
    for (const press of waiting()) {
      press.cut = true;
    }

    timers.clear();
    calls = new Calls(later);
  };

  const starts: (name: string, token: string) => Promise<Box> = async (
    name,
    token
  ) => {
    const before = reports;
    const box = await boxOf(name, token, () => now);

    box.m.onDial = (socket) => {
      void dialed(box, socket);
    };

    await until(
      () =>
        box.ended() || (live.has(name) && reports > before && hasStarted(box)),
      "a spoke to start"
    );

    if (!box.ended()) {
      return box;
    }

    await box.stop();

    return await starts(name, token);
  };

  const joins = async (name: string, at: number) => {
    const { code } = enroll(kv, name, now);
    const { token } = Option.getOrThrow(take(kv, code, now));
    const box = await starts(name, token);
    boxes.push(box);
    await turnsPass(TURNS_TO_HEAR);

    for (const loop of loopsOf(box.sleepers)) {
      box.steady.add(loop);
    }

    const seen = served(kv, edge.attachments(), now, SIGNER).machines.find(
      (machine) => machine.name === name
    );

    if (seen === undefined) {
      throw new Error("the hub does not list a machine that reports");
    }

    box.listed = {
      ...seen,
      here: at === 0,
      tailscale: {
        ip: ADDRESSES[at] ?? "",
        dns: `${name}.example.com`,
        online: true,
        os: "linux",
        lastSeen: null,
      },
    };

    return null;
  };

  const runEnds = (box: Box) => {
    if (goingOn(box)) {
      endRun(box.m, 0);
    }
  };

  const settles: () => Promise<string | null> = async () => {
    const [message] = messages;

    if (message !== undefined) {
      return (await arrives(message)) ?? (await settles());
    }

    if (timers.size > 0) {
      return (await passes(REPORT_MS)) ?? (await settles());
    }

    return waiting().length > 0 ? "a page waits for a reply for ever" : null;
  };

  const takesUpdate = async (box: Box) => {
    runEnds(box);
    box.aheadMs = 0;
    box.room = null;

    if (!trustsHub(box)) {
      return null;
    }

    const press = await pressing(box, "http", "update");
    const why = await settles();

    if (why !== null) {
      return why;
    }

    return press.reply?.status === 202
      ? null
      : "a machine that nothing goes on at refuses an update";
  };

  const play = async (step: Step) => {
    const box = "machine" in step ? boxes[step.machine] : boxes[0];

    if (box === undefined) {
      return null;
    }

    switch (step.do) {
      case "press": {
        await pressing(box, step.via, step.what);

        return wrong();
      }

      case "message arrives": {
        return await arrives(messages[step.at]);
      }

      case "connection breaks": {
        return await breaks(messages[step.at]);
      }

      case "socket drops": {
        return await drops(box, step.handed, step.told);
      }

      case "hub restarts": {
        restarts();
        break;
      }

      case "time passes": {
        return await passes(step.ms);
      }

      case "run ends": {
        runEnds(box);
        break;
      }

      case "clock is set": {
        box.aheadMs = step.aheadMs;
        break;
      }

      case "disk fills": {
        box.room = step.room;
        break;
      }

      case "disk is emptied": {
        box.room = null;
        break;
      }

      default: {
        break;
      }
    }

    return null;
  };

  await firstBroken([0, 1], async (at) => await joins(NAMES[at] ?? "", at));

  return {
    play,
    ends: async () =>
      (await settles()) ?? (await firstBroken(boxes, takesUpdate)),
    stop: async () => {
      await Promise.all(
        boxes.map(async (box) => {
          await box.stop();
        })
      );
    },
  };
};

/**
 * Two machines and two hubs that hold the same key: one the machines dial, one that asks them over
 * HTTP. Each request and each answer is held until a step moves it, so an answer may come late, on a
 * socket that is gone, or never. However they are mixed, a page's answer is its own machine's and
 * its own run's, one press starts one run at most, each press gets a reply, no reply says that
 * something failed when it ran, and one that cannot know says so.
 */
export const actions: Search<Step> = {
  steps: (random) =>
    Array.from({ length: 6 + random.int(30) }, () =>
      STEPS[random.pick(KINDS)](random)
    ),
  broken: async (steps) => {
    const { ends, play, stop } = await world();

    try {
      return (await firstBroken(steps, play)) ?? (await ends());
    } finally {
      await stop();
    }
  },
};
