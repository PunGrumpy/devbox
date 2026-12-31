import { RUN_ID } from "@devbox/machine/fields.ts";
import type { Host } from "@devbox/machine/host.ts";
import {
  AGENT_ANSWER_TOO_LONG,
  AGENT_BAD_STATUS,
  AGENT_DROPPED,
  AGENT_NOT_CONNECTED,
  AGENT_TIMED_OUT,
  ASKED_TOO_OFTEN,
  fingerprint,
  handOut,
  isRootOp,
  LEAVE_UNWRITTEN,
  LOG_UNWRITTEN,
  moment,
  newChallenges,
  NO_WORKSPACE,
  NOT_TRUSTED,
  notAllowed,
  verifyRequest,
  WORKSPACE_NOT_ALLOWED,
  WORKSPACE_READS,
} from "@devbox/machine/signed.ts";
import type { Challenges, Fields, RootOp } from "@devbox/machine/signed.ts";
import { MAX_FRAME_BYTES } from "@devbox/machine/wire.ts";
import type { Down, Up } from "@devbox/machine/wire.ts";
import { DateTime, Effect, Option, Result, Schema, Semaphore } from "effect";
import type { FileSystem } from "effect";

import { appendToActionLog } from "./action-log.ts";
import type { Forwarded, Link } from "./agent-socket.ts";
import { opOf, RUNS_NOTHING } from "./ops.ts";
import type { Runs } from "./ops.ts";
import { MAX_BODY_BYTES } from "./spoke.ts";

/** What devboxd answers, with 401, to a request that carries no signature. */
export const NOT_SIGNED = "the request is not signed";

const TOO_LONG = "a signed request is not that long";

/** The most requests that go in the action log devboxd takes from one key in a minute. */
export const MOST_LOGGED_A_MINUTE = 120;

/**
 * The most secrets devboxd writes for one key in a minute. The page sends a pasted `.env` one secret
 * at a time, as fast as the machine answers, and each line of the log is short.
 */
export const MOST_SECRETS_A_MINUTE = 1000;

const MINUTE_MS = 60_000;

const minuteOf = (most: number) => {
  const asked = new Map<string, { from: number; count: number }>();

  return (key: string, now: number) => {
    const last = asked.get(key);

    const minute =
      last === undefined || now - last.from >= MINUTE_MS
        ? { from: now, count: 0 }
        : last;

    minute.count += 1;
    asked.set(key, minute);

    return minute.count > most;
  };
};

interface Said {
  readonly status: number;
  readonly text: string;
}

type Entry =
  | {
      readonly event: "asked";
      readonly params: unknown;
      readonly as?: string;
    }
  | {
      readonly event: "answered";
      readonly status: number;
      readonly said: string;
      readonly as?: string;
      readonly run?: string;
    }
  | { readonly event: "refused"; readonly status: number; readonly why: string }
  | { readonly event: "after"; readonly said: string };

const record = (
  file: string,
  asked: { readonly op: string; readonly key: string },
  entry: Entry
) =>
  Effect.gen(function* () {
    const at = DateTime.formatIso(yield* DateTime.now);

    yield* appendToActionLog(
      file,
      `${JSON.stringify({ at, ...asked, ...entry })}\n`
    );
  });

/** The workspace a machine names, as devboxd carries it. */
export interface Carried {
  readonly user: string;
  /** Whether `ops` holds `WORKSPACE_ENTRY`, which a workspace request that is not a read needs. */
  readonly allowed: boolean;
  readonly link: Link;
  /** The hub devboxd reports to, which the agent gives an install. */
  readonly hubUrl: string;
}

