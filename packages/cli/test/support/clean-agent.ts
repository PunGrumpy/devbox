import { generateKeyPairSync, sign } from "node:crypto";
import type { KeyObject } from "node:crypto";
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import path from "node:path";

import { actionLogFile } from "@devbox/daemon/action-log.ts";
import {
  carryWorkspace,
  workspaceSocketIn,
} from "@devbox/daemon/agent-socket.ts";
import { answerer } from "@devbox/daemon/answer.ts";
import { agent, HALF_MS } from "@devbox/daemon/workspace.ts";
import type { Ran } from "@devbox/machine/host.ts";
import { fingerprint, publicKeyOf } from "@devbox/machine/signed.ts";
import { CleanPage } from "@devbox/machine/storage.ts";
import { MAX_FRAME_BYTES, WorkspaceFrame } from "@devbox/machine/wire.ts";
import { Clock, Effect, Fiber, Option, Schema } from "effect";

import { cleanReader } from "../../src/clean/reader.ts";
import { newSkillsReader } from "../../src/machine/skills-here.ts";
import { t3Reader } from "../../src/machine/t3-reader.ts";
import type { Json } from "./agent.ts";
import { cleanCli, makeHome } from "./clean.ts";
import type { CleanHome } from "./clean.ts";
import { clockAt } from "./clock.ts";
import { recordFile, write } from "./files.ts";
import { endRun, makeMachine, SELF } from "./host.ts";
import type { FakeMachine } from "./host.ts";
import { readJson } from "./json.ts";
import { PASSWD } from "./proc.ts";
import { poll, runWith } from "./run.ts";

const HUB_KEY = generateKeyPairSync("ed25519").privateKey;

/** What a hub, or somebody who would be one, sends as the fields of a request to clean. */
export type CleanFields = Readonly<Record<string, Json>>;

const Page = Schema.fromJsonString(CleanPage);

/** The list of a machine, from the answer that carries it. */
export const pageIn = ({ body }: { readonly body: string }) =>
  Schema.decodeUnknownSync(Page)(body);

const Started = Schema.Struct({ asked: Schema.Boolean, run: Schema.String });

/** The run an answer says began. */
export const runIn = ({ body }: { readonly body: string }) =>
  readJson(Started, body).run;

export interface CleanMachine {
  readonly of: CleanHome;
  readonly m: FakeMachine;
  /** What time it is when its agent starts. */
  at: number;
  /**
   * What a look does here, which is what its command line says. A test takes its place to have a look
   * that hangs, fails or is killed.
   */
  looks: (args: readonly string[]) => Promise<Ran>;
  /** The looks the agent began, each done when it ended. */
  readonly begun: Promise<Ran>[];
}

const argsOf = (argv: readonly string[]) =>
  argv.slice(argv.indexOf(SELF[1]) + 1);

const looksFrom = (argv: readonly string[]) =>
  argv[0] === "/bin/sh" && argv[3] === "devbox-look";

/** The command line of each look this machine began. */
export const lookLines = ({ m }: CleanMachine) => m.calls.filter(looksFrom);

/** How often this machine began to look. */
export const lookCount = (machine: CleanMachine) => lookLines(machine).length;

/**
 * A made-up home on a fake machine that `devbox up` set up. What the agent starts really runs: each
 * look at once, and each clear when a test calls `endClear`.
 */
export const makeCleanMachine = ({
  at = Date.now(),
  platform = "linux",
} = {}) => {
  const of = makeHome();

  const m = makeMachine({
    platform,
    base: of.base,
    etc: path.join(of.base, "etc"),
    home: of.home,
    systemd: true,
    uid: 0,
  });

  write(path.join(of.base, "etc", "passwd"), PASSWD);
  mkdirSync(path.join(of.base, "run", "devboxd"), { recursive: true });
  write(
    recordFile(m),
    JSON.stringify({
      name: "edge-7",
      port: 3773,
      data: of.home,
      baseDir: of.t3,
      t3: path.join(of.home, ".local", "bin", "t3"),
      up: [],
    })
  );

  const machine: CleanMachine = {
    at,
    m,
    of,
    begun: [],
    looks: async (args) => {
      const { code, err, out } = await cleanCli(of, args);

      return { code, stderr: err, stdout: out };
    },
  };

  m.respondLater = (argv) => {
    if (!looksFrom(argv)) {
      return;
    }

    const look = machine.looks(argsOf(argv).slice(1));
    machine.begun.push(look);

    return Effect.promise(async () => await look);
  };

  return machine;
};

/** Runs the clear the agent began last, as the run it is, and says what a member of the hub can read of it. */
export const endClear = async ({ m, of }: CleanMachine) => {
  const run = m.detached.at(-1);

  const { code, err, out } = await cleanCli(
    of,
    argsOf(run?.argv ?? []).slice(1),
    undefined,
    run?.input
  );

  const at = new Date(of.now?.() ?? Date.now());
  endRun(m, code, [err, out].join(""), at.toISOString());

  return { code, log: readFileSync(run?.log ?? "", "utf-8") };
};

/** What devboxd wrote down of what a hub asked, which root and the hub can read. */
export const askedLog = ({ of }: CleanMachine) =>
  existsSync(actionLogFile(of.base))
    ? readFileSync(actionLogFile(of.base), "utf-8")
    : "";

type Half = typeof WorkspaceFrame.Type.workspace;

const halfIn = (frame: string) =>
  Schema.decodeUnknownSync(WorkspaceFrame)(frame).workspace;

