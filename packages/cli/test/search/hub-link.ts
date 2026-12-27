import { rmSync } from "node:fs";
import path from "node:path";

import { actionLogFile } from "@devbox/daemon/action-log.ts";
import { answerer } from "@devbox/daemon/answer.ts";
import { dial, MOST_WAIT_MS, REPLACED } from "@devbox/daemon/dial.ts";
import { Http } from "@devbox/machine/http.ts";
import type { Ended, Listener } from "@devbox/machine/http.ts";
import {
  KEY_HEADER,
  publicKeyOf,
  SIGNATURE_HEADER,
  signRequest,
  WINDOW_MS,
} from "@devbox/machine/signed.ts";
import { Down, HEARD, Up } from "@devbox/machine/wire.ts";
import { Clock, Effect, Fiber, Layer, Option, Schema } from "effect";

import { makeMachine } from "../support/host.ts";
import { capture, daemonLayer } from "../support/run.ts";
import { makeClocks } from "./clocks.ts";
import { keyFrom } from "./keys.ts";
import { firstBroken } from "./search.ts";
import type { Random, Search } from "./search.ts";

const HUB = "https://hub.example.com";
const START = Date.parse("2026-12-02T10:00:00.000Z");
const KEY = keyFrom(1);
const MINUTE = 60_000;
const TURNS_BEFORE_QUIET = 4;
const OPEN_MS = 15_000;

/** What a dial of the hub comes to. One that hangs is given up on by the socket itself. */
const HUB_IS = [
  "up",
  "up",
  "up",
  "gone",
  "hanging",
  "starting",
  "refusing",
] as const;

type HubIs = (typeof HUB_IS)[number];

/** What becomes of a frame on its way to the machine. One that is held comes when it is let go. */
const FATES = [
  "comes",
  "comes",
  "comes",
  "is lost",
  "comes twice",
  "is held",
] as const;

type Fate = (typeof FATES)[number];

const CODES = [1000, 1001, 1006, 1012, REPLACED] as const;

type Step =
  | { readonly do: "hub is"; readonly now: HubIs }
  | { readonly do: "hub restarts"; readonly for: number }
  | { readonly do: "socket drops"; readonly code: number }
  | { readonly do: "socket freezes" }
  | { readonly do: "flaps"; readonly times: number; readonly lasting: number }
  | { readonly do: "challenge"; readonly fate: Fate }
  | { readonly do: "sign"; readonly fate: Fate }
  | { readonly do: "send again"; readonly back: number }
  | { readonly do: "held ones come"; readonly backwards: boolean }
  | { readonly do: "noise"; readonly frame: string }
  | { readonly do: "clock is set"; readonly ms: number }
  | { readonly do: "reports take"; readonly ms: number }
  | { readonly do: "devboxd restarts" }
  | { readonly do: "time goes by"; readonly ms: number };

const NOISE = [
  HEARD,
  "",
  "{",
  "null",
  "[]",
  '{"id":"x"}',
  '{"id":"x","ask":"do"}',
  '{"id":"x","ask":"do","body":"{}","key":"x","signature":"x"}',
  '{"id":"x","ask":"run","argv":["id"]}',
] as const;

const TIMES = [1, 900, 5000, 30_000, MINUTE, 90_000, 5 * MINUTE] as const;

const STEPS: Readonly<Record<Step["do"], (random: Random) => Step>> = {
  "hub is": (random) => ({ do: "hub is", now: random.pick(HUB_IS) }),
  "hub restarts": (random) => ({
    do: "hub restarts",
    for: random.pick(TIMES),
  }),
  "socket drops": (random) => ({
    do: "socket drops",
    code: random.pick(CODES),
  }),
  "socket freezes": () => ({ do: "socket freezes" }),
  flaps: (random) => ({
    do: "flaps",
    times: random.pick([2, 5, 12]),
    lasting: random.pick([0, 1000, MINUTE - 1, MINUTE, 3 * MINUTE]),
  }),
  challenge: (random) => ({ do: "challenge", fate: random.pick(FATES) }),
  sign: (random) => ({ do: "sign", fate: random.pick(FATES) }),
  "send again": (random) => ({ do: "send again", back: random.int(3) }),
  "held ones come": (random) => ({
    do: "held ones come",
    backwards: random.chance(0.5),
  }),
  noise: (random) => ({ do: "noise", frame: random.pick(NOISE) }),
  "clock is set": (random) => ({
    do: "clock is set",
    ms: random.pick([0, 1000, -1000, 61_000, -61_000, 8.64e7, -8.64e7]),
  }),
  "reports take": (random) => ({
    do: "reports take",
    ms: random.pick([0, 0, 5000]),
  }),
  "devboxd restarts": () => ({ do: "devboxd restarts" }),
  "time goes by": (random) => ({
    do: "time goes by",
    ms: random.pick(TIMES),
  }),
};

