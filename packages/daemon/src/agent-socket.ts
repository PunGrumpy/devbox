import { chmod, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";

import { Host } from "@devbox/machine/host.ts";
import { Output } from "@devbox/machine/output.ts";
import { momentOn, newNonce } from "@devbox/machine/signed.ts";
import type { Moment } from "@devbox/machine/signed.ts";
import type { WorkspaceStatus } from "@devbox/machine/vitals.ts";
import {
  AGENT_PROTOCOL,
  agentLine,
  MAX_AGENT_LINE_BYTES,
  ToAgent,
  WORKSPACE_SOCKET,
} from "@devbox/machine/workspace.ts";
import type { AgentLine } from "@devbox/machine/workspace.ts";
import { Clock, Deferred, Effect, Option, Queue, Schema } from "effect";

import { accountOf } from "./account.ts";
import type { Account } from "./account.ts";

/** Where devboxd binds the socket the workspace's agent connects to, in its runtime directory. */
export const workspaceSocketIn = (runtime: string) =>
  path.join(runtime, path.basename(WORKSPACE_SOCKET));

/**
 * Where devboxd keeps the workspace's state, `{"user","heardAt","missing"}` as its report carries
 * it, in its runtime directory, readable by anyone, rewritten each time it changes, or within 10 s
 * when it changes because a half grew old.
 */
export const workspaceStateIn = (runtime: string) =>
  path.join(runtime, "workspace.state");

/**
 * The file that is in devboxd's runtime directory while the hub holds a socket devboxd dialed.
 * Only a devboxd that carries a workspace writes it.
 */
export const hubConnectedIn = (runtime: string) =>
  path.join(runtime, "hub-connected");

/** How old a half may be before `missing` says the agent has sent none since. */
export const STALE_MS = 3 * 60_000;

/**
 * The least time between two halves on one connection, where a half sooner closes the connection,
 * and between two halves devboxd sends the hub, from any connections, where a half sooner waits and
 * the newest that waited goes out once the time has passed.
 */
export const HALF_GAP_MS = 30_000;

/**
 * The most requests without an answer on one connection, counting those the agent has yet to read,
 * so a hung agent holds under 1 MB of devboxd's memory.
 */
export const MAX_UNANSWERED = 100;

/** How often the link looks whether the last half grew old, so how late it may say so. */
export const LOOK_EVERY_MS = 10_000;

/** The least time between two reports the link asks for, however often the agent comes and goes. */
export const REPORT_GAP_MS = 10_000;

/** How long a line about the link, once said, is not said again. */
export const LOG_GAP_MS = 60_000;

/** What came of a request devboxd forwarded to the agent. */
export type Forwarded =
  | {
      readonly kind: "answered";
      readonly status: number;
      readonly body: string;
    }
  | { readonly kind: "not-connected" }
  | { readonly kind: "timed-out" }
  | { readonly kind: "dropped" }
  | { readonly kind: "bad-status" };

/** What the link has for the hub: a half's frame to send, or a reason to send the report again. */
export type Pushed =
  | { readonly kind: "frame"; readonly text: string }
  | { readonly kind: "report" };

/** A request devboxd verified, as the agent gets it, but its id, which the link gives it. */
export type Forwarding = Omit<ToAgent, "id">;

/** devboxd's side of the workspace's socket. */
export interface Link {
  /** Sends the agent a request and waits up to `waitMs` for its answer. */
  readonly forward: (
    request: Forwarding,
    waitMs: number
  ) => Effect.Effect<Forwarded>;
  /** The workspace as the report carries it, now. */
  readonly status: Effect.Effect<WorkspaceStatus>;
  /**
   * The next frame for the hub, or the next reason to report, waiting until there is one. While no
   * one takes them it holds one of each, so a socket to the hub that opens late gets the latest half.
   */
  readonly pushed: Effect.Effect<Pushed>;
}

type Why =
  | { readonly kind: "waiting" }
  | { readonly kind: "refused"; readonly missing: string }
  | { readonly kind: "connected"; readonly at: Moment }
  | { readonly kind: "gone"; readonly at: Moment }
  | { readonly kind: "closed"; readonly at: Moment; readonly broke: string }
  | { readonly kind: "protocol"; readonly theirs: number };

interface Heard {
  why: Why;
  heardAt: Moment | null;
  halfTooLong: boolean;
}

const iso = ({ wall }: Moment) => new Date(wall).toISOString();

const protocolSaid = (user: string, theirs: number) =>
  `the workspace agent speaks protocol ${theirs} and devboxd speaks ${AGENT_PROTOCOL}: ${
    theirs < AGENT_PROTOCOL
      ? `update devbox as ${user}`
      : "update devboxd with daemon.sh"
  }`;

const connectedMissing = (heard: Heard, at: Moment, now: Moment) => {
  if (heard.halfTooLong) {
    return "the workspace agent's half is longer than the hub takes";
  }

  if (heard.heardAt !== null && now.steady - heard.heardAt.steady <= STALE_MS) {
    return null;
  }

  return heard.heardAt === null || heard.heardAt.steady < at.steady
    ? `the workspace agent connected at ${iso(at)} and has sent no half since`
    : `the workspace agent has sent no half since ${iso(heard.heardAt)}`;
};

const missingOf = (user: string, heard: Heard, now: Moment) => {
  const { why } = heard;

  switch (why.kind) {
    case "waiting": {
      return "the workspace agent has not connected since devboxd started";
    }

    case "refused": {
      return why.missing;
    }

    case "connected": {
      return connectedMissing(heard, why.at, now);
    }

    case "gone": {
      return `the workspace agent disconnected at ${iso(why.at)}`;
    }

    case "closed": {
      return `devboxd closed the workspace agent's connection at ${iso(why.at)}, since it ${why.broke}`;
    }

    case "protocol": {
      return protocolSaid(user, why.theirs);
    }

    default: {
      return null;
    }
  }
};

interface Connection {
  readonly socket: Bun.Socket<Connection>;
  held: Buffer[];
  heldBytes: number;
  hello: boolean;
  tookOver: boolean;
  halfAt: number | null;
  readonly waiting: Map<string, Deferred.Deferred<Forwarded>>;
  readonly sent: Set<string>;
  out: Buffer;
  over: boolean;
}

const TOO_LONG = `sent a line longer than ${MAX_AGENT_LINE_BYTES} bytes`;
const UNREADABLE = "sent a line devboxd cannot read";
const NO_HELLO = "did not begin with a hello";
const SECOND_HELLO = "said hello a second time";
const HALF_TOO_SOON = `sent a half sooner than ${HALF_GAP_MS / 1000} s after its last`;
const TOO_MANY_UNANSWERED = `left ${MAX_UNANSWERED} requests without an answer`;
const NOT_FORWARDED = "answered a request devboxd did not forward to it";

const TIMED_OUT: Forwarded = { kind: "timed-out" };

const isStatus = (status: number) =>
  Number.isInteger(status) && status >= 100 && status <= 599;

const decoder = new TextDecoder("utf-8", { fatal: true });

const textOf = (bytes: Buffer) => {
  try {
    return decoder.decode(bytes);
  } catch {
    return null;
  }
};

const NEWLINE = 10;

interface Linking {
  readonly user: string;
  readonly socket: string;
  readonly state: string;
}

const writeState = (file: string, text: string) =>
  Effect.promise(async () => {
    const temp = `${file}.${newNonce()}`;

    try {
      await writeFile(temp, text, { mode: 0o644 });
      await chmod(temp, 0o644);
      await rename(temp, file);
    } catch {
      await rm(temp, { force: true });
    }
  });

type Target =
  | { readonly kind: "bind"; readonly account: Account }
  | { readonly kind: "refused"; readonly missing: string };

const gated = (gapMs: number, send: () => void) =>
  Effect.gen(function* () {
    const clock = yield* Clock.Clock;
    const wake = yield* Queue.sliding<true>(1);
    let sentAt: number | null = null;
    let held = false;

    const now = () => momentOn(clock).steady;

    const fire = () => {
      sentAt = now();
      held = false;
      send();
    };

    yield* Effect.forkScoped(
      Effect.forever(
        Queue.take(wake).pipe(
          Effect.andThen(
            Effect.suspend(() => Effect.sleep((sentAt ?? 0) + gapMs - now()))
          ),
          Effect.andThen(Effect.sync(fire))
        )
      )
    );

    return () => {
      if (held) {
        return;
      }

      if (sentAt === null || now() - sentAt >= gapMs) {
        fire();

        return;
      }

      held = true;
      Queue.offerUnsafe(wake, true);
    };
  });

const makeLink = ({ user, socket, state }: Linking, target: Target) =>
  Effect.gen(function* () {
    const out = yield* Output;
    const clock = yield* Clock.Clock;
    const chores = yield* Queue.unbounded<Effect.Effect<void>>();
    const wake = yield* Queue.sliding<true>(1);
    const due = new Map<Pushed["kind"], Pushed>();

    yield* Effect.forkScoped(
      Effect.forever(Effect.flatten(Queue.take(chores)))
    );
    yield* Effect.addFinalizer(() =>
      Effect.flatMap(Queue.clear(chores), (left) =>
        Effect.forEach(left, (chore) => chore, { discard: true })
      )
    );

    const now = () => momentOn(clock);
    let newestHalf = "";

    const push = (what: Pushed) => {
      due.set(what.kind, what);
      Queue.offerUnsafe(wake, true);
    };

    const pushed: Link["pushed"] = Effect.suspend(() => {
      const [first] = due.values();

      if (first === undefined) {
        return Effect.andThen(Queue.take(wake), pushed);
      }

      due.delete(first.kind);

      return Effect.succeed(first);
    });

    const sendHalf = yield* gated(HALF_GAP_MS, () => {
      push({ kind: "frame", text: newestHalf });
    });

    const askReport = yield* gated(REPORT_GAP_MS, () => {
      push({ kind: "report" });
    });

    const heard: Heard = {
      why:
        target.kind === "refused"
          ? { kind: "refused", missing: target.missing }
          : { kind: "waiting" },
      heardAt: null,
      halfTooLong: false,
    };

    const statusAt = (at: Moment) =>
      ({
        user,
        heardAt: heard.heardAt === null ? null : iso(heard.heardAt),
        missing: missingOf(user, heard, at),
      }) satisfies WorkspaceStatus;

    let current: Connection | null = null;
    let fine = false;
    let written = "";
    let said: string | undefined;
    const saidAt = new Map<string, number>();
    let next = 0;

    const say = (line: string) => {
      const at = now().steady;

      for (const [before, when] of saidAt) {
        if (at - when >= LOG_GAP_MS) {
          saidAt.delete(before);
        }
      }

      if (line !== said && !saidAt.has(line)) {
        said = line;
        saidAt.set(line, at);
        Queue.offerUnsafe(chores, out.log(`devboxd: ${line}`));
      }
    };

    const changed = () => {
      const status = statusAt(now());

      if ((status.missing === null) !== fine) {
        fine = status.missing === null;
        askReport();
      }

      const text = `${JSON.stringify(status)}\n`;

      if (text !== written) {
        written = text;
        Queue.offerUnsafe(chores, writeState(state, text));
      }
    };

    const flush = (c: Connection) => {
      if (c.out.length > 0) {
        c.out = c.out.subarray(Math.max(c.socket.write(c.out), 0));
      }
    };

    const write = (c: Connection, text: string) => {
      if (!c.over) {
        c.out = Buffer.concat([c.out, Buffer.from(`${text}\n`)]);
        flush(c);
      }
    };

    const drop = (c: Connection) => {
      c.over = true;
      c.out = Buffer.alloc(0);

      for (const waiting of c.waiting.values()) {
        Deferred.doneUnsafe(waiting, Effect.succeed({ kind: "dropped" }));
      }

      c.waiting.clear();
    };

    const closeFor = (c: Connection, why: Why, line: string) => {
      if (c.over) {
        return;
      }

      drop(c);

      if (c === current) {
        current = null;
        heard.why = why;
      }

      say(line);
      c.socket.end();
      changed();
    };

    const broke = (c: Connection, rule: string) => {
      closeFor(
        c,
        { kind: "closed", at: now(), broke: rule },
        `closed the workspace agent's connection, since it ${rule}`
      );
    };

    const greeted = (c: Connection, read: AgentLine) => {
      if (read.kind !== "hello") {
        broke(c, NO_HELLO);
      } else if (read.protocol === AGENT_PROTOCOL) {
        c.hello = true;
        heard.why = { kind: "connected", at: now() };
        heard.halfTooLong = false;

        if (!c.tookOver) {
          say(`the workspace agent of ${user} connected`);
        }

        changed();
      } else {
        closeFor(
          c,
          { kind: "protocol", theirs: read.protocol },
          `closed the workspace agent's connection: ${protocolSaid(user, read.protocol)}`
        );
      }
    };

    const halfCame = (c: Connection, read: AgentLine) => {
      const at = now();

      if (c.halfAt !== null && at.steady - c.halfAt < HALF_GAP_MS) {
        broke(c, HALF_TOO_SOON);

        return;
      }

      c.halfAt = at.steady;

      if (read.kind === "half") {
        heard.heardAt = at;
        heard.halfTooLong = false;
        newestHalf = read.frame;
        sendHalf();
      } else {
        heard.halfTooLong = true;
        say(
          "the workspace agent's half is longer than the hub takes, so devboxd sent none"
        );
      }

      changed();
    };

    const answerCame = (
      c: Connection,
      answer: {
        readonly id: string;
        readonly status: number;
        readonly body: string;
      }
    ) => {
      if (!c.sent.delete(answer.id)) {
        broke(c, NOT_FORWARDED);

        return;
      }

      const waiting = c.waiting.get(answer.id);

      if (waiting !== undefined) {
        Deferred.doneUnsafe(
          waiting,
          Effect.succeed(
            isStatus(answer.status)
              ? ({
                  kind: "answered",
                  status: answer.status,
                  body: answer.body,
                } satisfies Forwarded)
              : ({ kind: "bad-status" } satisfies Forwarded)
          )
        );
      }
    };

    const lineCame = (c: Connection, bytes: Buffer) => {
      const text = textOf(bytes);

      const read: AgentLine =
        text === null ? { kind: "unreadable" } : agentLine(text);

      if (!c.hello) {
        greeted(c, read);
      } else if (read.kind === "hello") {
        broke(c, SECOND_HELLO);
      } else if (read.kind === "half" || read.kind === "half-too-long") {
        halfCame(c, read);
      } else if (read.kind === "answer") {
        answerCame(c, read.answer);
      } else {
        broke(c, read.kind === "too-long" ? TOO_LONG : UNREADABLE);
      }
    };

    const dataCame = (c: Connection, chunk: Buffer) => {
      let from = 0;

      while (!c.over) {
        const end = chunk.indexOf(NEWLINE, from);
        const piece = chunk.subarray(from, end === -1 ? chunk.length : end);

        if (c.heldBytes + piece.length > MAX_AGENT_LINE_BYTES) {
          broke(c, TOO_LONG);

          return;
        }

        if (end === -1) {
          c.held.push(Buffer.from(piece));
          c.heldBytes += piece.length;

          return;
        }

        const line = Buffer.concat([...c.held, piece]);
        c.held = [];
        c.heldBytes = 0;
        lineCame(c, line);
        from = end + 1;
      }
    };

    const opened = (s: Bun.Socket<Connection>) => {
      const before = current;

      const c: Connection = {
        socket: s,
        held: [],
        heldBytes: 0,
        hello: false,
        tookOver: before !== null,
        halfAt: null,
        waiting: new Map(),
        sent: new Set(),
        out: Buffer.alloc(0),
        over: false,
      };

      s.data = c;
      current = c;

      if (before !== null) {
        drop(before);
        before.socket.end();
        say(
          "a new connection to the workspace's socket took the link from the one before"
        );
      }
    };

    const ended = (c: Connection | undefined) => {
      if (c === undefined || c.over) {
        return;
      }

      drop(c);

      if (c === current) {
        current = null;
        heard.why = { kind: "gone", at: now() };
        say("the workspace agent disconnected");
        changed();
      }
    };

    const unbound =
      target.kind === "bind"
        ? yield* bind(socket, target.account, {
            opened,
            dataCame,
            flush,
            ended,
          })
        : Option.none<string>();

    if (Option.isSome(unbound)) {
      heard.why = { kind: "refused", missing: unbound.value };
    }

    say(
      heard.why.kind === "refused"
        ? `carries no workspace for ${user}: ${heard.why.missing}`
        : `takes the workspace of ${user} at ${socket}`
    );
    changed();
    yield* Effect.forkScoped(
      Effect.forever(
        Effect.andThen(Effect.sleep(LOOK_EVERY_MS), Effect.sync(changed))
      )
    );

    const forward = (request: Forwarding, waitMs: number) =>
      Effect.suspend(() => {
        const c = current;

        if (c !== null && c.sent.size >= MAX_UNANSWERED) {
          broke(c, TOO_MANY_UNANSWERED);
        }

        if (c === null || !c.hello || c.over) {
          return Effect.succeed<Forwarded>({ kind: "not-connected" });
        }

        next += 1;
        const id = String(next);
        const answer = Deferred.makeUnsafe<Forwarded>();
        c.waiting.set(id, answer);
        c.sent.add(id);
        write(c, Schema.encodeSync(ToAgent)({ id, ...request }));

        return Deferred.await(answer).pipe(
          Effect.timeoutOption(waitMs),
          Effect.map(Option.getOrElse(() => TIMED_OUT)),
          Effect.ensuring(
            Effect.sync(() => {
              c.waiting.delete(id);
            })
          )
        );
      });

    return {
      forward,
      pushed,
      status: Effect.sync(() => statusAt(now())),
    } satisfies Link;
  });

interface Handlers {
  readonly opened: (s: Bun.Socket<Connection>) => void;
  readonly dataCame: (c: Connection, chunk: Buffer) => void;
  readonly flush: (c: Connection) => void;
  readonly ended: (c: Connection | undefined) => void;
}

const listen = (socket: string, handlers: Handlers) =>
  Effect.promise(async () => {
    try {
      await rm(socket, { force: true });

      return Bun.listen<Connection>({
        unix: socket,
        socket: {
          open: handlers.opened,
          data: (s, chunk) => {
            handlers.dataCame(s.data, chunk);
          },
          drain: (s) => {
            handlers.flush(s.data);
          },
          close: (s) => {
            handlers.ended(s.data);
          },
          error: (s) => {
            handlers.ended(s.data);
          },
        },
      });
    } catch {
      return null;
    }
  });

const modeOwnerOnly = (socket: string) =>
  Effect.promise(async () => {
    try {
      await chmod(socket, 0o600);

      return true;
    } catch {
      return false;
    }
  });

const bind = (socket: string, to: Account, handlers: Handlers) =>
  Effect.gen(function* () {
    const host = yield* Host;
    const server = yield* listen(socket, handlers);

    const handed =
      server !== null &&
      (yield* modeOwnerOnly(socket)) &&
      (yield* host.lchown(socket, to.uid, to.gid));

    if (!handed) {
      server?.stop(true);

      return Option.some(
        `devboxd could not take the workspace agent's connections at ${socket}`
      );
    }

    yield* Effect.addFinalizer(() =>
      Effect.sync(() => {
        server.stop(true);
      })
    );

    return Option.none<string>();
  });

/** Where devboxd keeps the workspace's link, and whose it is. */
export interface Carrying {
  readonly user: string;
  readonly runtime: string;
}

const refusalFor = (user: string, account: Option.Option<Account>) => {
  if (Option.isNone(account)) {
    return Option.some(`there is no user ${user} here`);
  }

  return account.value.uid === 0
    ? Option.some(`${user} is uid 0, and devboxd carries no workspace as root`)
    : Option.none<string>();
};

/**
 * devboxd's side of the workspace of `user`: the socket its agent connects to, bound in `runtime`,
 * which systemd makes, the half the agent sends put in a frame for the hub without a field of it
 * decoded, and the requests devboxd forwards. The first rule an agent breaks closes its connection:
 * a line longer than `MAX_AGENT_LINE_BYTES`, which devboxd stops holding at that length, a line it
 * cannot read, a first line that is not a hello of `AGENT_PROTOCOL`, a second hello, a half sooner
 * than `HALF_GAP_MS` after the last on that connection, an answer for an id it did not forward on
 * it, and `MAX_UNANSWERED` requests without an answer when one more comes. One connection at a
 * time: a new one closes the one before. However often the agent comes and goes, the hub gets a
 * half at most once per `HALF_GAP_MS`, the newest one, and the link asks for a report at most once
 * per `REPORT_GAP_MS`. A line about the link is logged only when it differs from the last and was
 * not said in the last `LOG_GAP_MS`, so an agent that dials again every 15 s, or comes and goes as
 * fast as it can, says each line once a minute at most. A user that is not here, or is uid 0, gets
 * no socket, and `missing` says why.
 */
export const carryWorkspace = ({ user, runtime }: Carrying) =>
  Effect.gen(function* () {
    const account = yield* accountOf(user);

    return yield* makeLink(
      {
        user,
        socket: workspaceSocketIn(runtime),
        state: workspaceStateIn(runtime),
      },
      Option.match(refusalFor(user, account), {
        onNone: () =>
          ({ kind: "bind", account: Option.getOrThrow(account) }) as const,
        onSome: (missing) => ({ kind: "refused", missing }) as const,
      })
    );
  });