export interface Playing {
  /** Signs a request as the hub does, and gives what the machine answered it. */
  readonly ask: (
    fields: CleanFields,
    op?: string,
    key?: KeyObject
  ) => Promise<{ readonly status: number; readonly body: string }>;
  /**
   * The half of a report, as the hub gets it. It waits for the third from now, three minutes later: one
   * may wait to be sent, and one may be half read.
   */
  readonly half: () => Promise<Half>;
  /** What that half says of storage. */
  readonly storage: () => Promise<Half["storage"]>;
  /** The half that is sent without the clock moving, or null when none is for a moment. */
  readonly halfNow: () => Promise<Half | null>;
  /** What time it is for the agent. */
  readonly time: () => number;
  /** Moves the clock of the agent, and gives it a moment to begin what is due then. */
  readonly tick: (ms: number) => Promise<void>;
  /** The same, and waits until each look that began has ended. */
  readonly pass: (ms: number) => Promise<void>;
  /**
   * Asks, and waits until the look which that started has ended. How long it takes to begin depends on
   * this computer, so a pause may be over before it did.
   */
  readonly looked: <A>(asking: () => Promise<A>) => Promise<A>;
}

const A_MOMENT = 10;

/**
 * Has devboxd and the workspace agent run on a fake machine, with the socket between them, and plays the
 * hub. Their clock stands still but where a test moves it. devboxd lets the hub only read where it is
 * not `allowed` more. It gives what `play` gives.
 */
export const withCleanAgent = async <A>(
  { at: start, begun, m, of }: CleanMachine,
  play: (playing: Playing) => Promise<A>,
  { allowed = true } = {}
) => {
  const time = clockAt(start);
  of.now = time.now;
  const runtime = path.join(of.base, "run", "devboxd");

  const tick: Playing["tick"] = async (ms) => {
    time.skip(ms);

    if (ms >= HALF_MS) {
      await time.asleepFor(HALF_MS);
    }

    await Bun.sleep(A_MOMENT);
  };

  const pass: Playing["pass"] = async (ms) => {
    await tick(ms);
    await Promise.all(begun);
    await Bun.sleep(A_MOMENT);
  };

  const looked: Playing["looked"] = async (asking) => {
    const before = begun.length;
    const answered = await asking();
    await poll(() => (begun.length > before ? true : undefined), 1000, 5);

    if (begun.length === before) {
      throw new Error("no look began");
    }

    await Promise.all(begun);

    return answered;
  };

  const { value } = await runWith(
    m,
    Effect.scoped(
      Effect.gen(function* () {
        const link = yield* carryWorkspace({ runtime, user: "edge" });

        const answer = answerer({
          log: actionLogFile(of.base),
          ops: [],
          trust: [publicKeyOf(HUB_KEY)],
          workspace: {
            link,
            allowed,
            hubUrl: "https://hub.example.com",
            user: "edge",
          },
        });

        const running = yield* Effect.forkChild(
          agent({
            cleanReader,
            t3Reader,
            skillsReader: newSkillsReader(),
            devbox: { version: "0.2.0", commit: "1a2b3c4" },
            home: m.home,
            socket: workspaceSocketIn(runtime),
            t3: Option.none(),
            t3Host: "127.0.0.1",
            t3Port: 3773,
          })
        );

        const context =
          yield* Effect.context<Effect.Services<ReturnType<typeof answer>>>();

        const run = Effect.runPromiseWith(context);

        const ask: Playing["ask"] = async (
          fields,
          op = "clean",
          key = HUB_KEY
        ) =>
          await run(
            Effect.gen(function* () {
              const challenged = yield* answer({ id: "c-1", ask: "challenge" });
              const nonce = "nonce" in challenged ? challenged.nonce : "";
              const at = new Date(yield* Clock.currentTimeMillis).toISOString();
              const body = JSON.stringify({ ...fields, at, nonce, do: op });

              const up = yield* answer({
                body,
                ask: "do",
                id: "d-1",
                key: fingerprint(publicKeyOf(key)),
                signature: sign(null, Buffer.from(body), key).toString(
                  "base64url"
                ),
              });

              if (!("status" in up)) {
                throw new Error("devboxd answered no status");
              }

              if (Buffer.byteLength(JSON.stringify(up)) > MAX_FRAME_BYTES) {
                throw new Error("an answer is longer than a hub takes");
              }

              return { body: up.body, status: up.status };
            })
          );

        const sent = Effect.repeat(link.pushed, {
          until: ({ kind }) => kind === "frame",
        }).pipe(
          Effect.map((pushed) => (pushed.kind === "frame" ? pushed.text : ""))
        );

        const nextHalf = async () => {
          await tick(HALF_MS);

          return await run(sent);
        };

        const half: Playing["half"] = async () => {
          await nextHalf();
          await nextHalf();

          return halfIn(await nextHalf());
        };

        const storage: Playing["storage"] = async () => {
          const { storage: told } = await half();

          return told;
        };

        const halfNow: Playing["halfNow"] = async () => {
          const stop = new AbortController();

          const giveUp = setTimeout(() => {
            stop.abort();
          }, 200);

          try {
            return halfIn(await run(sent, { signal: stop.signal }));
          } catch {
            return null;
          } finally {
            clearTimeout(giveUp);
          }
        };

        const played = yield* Effect.promise(async () => {
          await time.asleepFor(HALF_MS);

          return await play({
            ask,
            half,
            halfNow,
            looked,
            pass,
            storage,
            tick,
            time: time.now,
          });
        });

        yield* Fiber.interrupt(running);

        return played;
      })
    ).pipe(Effect.provideService(Clock.Clock, time.clock))
  );

  return value;
};