const KINDS = [
  "hub is",
  "hub restarts",
  "socket drops",
  "socket freezes",
  "flaps",
  "challenge",
  "challenge",
  "challenge",
  "challenge",
  "sign",
  "sign",
  "sign",
  "sign",
  "send again",
  "send again",
  "held ones come",
  "held ones come",
  "noise",
  "clock is set",
  "reports take",
  "devboxd restarts",
  "time goes by",
  "time goes by",
  "time goes by",
  "time goes by",
] as const satisfies readonly Step["do"][];

interface Socket {
  readonly listener: Listener;
  openedAt: number | null;
  over: boolean;
  frozenAt: number | null;
  heard: boolean;
  reportedAt: number;
  readonly asked: Map<string, number>;
  readonly answers: Map<string, number>;
}

interface Handed {
  readonly nonce: string;
  readonly at: number;
  /** Which start of devboxd handed it out. */
  readonly by: number;
}

interface Signed {
  readonly text: string;
  readonly id: string;
  readonly unit: string;
  readonly nonceAt: number;
  readonly wallAt: number;
  readonly by: number;
  tried: boolean;
}

const encoded = Schema.encodeSync(Down);

const readUp = Schema.decodeUnknownOption(Schema.fromJsonString(Up));

const tick = async () => {
  const { promise, resolve } = Promise.withResolvers<null>();
  setImmediate(() => {
    resolve(null);
  });
  await promise;
};