/** What this machine lets a hub ask of it, and where it records what was asked. */
export interface Allowing {
  readonly trust: readonly string[];
  readonly ops: readonly RootOp[];
  readonly log: string;
  /** The workspace devboxd carries. Absent on a machine that names none. */
  readonly workspace?: Carried;
  /** The projects and databases devboxd runs. Absent, it refuses every request for one. */
  readonly runs?: Runs;
  /**
   * Drops `key` from the keys devboxd's settings trust, as the settings hold them now, and gives
   * the keys left, or none when it could not. Absent, a leave changes nothing and answers that
   * devboxd still trusts the key.
   */
  readonly untrust?: (
    key: string
  ) => Effect.Effect<
    Option.Option<readonly string[]>,
    never,
    FileSystem.FileSystem | Host
  >;
}

const said = (status: number, error: string) =>
  ({ status, text: JSON.stringify({ error }) }) satisfies Said;

const AGENT_WAIT_MS = new Map([
  ["pair", 28_000],
  ["board", 7000],
]);

const AGENT_WAIT_DEFAULT_MS = 4000;

/**
 * How long devboxd waits for the agent's answer to `op`: less than the hub waits for it, so the hub
 * hears devboxd's reason rather than its own timeout.
 */
export const agentWaitMs = (op: string) =>
  AGENT_WAIT_MS.get(op) ?? AGENT_WAIT_DEFAULT_MS;

const isRead = (op: string) => WORKSPACE_READS.some((read) => read === op);

const isUnlimited = (op: string) =>
  op === "leave" || op === "project-log" || isRead(op);

const SECRET_FIELDS = new Set(["token", "join", "settings"]);

const COUNTED_FIELDS = new Set(["skills"]);

const NONE = new Set(["", "none"]);

const countOf = (list: string) =>
  NONE.has(list.trim()) ? 0 : list.split(",").length;

const loggedParams = (fields: Fields) =>
  Object.fromEntries(
    Object.entries(fields).flatMap(([name, value]) =>
      SECRET_FIELDS.has(name)
        ? []
        : [[name, COUNTED_FIELDS.has(name) ? countOf(value) : value]]
    )
  );

const Started = Schema.fromJsonString(
  Schema.Struct({
    run: Schema.String.pipe(Schema.check(Schema.isPattern(RUN_ID))),
  })
);

const runOf = (text: string) =>
  Option.getOrUndefined(
    Option.map(Schema.decodeUnknownOption(Started)(text), ({ run }) => run)
  );

const frameBytes = (id: string, status: number, text: string) =>
  new TextEncoder().encode(JSON.stringify({ id, status, body: text })).length;

interface Outcome extends Said {
  readonly said: string;
  readonly run?: string;
}

const failedWith = (status: number, error: string, saying: string) => {
  const outcome: Outcome = { ...said(status, error), said: saying };

  return outcome;
};

const NO_ANSWER: Readonly<
  Record<Exclude<Forwarded["kind"], "answered">, Outcome>
> = {
  "not-connected": failedWith(409, AGENT_NOT_CONNECTED, AGENT_NOT_CONNECTED),
  "timed-out": failedWith(
    504,
    AGENT_TIMED_OUT,
    "no answer came in time, and the workspace agent may have acted on the request"
  ),
  dropped: failedWith(
    502,
    AGENT_DROPPED,
    "no answer came, since the workspace agent disconnected, and it may have acted on the request"
  ),
  "bad-status": failedWith(502, AGENT_BAD_STATUS, AGENT_BAD_STATUS),
};

const TOO_LONG_ANSWER = failedWith(
  502,
  AGENT_ANSWER_TOO_LONG,
  "the workspace agent answered longer than a frame to the hub"
);

const outcomeOf = (forwarded: Forwarded, id: string) => {
  if (forwarded.kind !== "answered") {
    return NO_ANSWER[forwarded.kind];
  }

  if (frameBytes(id, forwarded.status, forwarded.body) > MAX_FRAME_BYTES) {
    return TOO_LONG_ANSWER;
  }

  const outcome: Outcome = {
    status: forwarded.status,
    text: forwarded.body,
    said: "the workspace agent answered",
    run: runOf(forwarded.body),
  };

  return outcome;
};

