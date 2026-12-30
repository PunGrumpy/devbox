import { existsSync, mkdirSync, readFileSync, rmSync } from "node:fs";
import path from "node:path";
import { setImmediate } from "node:timers/promises";

import {
  carryWorkspace,
  HALF_GAP_MS,
  LOG_GAP_MS,
  LOOK_EVERY_MS,
  workspaceSocketIn,
  workspaceStateIn,
} from "@devbox/daemon/agent-socket.ts";
import type { Link } from "@devbox/daemon/agent-socket.ts";
import { agentWaitMs, answerer } from "@devbox/daemon/answer.ts";
import { dial, MOST_WAIT_MS, REPLACED } from "@devbox/daemon/dial.ts";
import {
  agent,
  HALF_MS,
  MOST_WAIT_MS as AGENT_MOST_WAIT_MS,
} from "@devbox/daemon/workspace.ts";
import { backupPaths } from "@devbox/machine/backup.ts";
import { Output } from "@devbox/machine/output.ts";
import {
  KEY_HEADER,
  publicKeyOf,
  SIGNATURE_HEADER,
  signRequest,
} from "@devbox/machine/signed.ts";
import { HEARD } from "@devbox/machine/wire.ts";
import { MAX_AGENT_LINE_BYTES, ToAgent } from "@devbox/machine/workspace.ts";
import { Clock, Effect, Fiber, FileSystem, Option, Schema } from "effect";
import type { Layer } from "effect";

import { cleanReader } from "../../src/clean/reader.ts";
import { newSkillsReader } from "../../src/machine/skills-here.ts";
import { t3Reader } from "../../src/machine/t3-reader.ts";
import { HELLO } from "../support/agent.ts";
import { makeMachine } from "../support/host.ts";
import type { FakeSocket } from "../support/host.ts";
import { readJson } from "../support/json.ts";
import { PASSWD, writeRoot } from "../support/proc.ts";
import { capture, daemonLayer, poll } from "../support/run.ts";
import { makeClocks } from "./clocks.ts";
import { keyFrom } from "./keys.ts";
import { hear, isFresh, newHalves, newHeard, TOLD_WITHIN_MS } from "./link.ts";
import type { Given, Halves, Heard } from "./link.ts";
import { firstBroken } from "./search.ts";
import type { Random, Search } from "./search.ts";
import { makeSocket, plugIn } from "./sockets.ts";
import type { Connection } from "./sockets.ts";

const USER = "edge";
const HUB = "https://hub.example.com";
const KEY = keyFrom(1);
const START = Date.parse("2026-12-02T10:00:00.000Z");
const MINUTE_MS = 60_000;

const TURNS_BEFORE_QUIET = 6;

const NO_FILES = FileSystem.makeNoop({});

const SEAL_KEY = '{"key":"made-up-key","sealTo":"made-up-point"}';

const LINES = [
  "a hello",
  "another protocol's hello",
  "a half",
  "a half as long as a line may be",
  "a half a byte too long",
  "a half whose frame is too long",
  "no JSON",
  "no UTF-8",
  "nothing",
  "JSON that is no line of the link",
] as const;

const ANSWERS = [
  "it",
  "it with a status that is none",
  "it twice",
  "one from before",
  "one never asked",
] as const;

const READS = ["log", "board"] as const;

type Step =
  | { readonly do: "wait"; readonly ms: number }
  | { readonly do: "set the clock"; readonly aheadMs: number }
  | { readonly do: "hub goes" }
  | { readonly do: "hub comes back" }
  | { readonly do: "hub drops the socket" }
  | { readonly do: "hub replaces the socket" }
  | { readonly do: "hub answers late"; readonly ms: number }
  | { readonly do: "hub asks"; readonly op: (typeof READS)[number] }
  | { readonly do: "agent starts" }
  | { readonly do: "agent stops" }
  | { readonly do: "other connects"; readonly lines: Lines }
  | { readonly do: "other says"; readonly lines: Lines }
  | {
      readonly do: "other answers";
      readonly what: (typeof ANSWERS)[number];
      readonly by: number;
    }
  | { readonly do: "other goes" }
  | { readonly do: "devboxd restarts"; readonly afterMs: number };