const world = () => {
  const m = makeMachine({ uid: 0, systemd: true });
  const { respond } = m;
  const clocks = makeClocks(START);
  const { output } = capture();
  const sockets: Socket[] = [];
  const signed: Signed[] = [];
  const held: string[] = [];
  const nonces: Handed[] = [];
  const ran = new Map<string, number>();
  let why: string | null = null;
  let hub: HubIs = "up";
  let boots = 0;
  let going = 0;
  let frames = 0;
  let made = 0;
  let reportMs = 0;
  let slowest = 0;
  let failures = 0;
  let ended: { readonly at: number; readonly end: Ended } | null = null;

  const breaks = (what: string) => {
    why ??= what;
  };

  m.respond = (argv) => {
    const [command, verb] = argv;
    const unit = argv.at(-1) ?? "";

    if (command === "systemctl" && verb !== "show") {
      ran.set(unit, (ran.get(unit) ?? 0) + 1);

      if (ran.get(unit) !== 1) {
        breaks("an op ran twice");
      }
    }

    return respond(argv);
  };

  const isLive = (socket: Socket | undefined) =>
    socket !== undefined && !socket.over && socket.openedAt !== null;

  const over = (socket: Socket, end: Ended) => {
    if (socket.over) {
      return;
    }

    socket.over = true;
    const lasted =
      socket.openedAt === null ? 0 : clocks.steady() - socket.openedAt;
    failures = lasted >= MINUTE ? 0 : failures;
    ended = { end, at: clocks.steady() };
  };

  const end = (socket: Socket, how: Ended) => {
    if (!socket.over) {
      over(socket, how);
      socket.listener.ended(how);
    }
  };

  const wrongWait = () => {
    if (ended === null) {
      return;
    }

    const waited = clocks.steady() - ended.at;
    const refused = ended.end.kind === "refused" && ended.end.status === 401;
    const replaced = ended.end.kind === "closed" && ended.end.code === REPLACED;

    if (refused || replaced) {
      failures = replaced ? 0 : failures;

      if (waited !== MOST_WAIT_MS) {
        breaks("a machine its hub turned away came back too soon or too late");
      }

      return;
    }

    const most = Math.min(MOST_WAIT_MS, 1000 * 2 ** failures);
    failures += 1;

    if (waited < most / 2 || waited > most) {
      breaks("a machine did not wait longer each time its hub was gone");
    }
  };

  const answerTo = (socket: Socket) => {
    const opens = () => {
      if (!socket.over) {
        socket.openedAt = clocks.steady();
        socket.reportedAt = clocks.steady();
        socket.listener.opened();
      }
    };

    const HOW = {
      up: opens,
      gone: () => {
        end(socket, { kind: "unreachable" });
      },
      starting: () => {
        end(socket, { kind: "refused", status: 503 });
      },
      refusing: () => {
        end(socket, { kind: "refused", status: 401 });
      },
      hanging: () => {
        clocks.at(OPEN_MS, () => {
          end(socket, { kind: "unreachable" });
        });
      },
    } satisfies Record<HubIs, () => void>;

    queueMicrotask(HOW[hub]);
  };

  const sent = (socket: Socket, text: string) => {
    frames += 1;

    if (socket.over) {
      return;
    }

    if (text === "made-up-report") {
      socket.reportedAt = clocks.steady();

      if (socket.frozenAt === null) {
        socket.heard = true;
        socket.listener.frame(HEARD);
      }

      return;
    }

    const up = readUp(text);

    if (Option.isNone(up)) {
      breaks("a machine sent its hub a frame that is no answer");

      return;
    }

    const { id } = up.value;
    socket.answers.set(id, (socket.answers.get(id) ?? 0) + 1);

    if ("nonce" in up.value && socket.frozenAt === null) {
      nonces.push({ nonce: up.value.nonce, at: clocks.steady(), by: boots });
    }
  };

  const http = Layer.succeed(Http, {
    ...m.http,
    dial: (_, __, listener) =>
      Effect.sync(() => {
        if (sockets.some((each) => !each.over)) {
          breaks("a machine held two sockets at once");
        }

        wrongWait();

        const socket: Socket = {
          listener,
          openedAt: null,
          over: false,
          frozenAt: null,
          heard: false,
          reportedAt: 0,
          asked: new Map(),
          answers: new Map(),
        };

        sockets.push(socket);
        answerTo(socket);

        return {
          send: (text) => {
            sent(socket, text);
          },
          ping: () => {
            if (!socket.over && socket.frozenAt === null) {
              socket.heard = true;
              socket.listener.ponged?.();
            }
          },
          close: () => {
            over(socket, { kind: "closed", code: 1006, reason: "" });
          },
        };
      }),
  });

  const layer = Layer.mergeAll(daemonLayer(m, output), http);

  const start = () => {
    boots += 1;
    ended = null;
    failures = 0;

    const answer = answerer({
      trust: [publicKeyOf(KEY)],
      ops: ["restart-unit"],
      log: actionLogFile(m.base),
    });

    return Effect.runFork(
      dial({
        hub: HUB,
        joinFile: path.join(m.base, "hub-join"),
        token: Effect.succeedSome("made-up-join-token-0123456789"),
        who: "devboxd",
        rejoin: "join it again",
        report: () => Effect.as(Effect.sleep(reportMs), "made-up-report"),
        answer: (down) =>
          Effect.suspend(() => {
            going += 1;

            return answer(down);
          }).pipe(
            Effect.ensuring(
              Effect.sync(() => {
                going -= 1;
              })
            )
          ),
      }).pipe(
        Effect.provide(layer),
        Effect.provideService(Clock.Clock, clocks.clock)
      )
    );
  };

  const quiet: (left: number) => Promise<void> = async (left) => {
    const before = [clocks.asleep(), sockets.length, going, frames].join(" ");
    await tick();
    const now = [clocks.asleep(), sockets.length, going, frames].join(" ");

    if (going > 0 || now !== before) {
      await quiet(TURNS_BEFORE_QUIET);
    } else if (left > 1) {
      await quiet(left - 1);
    }
  };

  const settle = async () => {
    await quiet(TURNS_BEFORE_QUIET);
  };

  let fiber = start();

  const wrongNow = () => {
    const socket = sockets.at(-1);

    if (socket === undefined || socket.over || socket.openedAt === null) {
      return;
    }

    if (clocks.steady() - socket.reportedAt > MINUTE + 2 * slowest) {
      breaks(
        "a machine with its hub on the line went a minute without a report"
      );
    }

    if (
      socket.heard &&
      socket.frozenAt !== null &&
      clocks.steady() - socket.frozenAt > 3 * (MINUTE + slowest)
    ) {
      breaks("a machine kept a socket that went dead");
    }

    for (const [id, times] of socket.asked) {
      if (socket.answers.get(id) !== times) {
        breaks("a request got no answer, or more than one");
      }
    }
  };

  const passes = async (ms: number) => {
    await clocks.pass(ms, async () => {
      await settle();
      wrongNow();
    });
  };

  const wrongFirst = (request: Signed) => {
    const isGood =
      request.by === boots &&
      clocks.steady() - request.nonceAt <= WINDOW_MS &&
      Math.abs(clocks.wall() - request.wallAt) <= WINDOW_MS;

    const didRun = ran.has(request.unit);

    if (isGood && !didRun) {
      breaks("a machine did not do what its hub asked in time");
    }

    if (!isGood && didRun) {
      breaks("a machine did what was asked too late, or of the one before it");
    }
  };

  const comes = async (text: string) => {
    const socket = sockets.at(-1);

    if (socket === undefined || !isLive(socket) || socket.frozenAt !== null) {
      return;
    }

    const request = signed.find((each) => each.text === text);
    const first = request !== undefined && !request.tried;
    const down = Schema.decodeUnknownOption(Down)(text);

    if (Option.isSome(down)) {
      const { id } = down.value;
      socket.asked.set(id, (socket.asked.get(id) ?? 0) + 1);
    }

    socket.heard = true;
    socket.listener.frame(text);
    await settle();
    wrongNow();

    if (request !== undefined && first) {
      wrongFirst(request);
      request.tried = true;
    }
  };

  const meets = async (text: string, fate: Fate) => {
    if (fate === "is held") {
      held.push(text);
    } else if (fate !== "is lost") {
      await comes(text);
    }

    if (fate === "comes twice") {
      await comes(text);
    }
  };

  const sign = async (fate: Fate) => {
    const nonce = nonces.shift();

    if (nonce === undefined) {
      return;
    }

    made += 1;
    const unit = `app-${made}.service`;
    m.units.set(`system:${unit}`, { active: true, enabled: true });
    const wallAt = clocks.wall();

    const { body, headers } = signRequest(
      KEY,
      new Date(wallAt),
      nonce.nonce,
      "restart-unit",
      { unit }
    );

    const id = `do-${made}`;

    const text = encoded({
      id,
      body,
      ask: "do",
      key: headers[KEY_HEADER],
      signature: headers[SIGNATURE_HEADER],
    });

    signed.push({
      id,
      text,
      unit,
      wallAt,
      nonceAt: nonce.at,
      by: nonce.by,
      tried: false,
    });

    await meets(text, fate);
  };

  const drops = async (code: number) => {
    const socket = sockets.at(-1);

    if (socket !== undefined && isLive(socket)) {
      end(socket, { code, kind: "closed", reason: "" });
    }

    await settle();
  };

  const flaps: (times: number, lasting: number) => Promise<void> = async (
    times,
    lasting
  ) => {
    if (times > 0) {
      await passes(MOST_WAIT_MS);
      await drops(1006);
      await passes(lasting);
      await flaps(times - 1, lasting);
    }
  };

  const doing = async (step: Step) => {
    switch (step.do) {
      case "hub is": {
        hub = step.now;

        return;
      }

      case "hub restarts": {
        const before = hub;
        hub = "starting";
        await drops(1012);
        await passes(step.for);
        hub = before;

        return;
      }

      case "socket drops": {
        await drops(step.code);

        return;
      }

      case "socket freezes": {
        const socket = sockets.at(-1);

        if (socket !== undefined && isLive(socket)) {
          socket.frozenAt ??= clocks.steady();
        }

        return;
      }

      case "flaps": {
        await flaps(step.times, step.lasting);

        return;
      }

      case "challenge": {
        made += 1;
        await meets(encoded({ id: `c-${made}`, ask: "challenge" }), step.fate);

        return;
      }

      case "sign": {
        await sign(step.fate);

        return;
      }

      case "send again": {
        await comes(signed.at(-1 - step.back)?.text ?? "");

        return;
      }

      case "held ones come": {
        const all = held.splice(0);

        for (const text of step.backwards ? all.toReversed() : all) {
          await comes(text);
        }

        return;
      }

      case "noise": {
        await comes(step.frame);

        return;
      }

      case "clock is set": {
        clocks.set(step.ms);

        return;
      }

      case "reports take": {
        reportMs = step.ms;
        slowest = Math.max(slowest, step.ms);

        return;
      }

      case "devboxd restarts": {
        await Effect.runPromise(Fiber.interrupt(fiber));

        if (sockets.some((each) => !each.over)) {
          breaks("a devboxd that stopped left its socket open");
        }

        fiber = start();
        await settle();

        return;
      }

      case "time goes by": {
        await passes(step.ms);

        return;
      }

      default: {
        step satisfies never;
      }
    }
  };

  return {
    play: async (step: Step) => {
      await doing(step);
      await settle();

      return why;
    },
    /** Once the hub is up again, the machine is back on the line, with nothing piled up. */
    healed: async () => {
      hub = "up";
      await passes(4 * MINUTE + 4 * slowest + 2 * MOST_WAIT_MS + OPEN_MS);

      if (!isLive(sockets.at(-1)) && why === null) {
        breaks("a machine did not come back to its hub");
      }

      if (clocks.asleep() > 4) {
        breaks("the waits of sockets that are gone pile up");
      }

      return why;
    },
    end: async () => {
      await Effect.runPromise(Fiber.interrupt(fiber));
      rmSync(m.base, { recursive: true, force: true });
    },
  };
};

/**
 * Whatever the line to the hub does, a machine holds one socket at a time, reports each minute it
 * has one, drops one that went dead, and waits longer each time before it dials again. Each request
 * that comes gets its one answer, and no op runs twice, late, or for the devboxd before.
 */
export const hubLink: Search<Step> = {
  steps: (random) =>
    Array.from({ length: 4 + random.int(28) }, () =>
      STEPS[random.pick(KINDS)](random)
    ),

  broken: async (steps) => {
    const { play, healed, end } = world();

    try {
      return (await firstBroken(steps, play)) ?? (await healed());
    } finally {
      await end();
    }
  },
};