const forward = (asked: Verified, carried: Carried) =>
  Effect.map(
    carried.link.forward(
      { body: asked.body, key: asked.key, hubUrl: carried.hubUrl },
      agentWaitMs(asked.op)
    ),
    (forwarded) => outcomeOf(forwarded, asked.id)
  );

interface Verified {
  readonly id: string;
  readonly body: string;
  readonly op: string;
  readonly key: string;
  readonly fields: Fields;
}

/**
 * devboxd's answer to each frame the hub sends. A challenge gets a nonce. A request gets 401
 * unless a signature that matches answers a nonce handed out in the last minute, and 403 unless
 * that signature is by a key in `trust`. A verified request is sorted by its name alone: root's ops
 * go to the table in `ops.ts`, `leave` devboxd takes itself, and every other name is the
 * workspace's, which devboxd forwards to the agent with its signed body byte for byte. A root op
 * this machine does not allow gets 403, and its parameters are parsed next. A workspace request
 * gets 409 on a machine that names no workspace, and 403 when it is not a read and `ops` lacks the
 * workspace's entry. A request that gets this far is in the action log, as is its refusal, but for
 * the workspace's reads and `project-log`, which a page asks for again and again while it follows a
 * deploy: they change nothing and are logged not at all. An op runs, and a request
 * is forwarded, only once the line that asks for it is written, and its outcome is written after,
 * even when the socket that asked drops meanwhile. Each line of the log, readable by root alone in
 * a directory only root opens, both checked before every write as `appendToActionLog` says, says
 * when, the op, the fingerprint of the key that signed for it, and what happened, and for the
 * workspace as whom, its parameters without a token or a join code and with how many skills it names
 * but not which, and the run's id. A key that asks for more than `MOST_LOGGED_A_MINUTE` such things,
 * or writes more than `MOST_SECRETS_A_MINUTE` secrets, gets 429, logged not at all, and can still
 * leave.
 */