interface Lines {
  readonly say: readonly (typeof LINES)[number][];
  readonly by: number;
  readonly held: number;
}

const WAITS = [
  1,
  100,
  1000,
  4000,
  10_000,
  20_000,
  HALF_GAP_MS,
  MINUTE_MS,
  MINUTE_MS,
  3 * MINUTE_MS,
  7 * MINUTE_MS,
] as const;

const pieces = (random: Random) => random.pick([1, 3, 64, 1000, 70_000]);

const linesOf = (random: Random, first: Lines["say"]) =>
  ({
    say: [
      ...first,
      ...Array.from({ length: random.int(3) }, () =>
        random.chance(0.6) ? "a half" : random.pick(LINES)
      ),
    ],
    by: pieces(random),
    held: random.chance(0.8) ? 0 : random.pick([1, 2, 9]),
  }) satisfies Lines;

const STEPS: Readonly<Record<Step["do"], (random: Random) => Step>> = {
  wait: (random) => ({ do: "wait", ms: random.pick(WAITS) }),
  "set the clock": (random) => ({
    do: "set the clock",
    aheadMs: random.pick([-1, 1]) * random.pick([200, 40_000, 60 * MINUTE_MS]),
  }),
  "hub goes": () => ({ do: "hub goes" }),
  "hub comes back": () => ({ do: "hub comes back" }),
  "hub drops the socket": () => ({ do: "hub drops the socket" }),
  "hub replaces the socket": () => ({ do: "hub replaces the socket" }),
  "hub answers late": (random) => ({
    do: "hub answers late",
    ms: random.pick([0, 40, 3000, 15_000]),
  }),
  "hub asks": (random) => ({ do: "hub asks", op: random.pick(READS) }),
  "agent starts": () => ({ do: "agent starts" }),
  "agent stops": () => ({ do: "agent stops" }),
  "other connects": (random) => ({
    do: "other connects",
    lines: linesOf(random, random.chance(0.9) ? ["a hello"] : []),
  }),
  "other says": (random) => ({
    do: "other says",
    lines: linesOf(random, []),
  }),
  "other answers": (random) => ({
    do: "other answers",
    what: random.chance(0.6) ? "it" : random.pick(ANSWERS),
    by: pieces(random),
  }),
  "other goes": () => ({ do: "other goes" }),
  "devboxd restarts": (random) => ({
    do: "devboxd restarts",
    afterMs: random.pick([0, 0, 5000, MINUTE_MS]),
  }),
};

const KINDS = [
  "wait",
  "wait",
  "wait",
  "wait",
  "wait",
  "set the clock",
  "hub goes",
  "hub comes back",
  "hub comes back",
  "hub drops the socket",
  "hub replaces the socket",
  "hub answers late",
  "hub asks",
  "hub asks",
  "hub asks",
  "agent starts",
  "agent starts",
  "agent stops",
  "other connects",
  "other connects",
  "other says",
  "other says",
  "other answers",
  "other answers",
  "other goes",
  "devboxd restarts",
] as const satisfies readonly Step["do"][];

const Report = Schema.Struct({
  hubMs: Schema.NullOr(Schema.Number),
  missing: Schema.NullOr(Schema.String),
});

const FromDevboxd = Schema.Union([
  Report,
  Schema.Struct({ kind: Schema.Literal("workspace") }),
  Schema.Struct({ id: Schema.String, nonce: Schema.String }),
  Schema.Struct({
    id: Schema.String,
    status: Schema.Number,
    body: Schema.String,
  }),
]);

interface Held {
  readonly socket: FakeSocket;
  readonly openedAt: number;
  readonly took: { readonly at: number; readonly ms: number }[];
  reportedAt: number;
  answersAt: number;
  report: typeof Report.Type | null;
}

interface Owed {
  readonly at: number;
  readonly status: number;
  readonly body?: string;
}

interface Asked {
  readonly id: string;
  readonly on: Held;
  readonly at: number;
  readonly waitMs: number;
  readonly to: Connection | null;
  owed: Owed | null;
  readonly answers: { readonly on: Held; readonly given: Given }[];
}

const isOwed = (ask: Asked, owed: Owed, { status, body }: Given) => {
  const waitEndedToo = owed.at - ask.at === ask.waitMs;

  if (waitEndedToo && status === 504) {
    return true;
  }

  return status === owed.status && (owed.body ?? body) === body;
};

interface Due {
  readonly at: number;
  readonly least: number;
  readonly most: number;
}

const NO_HALF = { at: 0, half: -1, waited: false };

const halfLine = (n: number, length = 0) => {
  const line = JSON.stringify({
    kind: "workspace",
    workspace: { n, said: "ไทย ✓ \n", later: { deep: [1, null] }, pad: "" },
  });

  return `${line.slice(0, -3)}${"x".repeat(Math.max(length - Buffer.byteLength(line), 0))}"}}`;
};

const LINE_OF: Readonly<Record<(typeof LINES)[number], (n: number) => Buffer>> =
  {
    "a hello": () => Buffer.from(HELLO),
    "another protocol's hello": () =>
      Buffer.from(JSON.stringify({ kind: "hello", protocol: 2 })),
    "a half": (n) => Buffer.from(halfLine(n)),
    "a half as long as a line may be": (n) =>
      Buffer.from(halfLine(n, MAX_AGENT_LINE_BYTES)),
    "a half a byte too long": (n) =>
      Buffer.from(halfLine(n, MAX_AGENT_LINE_BYTES + 1)),
    "a half whose frame is too long": () =>
      Buffer.from(
        `{"kind":"workspace","workspace":{"n":[${"1e9,".repeat(8000)}1]}}`
      ),
    "no JSON": () => Buffer.from('{"kind":"workspace","workspace":'),
    "no UTF-8": (n) => {
      const line = Buffer.from(halfLine(n));
      line[line.indexOf("✓")] = 0xff;

      return line;
    },
    nothing: () => Buffer.alloc(0),
    "JSON that is no line of the link": () =>
      Buffer.from(JSON.stringify({ kind: "bye" })),
  };

interface Other {
  connection: Connection | null;
  held: Buffer;
  readonly lines: string[];
}

type Doing = {
  readonly [K in Step["do"]]: (
    step: Extract<Step, { readonly do: K }>
  ) => Promise<void> | void;
};