export const answerer = ({
  ops,
  log,
  workspace,
  runs = RUNS_NOTHING,
  untrust,
  ...allowing
}: Allowing) => {
  let challenges: Challenges = newChallenges();
  let { trust } = allowing;
  const leaving = Semaphore.makeUnsafe(1);
  const isPastMinute = minuteOf(MOST_LOGGED_A_MINUTE);
  const isPastSecrets = minuteOf(MOST_SECRETS_A_MINUTE);

  const asksTooOften = (op: string, key: string, now: number) =>
    !isUnlimited(op) &&
    (op === "project-secret" ? isPastSecrets : isPastMinute)(key, now);

  const forRoot = (asked: Verified, op: RootOp) =>
    Effect.gen(function* () {
      const who = { op: asked.op, key: fingerprint(asked.key) };

      const note = (entry: Entry) =>
        op === "project-log" ? Effect.void : record(log, who, entry);

      const refused = (status: number, why: string) =>
        note({ event: "refused", status, why }).pipe(
          Effect.ignore,
          Effect.as(said(status, why))
        );

      if (!ops.includes(op)) {
        return yield* refused(403, notAllowed(op));
      }

      const parsed = opOf(op, asked.fields, runs);

      if (Result.isFailure(parsed)) {
        return yield* refused(400, parsed.failure);
      }

      return yield* Effect.uninterruptible(
        Effect.gen(function* () {
          const written = yield* note({
            event: "asked",
            params: parsed.success.params,
          }).pipe(Effect.option);

          if (Option.isNone(written)) {
            return said(500, LOG_UNWRITTEN);
          }

          const done = yield* parsed.success.run;

          yield* note({
            event: "answered",
            status: done.status,
            said: done.said,
          }).pipe(Effect.ignore);

          if (done.after !== undefined) {
            yield* Effect.forkDetach(
              Effect.flatMap(done.after, (after) =>
                note({ event: "after", said: after }).pipe(Effect.ignore)
              )
            );
          }

          return {
            status: done.status,
            text: JSON.stringify(done.body),
          } satisfies Said;
        })
      );
    });

  const leave = (asked: Verified) =>
    Effect.uninterruptible(
      Semaphore.withPermit(
        leaving,
        Effect.gen(function* () {
          const who = { op: asked.op, key: fingerprint(asked.key) };

          const written = yield* record(log, who, {
            event: "asked",
            params: {},
          }).pipe(Effect.option);

          if (Option.isNone(written)) {
            return said(500, LOG_UNWRITTEN);
          }

          const left =
            untrust === undefined
              ? Option.none<readonly string[]>()
              : yield* untrust(asked.key);

          if (Option.isNone(left)) {
            yield* record(log, who, {
              event: "answered",
              status: 500,
              said: LEAVE_UNWRITTEN,
            }).pipe(Effect.ignore);

            return said(500, LEAVE_UNWRITTEN);
          }

          trust = left.value;
          const count = left.value.length;

          yield* record(log, who, {
            event: "answered",
            status: 200,
            said: `dropped the key from trust, and ${count} ${count === 1 ? "key is" : "keys are"} left`,
          }).pipe(Effect.ignore);

          return {
            status: 200,
            text: JSON.stringify({ left: true }),
          } satisfies Said;
        })
      )
    );

  const forWorkspace = (asked: Verified) =>
    Effect.gen(function* () {
      const read = isRead(asked.op);
      const who = { op: asked.op, key: fingerprint(asked.key) };

      const refused = (status: number, why: string) =>
        read
          ? Effect.succeed(said(status, why))
          : record(log, who, { event: "refused", status, why }).pipe(
              Effect.ignore,
              Effect.as(said(status, why))
            );

      if (workspace === undefined) {
        return yield* refused(409, NO_WORKSPACE);
      }

      if (!read && !workspace.allowed) {
        return yield* refused(403, WORKSPACE_NOT_ALLOWED);
      }

      if (read) {
        return yield* forward(asked, workspace);
      }

      const as = workspace.user;

      return yield* Effect.uninterruptible(
        Effect.gen(function* () {
          const written = yield* record(log, who, {
            as,
            event: "asked",
            params: loggedParams(asked.fields),
          }).pipe(Effect.option);

          if (Option.isNone(written)) {
            return said(500, LOG_UNWRITTEN);
          }

          const outcome = yield* forward(asked, workspace);

          yield* record(log, who, {
            as,
            event: "answered",
            status: outcome.status,
            said: outcome.said,
            run: outcome.run,
          }).pipe(Effect.ignore);

          return outcome;
        })
      );
    });

  const take = (down: Extract<Down, { readonly ask: "do" }>) =>
    Effect.gen(function* () {
      if (new TextEncoder().encode(down.body).length > MAX_BODY_BYTES) {
        return said(413, TOO_LONG);
      }

      if (down.signature === "") {
        return said(401, NOT_SIGNED);
      }

      const now = yield* moment;
      const verdict = verifyRequest(down, trust, now, challenges);

      if (!verdict.ok) {
        return said(verdict.why === NOT_TRUSTED ? 403 : 401, verdict.why);
      }

      ({ challenges } = verdict);

      if (asksTooOften(verdict.do, verdict.key, now.steady)) {
        return said(429, ASKED_TOO_OFTEN);
      }

      const asked = {
        id: down.id,
        body: down.body,
        op: verdict.do,
        key: verdict.key,
        fields: verdict.fields,
      } satisfies Verified;

      if (isRootOp(asked.op)) {
        return yield* forRoot(asked, asked.op);
      }

      return asked.op === "leave"
        ? yield* leave(asked)
        : yield* forWorkspace(asked);
    });

  const answerTo: (
    down: Down
  ) => Effect.Effect<Up, never, FileSystem.FileSystem | Host> = (down) =>
    down.ask === "challenge"
      ? Effect.map(
          moment,
          ({ steady }) =>
            ({
              id: down.id,
              nonce: handOut(challenges, steady),
            }) satisfies Up
        )
      : Effect.map(
          take(down),
          ({ status, text }) =>
            ({ status, id: down.id, body: text }) satisfies Up
        );

  return answerTo;
};