const play = async (steps: readonly Step[]) => {
  const machine = makeMachine({ uid: 0, systemd: true });
  const runtime = path.join(machine.base, "run", "devboxd");
  const socketFile = workspaceSocketIn(runtime);
  const stateFile = workspaceStateIn(runtime);
  writeRoot(machine, "etc/passwd", PASSWD);
  mkdirSync(runtime, { recursive: true });

  const clocks = makeClocks(START);
  const { output } = capture();
  const heard = new Map<Connection, Heard>();
  const asks: Asked[] = [];
  const saidAt = new Map<string, number>();
  let halves: Halves = newHalves();
  let newest: Connection | null = null;
  let truth: boolean | null = null;
  let truthAt = 0;
  let why: string | null = null;
  let busy = false;
  let by = 70_000;
  let n = 0;

  let devboxd: {
    readonly fiber: Fiber.Fiber<unknown, unknown>;
    readonly link: Link;
  } | null = null;

  const breaks = (what: string) => {
    why ??= what;
  };

  const answered = (id: string, owed: Omit<Owed, "at">) => {
    const ask = asks.find((each) => each.id === id);

    if (ask !== undefined) {
      ask.owed ??= { ...owed, at: clocks.steady() };
    }
  };

  const wentBy = (connection: Connection) => {
    for (const ask of asks) {
      if (ask.to === connection) {
        ask.owed ??= { status: 502, at: clocks.steady() };
      }
    }
  };

  const forwardedAs = new Map<Asked, string>();
  const bodies = new Map<Asked, string>();
  let stopping = false;

  let agentDue: Due | null = null;
  let agentTries = 0;

  let agentOn: { readonly connection: Connection; readonly at: number } | null =
    null;

  const agentLost = (lasted: number) => {
    agentTries = lasted >= HALF_MS ? 0 : agentTries;
    const wait = Math.min(AGENT_MOST_WAIT_MS, 1000 * 2 ** agentTries);
    agentTries += 1;
    agentOn = null;
    agentDue = { at: clocks.steady(), least: wait, most: wait };
  };

  const wire = makeSocket(socketFile, {
    opened: (connection) => {
      const before = newest;
      newest = connection;
      heard.set(connection, newHeard());

      if (before !== null) {
        wentBy(before);
      }
    },
    read: (connection, bytes) => {
      const known = heard.get(connection);

      if (known === undefined || known.broke !== null) {
        return;
      }

      for (const given of hear(known, halves, bytes, clocks.steady())) {
        const isStatus = given.status >= 100 && given.status <= 599;

        const ask = asks.find(
          (each) => forwardedAs.get(each) === given.id && each.to === connection
        );

        if (ask !== undefined) {
          answered(
            ask.id,
            isStatus
              ? { status: given.status, body: given.body }
              : { status: 502 }
          );
        }
      }

      if (known.broke !== null) {
        wentBy(connection);
      }
    },
    wrote: (connection, bytes) => {
      for (const line of bytes.toString().split("\n")) {
        const forwarded = Schema.decodeUnknownOption(ToAgent)(line);

        if (Option.isSome(forwarded)) {
          const ask = asks.find(
            (each) => bodies.get(each) === forwarded.value.body
          );

          heard.get(connection)?.asked.add(forwarded.value.id);

          if (ask === undefined || ask.to !== connection) {
            breaks(
              "devboxd forwarded a request the hub did not make of this agent"
            );
          } else {
            forwardedAs.set(ask, forwarded.value.id);
          }
        }
      }
    },
    closed: (connection, side) => {
      if (
        side === "taken" &&
        !stopping &&
        connection === newest &&
        heard.get(connection)?.broke === null
      ) {
        breaks("devboxd closed the connection of an agent that broke no rule");
      }
    },
  });

  const unplug = plugIn(socketFile, {
    ...wire,
    connect: (handlers) => {
      busy = true;
      const at = clocks.steady();

      if (agentDue !== null && at - agentDue.at < agentDue.least) {
        breaks("the agent dialed devboxd again too soon");
      }

      agentDue = null;

      try {
        const connection = wire.connect(handlers);
        agentOn = { connection, at };

        return connection;
      } catch (error) {
        agentLost(0);
        throw error;
      }
    },
  });

  const hub = { up: true, lateMs: 0, timers: 0 };
  let got = NO_HALF;
  let held: Held | null = null;
  let dialDue: Due | null = null;
  let dialTries = 0;

  const dialLost = (lasted: number, replaced: boolean) => {
    held = null;
    const from = lasted >= MINUTE_MS || replaced ? 0 : dialTries;

    const most = replaced
      ? MOST_WAIT_MS
      : Math.min(MOST_WAIT_MS, 1000 * 2 ** from);

    dialTries = replaced ? 0 : from + 1;
    dialDue = {
      most,
      at: clocks.steady(),
      least: replaced ? most : most / 2,
    };
  };

  const nonces = new Map<string, string>();

  const later = (ms: number, then: () => void) => {
    if (ms === 0) {
      then();

      return;
    }

    hub.timers += 1;
    clocks.at(ms, () => {
      hub.timers -= 1;
      then();
    });
  };

  const heardFrom = (on: Held, text: string) => {
    busy = true;

    if (on !== held) {
      return;
    }

    const at = clocks.steady();
    const frame = readJson(FromDevboxd, text);

    if ("hubMs" in frame) {
      const tookMs = Math.max(hub.lateMs, on.answersAt - at);
      on.answersAt = at + tookMs;

      const right =
        frame.hubMs === null
          ? on.took.every((took) => took.at === at)
          : on.took.some(({ ms }) => ms === frame.hubMs);

      if (!right) {
        breaks("a report says the hub took a time it did not take");
      }

      on.report = frame;
      on.reportedAt = at;
      later(tookMs, () => {
        if (on === held) {
          on.took.push({ at: clocks.steady(), ms: tookMs });
          on.socket.frame(HEARD);
        }
      });
    } else if ("kind" in frame) {
      const which = halves.frames.lastIndexOf(text);

      if (which === -1) {
        breaks("the hub got a half no agent sent");
      } else if (which < got.half) {
        breaks("the hub got a half older than the one before");
      } else if (got.half !== -1 && !got.waited && at - got.at < HALF_GAP_MS) {
        breaks("the hub got two halves within 30 s");
      }

      got = { at, half: which, waited: at === on.openedAt };
    } else if ("nonce" in frame) {
      nonces.set(frame.id, frame.nonce);
    } else {
      asks
        .find(({ id }) => id === frame.id)
        ?.answers.push({ on, given: frame });
    }
  };

  machine.onDial = (socket) => {
    busy = true;
    const at = clocks.steady();

    if (held !== null) {
      breaks("devboxd holds two sockets to the hub");
    }

    if (dialDue !== null && at - dialDue.at < dialDue.least) {
      breaks("devboxd dialed the hub again too soon");
    }

    dialDue = null;

    if (!hub.up) {
      dialLost(0, false);
      socket.end({ kind: "unreachable" });

      return;
    }

    const on: Held = {
      socket,
      openedAt: at,
      took: [],
      reportedAt: at,
      answersAt: at,
      report: null,
    };

    held = on;
    socket.onSent = (text) => {
      heardFrom(on, text);
    };

    socket.open();
  };

  const isOver = (connection: Connection | null) =>
    connection === null ||
    connection.taken.closed ||
    heard.get(connection)?.broke !== null;

  const truthNow = (at: number) => {
    if (newest === null || isOver(newest)) {
      return false;
    }

    return heard.get(newest)?.greeted === true ? isFresh(halves, at) : null;
  };

  const isWritten = (link: Link) =>
    existsSync(stateFile) &&
    readFileSync(stateFile, "utf-8") ===
      `${JSON.stringify(Effect.runSync(link.status))}\n`;

  const logged = (line: string) => {
    if (line.startsWith("devboxd: ") && line.includes("workspace")) {
      const at = clocks.steady();
      const before = saidAt.get(line);

      if (before !== undefined && at - before < LOG_GAP_MS) {
        breaks("devboxd logged a line about the agent twice in a minute");
      }

      saidAt.set(line, at);
    }
  };

  const checkHub = (on: Held, at: number) => {
    if (on.report === null || at - on.reportedAt > MINUTE_MS) {
      breaks("a minute went by without a report on an open socket");

      return;
    }

    if (
      truth !== null &&
      at - Math.max(truthAt, on.openedAt) >= TOLD_WITHIN_MS &&
      (on.report.missing === null) !== truth
    ) {
      breaks(
        truth
          ? "the hub hears that a workspace is missing that is there"
          : "the hub hears that a workspace is there that is missing"
      );
    }

    if (
      halves.at !== null &&
      at - halves.at >= HALF_GAP_MS &&
      halves.frames[got.half] !== halves.frames.at(-1)
    ) {
      breaks("the hub does not have the newest half");
    }
  };

  const checkAsk = (ask: Asked, at: number) => {
    if (ask.owed === null && at - ask.at >= ask.waitMs) {
      ask.owed = { at, status: 504 };
    }

    const [first, ...more] = ask.answers;

    if (more.length > 0) {
      breaks("a request was answered twice");
    }

    if (first === undefined) {
      if (ask.owed !== null && ask.on === held) {
        breaks("a request went unanswered");
      }

      return;
    }

    if (first.on !== ask.on) {
      breaks("an answer crossed to another socket");
    } else if (ask.owed === null) {
      breaks("a request was answered before anything answered it");
    } else if (!isOwed(ask, ask.owed, first.given)) {
      breaks(
        `a request that ends in ${ask.owed.status} was answered with something else`
      );
    }
  };

  const checkAgent = (at: number) => {
    if (agentOn !== null) {
      const known = heard.get(agentOn.connection);

      if (known?.broke !== null) {
        breaks("the agent broke a rule of the link");
      } else if (known.halfAt === null || at - known.halfAt > HALF_MS) {
        breaks("the agent let a minute go by without a half");
      }
    }

    if (agentDue !== null && at - agentDue.at > agentDue.most) {
      breaks("the agent stopped dialing devboxd");
    }
  };

  const check = () => {
    const at = clocks.steady();

    for (const [connection, known] of heard) {
      if (known.broke !== null && !connection.taken.closed) {
        breaks(`devboxd kept a connection after ${known.broke}`);
      }

      if (connection.taken.closed) {
        wentBy(connection);
      } else if (connection !== newest) {
        breaks("devboxd holds two connections of the agent");
      }
    }

    if (agentOn?.connection.dialed.closed === true) {
      agentLost(at - agentOn.at);
    }

    const now = devboxd === null ? null : truthNow(at);

    if (now !== truth) {
      truth = now;
      truthAt = at;
    }

    if (devboxd !== null) {
      if (held !== null) {
        checkHub(held, at);
      } else if (dialDue !== null && at - dialDue.at > dialDue.most) {
        breaks("devboxd stopped dialing the hub");
      }

      for (const ask of asks) {
        checkAsk(ask, at);
      }
    }

    checkAgent(at);
  };

  const quiet: (left: number) => Promise<void> = async (left) => {
    busy = wire.carry(by) || busy;
    const moved = busy;
    busy = false;
    await setImmediate();

    if (moved || left > 1) {
      await quiet(moved ? TURNS_BEFORE_QUIET : left - 1);
    }
  };

  const settle = async () => {
    await quiet(TURNS_BEFORE_QUIET);
    check();
  };

  const listening = Output.of({
    ...output,
    log: (line) => {
      logged(line);

      return output.log(line);
    },
  });

  const services = daemonLayer(machine, listening, { HOME: machine.home });

  const files = FileSystem.makeNoop({
    readFileString: (file, encoding) =>
      file === backupPaths(machine.home).sealKey
        ? Effect.succeed(SEAL_KEY)
        : NO_FILES.readFileString(file, encoding),
  });

  const run = <A, E>(
    program: Effect.Effect<A, E, Layer.Success<typeof services>>
  ) =>
    Effect.runFork(
      program.pipe(
        Effect.provideService(FileSystem.FileSystem, files),
        Effect.provide(services),
        Effect.provideService(Clock.Clock, clocks.clock)
      )
    );

  const start = async () => {
    const linked = Promise.withResolvers<Link>();

    const fiber = run(
      Effect.scoped(
        Effect.gen(function* () {
          const link = yield* carryWorkspace({ user: USER, runtime });
          linked.resolve(link);

          return yield* dial({
            hub: HUB,
            joinFile: "",
            token: Effect.succeedSome("made-up-join-token"),
            who: "devboxd",
            rejoin: "join again",
            pushed: [link.pushed],
            report: (hubMs) =>
              Effect.map(link.status, ({ missing }) =>
                JSON.stringify({ hubMs, missing })
              ),
            answer: answerer({
              ops: [],
              log: "",
              trust: [publicKeyOf(KEY)],
              workspace: { link, user: USER, allowed: false, hubUrl: HUB },
            }),
          });
        })
      )
    );

    return { fiber, link: await linked.promise };
  };

  let agentRuns: ReturnType<typeof run> | null = null;

  const stop = async () => {
    stopping = true;
    const running = devboxd;
    held = null;
    devboxd = null;

    if (running !== null) {
      await poll(() => (isWritten(running.link) ? true : undefined), 400, 5);
      await Effect.runPromise(Fiber.interrupt(running.fiber));
    }

    stopping = false;
    halves = newHalves();
    got = NO_HALF;
    newest = null;
    truth = null;
    dialDue = null;
    dialTries = 0;
    saidAt.clear();
    asks.length = 0;
  };

  const stopAgent = async () => {
    if (agentRuns !== null) {
      agentOn = null;
      agentDue = null;
      agentTries = 0;
      await Effect.runPromise(Fiber.interrupt(agentRuns));
      agentRuns = null;
    }
  };

  const other: Other = { connection: null, held: Buffer.alloc(0), lines: [] };

  const lineOf = (kind: (typeof LINES)[number]) => {
    n += 1;

    return Buffer.concat([LINE_OF[kind](n), Buffer.from("\n")]);
  };

  const say = (bytes: Buffer, keep: number) => {
    if (other.connection !== null) {
      const all = Buffer.concat([other.held, bytes]);
      const until = Math.max(all.length - keep, 0);
      other.held = all.subarray(until);
      wire.push(other.connection, all.subarray(0, until));
    }
  };

  const sayLines = async (lines: Lines) => {
    ({ by } = lines);
    say(Buffer.concat(lines.say.map(lineOf)), lines.held);
    await settle();
  };

  const forwardedTo = () =>
    other.lines.flatMap((line) =>
      Option.toArray(Schema.decodeUnknownOption(ToAgent)(line))
    );

  const answerIds = (what: (typeof ANSWERS)[number]) => {
    const [first] = forwardedTo();

    if (what === "one never asked") {
      return ["never"];
    }

    if (what === "one from before") {
      return ["1"];
    }

    if (first === undefined) {
      return [];
    }

    return what === "it twice" ? [first.id, first.id] : [first.id];
  };

  const endSocket = (code: number) => {
    const on = held;

    if (on !== null) {
      dialLost(clocks.steady() - on.openedAt, code === REPLACED);
      on.socket.end({ code, kind: "closed", reason: "" });
    }
  };

  const DO: Doing = {
    wait: async ({ ms }) => {
      await clocks.pass(ms, settle);
    },
    "set the clock": ({ aheadMs }) => {
      clocks.set(aheadMs);
    },
    "hub goes": () => {
      hub.up = false;
      endSocket(1006);
    },
    "hub comes back": () => {
      hub.up = true;
    },
    "hub drops the socket": () => {
      endSocket(1006);
    },
    "hub replaces the socket": () => {
      endSocket(REPLACED);
    },
    "hub answers late": ({ ms }) => {
      hub.lateMs = ms;
    },
    "hub asks": async ({ op }) => {
      const on = held;

      if (on === null) {
        return;
      }

      n += 1;
      const id = `r-${n}`;
      on.socket.frame(JSON.stringify({ id: `c-${n}`, ask: "challenge" }));
      await settle();
      const nonce = nonces.get(`c-${n}`);

      if (nonce === undefined) {
        breaks("devboxd handed out no nonce");

        return;
      }

      const { body, headers } = signRequest(
        KEY,
        new Date(clocks.wall()),
        nonce,
        op
      );

      const to =
        newest !== null &&
        !isOver(newest) &&
        heard.get(newest)?.greeted === true
          ? newest
          : null;

      const ask: Asked = {
        id,
        on,
        to,
        at: clocks.steady(),
        waitMs: agentWaitMs(op),
        owed: to === null ? { status: 409, at: clocks.steady() } : null,
        answers: [],
      };

      asks.push(ask);
      bodies.set(ask, body);
      on.socket.frame(
        JSON.stringify({
          id,
          body,
          ask: "do",
          key: headers[KEY_HEADER],
          signature: headers[SIGNATURE_HEADER],
        })
      );
    },
    "agent starts": () => {
      agentRuns ??= run(
        agent({
          socket: socketFile,
          home: machine.home,
          get devbox() {
            n += 1;

            return { version: `0.2.${n}`, commit: null };
          },
          t3: Option.none(),
          t3Port: 3773,
          t3Host: "127.0.0.1",
          skillsReader: newSkillsReader(),
          cleanReader,
          t3Reader,
        })
      );
    },
    "agent stops": stopAgent,
    "other connects": async ({ lines }) => {
      other.lines.length = 0;
      other.held = Buffer.alloc(0);
      let buffered = "";
      other.connection?.dialed.socket.end();
      other.connection = wire.connect({
        data: (_, chunk) => {
          const all = `${buffered}${chunk.toString()}`.split("\n");
          buffered = all.pop() ?? "";
          other.lines.push(...all);
        },
      });
      await sayLines(lines);
    },
    "other says": async ({ lines }) => {
      await sayLines(lines);
    },
    "other answers": ({ what, by: size }) => {
      const status = what === "it with a status that is none" ? 99 : 200;
      by = size;
      say(
        Buffer.from(
          answerIds(what)
            .map((id) => {
              n += 1;

              return `${JSON.stringify({ id, status, body: JSON.stringify({ n }) })}\n`;
            })
            .join("")
        ),
        0
      );

      if (what !== "one never asked") {
        other.lines.shift();
      }
    },
    "other goes": () => {
      other.connection?.dialed.socket.end();
      other.connection = null;
    },
    "devboxd restarts": async ({ afterMs }) => {
      await stop();
      await clocks.pass(afterMs, settle);
      devboxd = await start();
    },
  };

  const doStep = async <K extends Step["do"]>(
    step: Extract<Step, { readonly do: K }>
  ) => {
    await DO[step.do](step);
  };

  const playStep = async (step: Step) => {
    await doStep(step);
    await settle();

    return why;
  };

  const lookBack = async () => {
    if (devboxd === null) {
      return;
    }

    const { link } = devboxd;

    const written = async () =>
      (await poll(() => (isWritten(link) ? true : undefined), 400, 5)) === true;

    await clocks.pass(TOLD_WITHIN_MS, settle);

    if (await written()) {
      return;
    }

    await clocks.pass(LOOK_EVERY_MS, settle);

    if (!(await written())) {
      breaks("workspace.state says something else than the report");
    }
  };

  try {
    devboxd = await start();
    await settle();
    const broken = await firstBroken(steps, playStep);

    if (broken === null) {
      await lookBack();
    }

    await stopAgent();
    await stop();
    await quiet(TURNS_BEFORE_QUIET);

    if (clocks.asleep() > hub.timers) {
      breaks("a timer runs on after devboxd and the agent stopped");
    }

    return why;
  } finally {
    unplug();
    rmSync(machine.base, { force: true, recursive: true });
  }
};

/** The workspace's link: its agents, devboxd between them and a hub, and the clocks of all three. */
export const workspace: Search<Step> = {
  steps: (random) => {
    const alone = random.chance(0.5);

    return Array.from({ length: 6 + random.int(24) }, () => {
      const kind = random.pick(KINDS);

      return STEPS[alone && kind === "agent starts" ? "wait" : kind](random);
    });
  },
  broken: play,
};
