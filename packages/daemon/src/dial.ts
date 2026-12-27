import { createHash } from "node:crypto";
import path from "node:path";

import { HubUrl } from "@devbox/machine/config.ts";
import { Http } from "@devbox/machine/http.ts";
import type { Ended } from "@devbox/machine/http.ts";
import { Output } from "@devbox/machine/output.ts";
import { BUSY, moment, newNonce } from "@devbox/machine/signed.ts";
import { Down, Heard } from "@devbox/machine/wire.ts";
import type { Up } from "@devbox/machine/wire.ts";
import { Effect, FileSystem, Option, Queue, Random, Schema } from "effect";
import type { Scope } from "effect";

import type { Pushed } from "./agent-socket.ts";

/** Where a spoke keeps the join token the hub gave it, readable by its owner alone. */
export const hubJoinFile = (home: string) =>
  path.join(home, ".config", "devbox", "hub-join");

/** Where what the token in `joinFile` was traded for is kept, as `Traded`. */
export const tradedFile = (joinFile: string) => `${joinFile}-traded`;

/**
 * The hub that gave a join token, and the SHA-256 of the code and of the token. A record whose
 * `tokenSha256` is not the token's beside it, as a run killed between the two writes leaves, says
 * nothing.
 */
export const Traded = Schema.fromJsonString(
  Schema.Struct({
    hub: HubUrl,
    codeSha256: Schema.String,
    tokenSha256: Schema.String,
  })
);

/** What `Traded` keeps of a code or a token. */
export const sha256 = (text: string) =>
  createHash("sha256").update(text).digest("base64url");

/** Writes `text` to `file`, readable by its owner alone, all at once or not at all. */
export const writeSecret = (file: string, text: string) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const temp = `${file}.${newNonce()}`;
    yield* fs.makeDirectory(path.dirname(file), {
      recursive: true,
      mode: 0o700,
    });
    yield* fs.writeFileString(temp, text, { flag: "wx", mode: 0o600 }).pipe(
      Effect.andThen(fs.rename(temp, file)),
      Effect.tapError(() =>
        fs.remove(temp, { force: true }).pipe(Effect.ignore)
      )
    );
  });

export class JoinFailed extends Schema.TaggedError<JoinFailed>()("JoinFailed", {
  message: Schema.String,
  hint: Schema.optional(Schema.String),
}) {}

const printable = (most: number) =>
  Schema.String.pipe(
    Schema.check(Schema.isPattern(new RegExp(`^[!-~]{1,${most}}$`, "u")))
  );

const Joined = Schema.fromJsonString(
  Schema.Struct({ name: printable(253), token: printable(512) })
);

const JOIN_MS = 15_000;

/**
 * Trades a one-time code from the hub's page for a join token, and gives it with the name the hub
 * knows this machine by. `replaces` is the token this machine holds from that hub, if any, which the
 * hub then stops, forgetting the name it held when that is another one. None of them is ever said.
 */
export const tradeCode = (
  hub: string,
  code: string,
  replaces: Option.Option<string> = Option.none()
) =>
  Effect.gen(function* () {
    const http = yield* Http;

    const answer = yield* http.request(
      `${hub}/api/enroll/take`,
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(
          Option.match(replaces, {
            onNone: () => ({ code }),
            onSome: (token) => ({ code, replaces: token }),
          })
        ),
      },
      JOIN_MS
    );

    if (Option.isNone(answer)) {
      return yield* new JoinFailed({
        message: `the hub at ${hub} did not answer`,
        hint: "check the URL, and that this machine can reach it, then run this again",
      });
    }

    const joined = Schema.decodeUnknownOption(Joined)(answer.value.body);

    if (answer.value.status === 403) {
      return yield* new JoinFailed({
        message: `the hub at ${hub} refused the code: it is spent, expired or unknown`,
        hint: "make a new code for this machine on the hub's page, then run this again with it",
      });
    }

    if (answer.value.status === 400 && Option.isSome(replaces)) {
      return yield* new JoinFailed({
        message: `the hub at ${hub} is older than this devboxd, and takes no code from a machine that already holds a join token`,
        hint: "update the hub, then run this again",
      });
    }

    if (answer.value.status !== 200 || Option.isNone(joined)) {
      return yield* new JoinFailed({
        message: `the hub at ${hub} answered ${answer.value.status} and gave no join token`,
      });
    }

    return joined.value;
  });

/** The join token `file` holds, or none when it is missing, empty or cannot be read. */
export const readToken = (file: string) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const text = yield* fs.readFileString(file).pipe(Effect.option);

    return Option.filter(
      Option.map(text, (t) => t.trim()),
      (t) => t !== ""
    );
  });

/**
 * What the record in `file` says of `token`: whether there is a record, and the trade that gave the
 * token, or none when the record is another token's or cannot be read.
 */
export const tradeOf = (file: string, token: Option.Option<string>) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;

    const text = yield* fs.readFileString(file).pipe(
      Effect.asSome,
      Effect.catchIf(
        ({ reason }) => reason._tag === "NotFound",
        () => Effect.succeedNone
      ),
      Effect.orElseSucceed(() => Option.some(""))
    );

    return {
      recorded: Option.isSome(text),
      traded: Option.filter(
        Option.flatMap(text, Schema.decodeUnknownOption(Traded)),
        ({ tokenSha256 }) =>
          Option.exists(token, (held) => sha256(held) === tokenSha256)
      ),
    };
  });

/**
 * The join token in `file`, when `hub` is the one that gave it, so no other hub is ever sent it. The
 * record beside it says which hub that is. `unrecorded` answers for a token from before there was a
 * record.
 */
export const tokenFor = (hub: string, file: string, unrecorded = true) =>
  Effect.gen(function* () {
    const held = yield* readToken(file);
    const { recorded, traded } = yield* tradeOf(tradedFile(file), held);

    return Option.filter(held, () =>
      recorded
        ? Option.exists(traded, (record) => record.hub === hub)
        : unrecorded
    );
  });

/**
 * Trades a one-time code as `tradeCode` does, and saves the token to `file`, with the record of the
 * trade written before it. Gives the name the hub knows this machine by, or none when the token
 * saved is the one this very code gave, so the same command twice spends no code.
 */
export const joinHub = (hub: string, code: string, file: string) =>
  Effect.gen(function* () {
    const { traded } = yield* tradeOf(tradedFile(file), yield* readToken(file));

    const spentHere = Option.exists(
      traded,
      (record) => record.hub === hub && record.codeSha256 === sha256(code)
    );

    if (spentHere) {
      return Option.none<string>();
    }

    const { name, token } = yield* tradeCode(hub, code);

    const record = Schema.encodeSync(Traded)({
      hub,
      codeSha256: sha256(code),
      tokenSha256: sha256(token),
    });

    yield* writeSecret(tradedFile(file), record).pipe(
      Effect.andThen(writeSecret(file, token)),
      Effect.mapError(() => new JoinFailed({ message: `cannot write ${file}` }))
    );

    return Option.some(name);
  });

const REPORT_MS = 60_000;

const REPORT_LIMIT_MS = 5 * 60_000;

/**
 * The longest frame a machine reads from its hub. A signed request is at most `MAX_BODY_BYTES`, and
 * a character of it takes six at most where the frame carries it.
 */
export const MOST_DOWN_CHARS = 32 * 1024;

/** The longest id of a frame a machine answers, which `MAX_LOG_BYTES` leaves room for. */
export const MOST_ID_CHARS = 200;

/**
 * The most signed requests a machine answers at once. It answers one more with 503, unless it asks
 * to leave, so a machine at work can always be let go of.
 */
export const MOST_ANSWERS = 64;

const MOST_WAITING = 1000;

const BUSY_BODY = JSON.stringify({ error: BUSY });

const Leaving = Schema.fromJsonString(
  Schema.Struct({ do: Schema.Literal("leave") })
);

const waitsItsTurn = (down: Down) =>
  down.ask === "do" &&
  Option.isNone(Schema.decodeUnknownOption(Leaving)(down.body));

const MOST_UNANSWERED_PINGS = 2;

const SILENT: Ended = { kind: "closed", code: 1006, reason: "" };

const FLOODED: Ended = { kind: "closed", code: 1008, reason: "" };

/** The longest a spoke waits before it dials again. */
export const MOST_WAIT_MS = 5 * 60_000;

/** The close code of a socket the hub replaced with a newer one of the same machine. */
export const REPLACED = 4000;

const FIRST_WAIT_MS = 1000;

const backoff = (attempt: number) =>
  Effect.map(Random.next, (r) => {
    const most = Math.min(MOST_WAIT_MS, FIRST_WAIT_MS * 2 ** attempt);

    return Math.round(most / 2 + (r * most) / 2);
  });

type Event =
  | { readonly kind: "opened" }
  | { readonly kind: "frame"; readonly text: string }
  | { readonly kind: "ended"; readonly end: Ended };

type Outcome =
  | { readonly kind: "no token" }
  | { readonly kind: "ended"; readonly end: Ended; readonly lastedMs: number };

export interface Dialing<RReport, RAnswer> {
  /** The hub's origin, such as https://hub.example.com. */
  readonly hub: string;
  /** The file that holds this machine's join token, read again before each dial. */
  readonly joinFile: string;
  /** The token to dial with, read before each dial, where the record beside `joinFile` is not enough. */
  readonly token?: Effect.Effect<
    Option.Option<string>,
    never,
    FileSystem.FileSystem
  >;
  /** What the lines it says begin with, such as spoke. */
  readonly who: string;
  /** How to join the hub again, said when there is no token or the hub refuses it. */
  readonly rejoin: string;
  /**
   * The report to send, as its frame, given how long in milliseconds the hub took to answer the
   * last report it answered on this socket, or null before it has answered one.
   */
  readonly report: (
    hubMs: number | null
  ) => Effect.Effect<string, never, RReport>;
  /** A frame to send right after each report, such as the machine's inventory. */
  readonly afterReport?: Effect.Effect<string, never, RReport>;
  readonly answer: (down: Down) => Effect.Effect<Up, never, RAnswer>;
  /**
   * What else to send while a socket is open, taken one at a time from each after its first report:
   * a frame as it is, or a reason to send the report again now.
   */
  readonly pushed?: readonly Effect.Effect<Pushed>[];
  /** Told true when the hub takes a socket, and false before the first dial and once one is gone. */
  readonly connected?: (now: boolean) => Effect.Effect<void, never, RReport>;
}

interface Answering {
  readonly scope: Scope.Scope;
  going: number;
}

const session = <RReport, RAnswer>(
  options: Dialing<RReport, RAnswer>,
  token: string,
  say: (line: string) => Effect.Effect<void>,
  answering: Answering
) =>
  Effect.gen(function* () {
    const http = yield* Http;
    const events = yield* Queue.unbounded<Event>();
    let waiting = 0;
    const url = `${options.hub.replace(/^http/u, "ws")}/api/spoke`;
    let unansweredPings: number | undefined;

    const line = yield* Effect.acquireRelease(
      http.dial(
        url,
        { headers: { authorization: `Bearer ${token}` } },
        {
          opened: () => {
            Queue.offerUnsafe(events, { kind: "opened" });
          },
          frame: (text) => {
            if (unansweredPings !== undefined) {
              unansweredPings = 0;
            }

            if (waiting === MOST_WAITING) {
              Queue.offerUnsafe(events, { kind: "ended", end: FLOODED });
            } else if (text.length <= MOST_DOWN_CHARS) {
              waiting += 1;
              Queue.offerUnsafe(events, { kind: "frame", text });
            }
          },
          ponged: () => {
            unansweredPings = 0;
          },
          ended: (end) => {
            Queue.offerUnsafe(events, { kind: "ended", end });
          },
        }
      ),
      (dialed) =>
        Effect.sync(() => {
          dialed.close();
        })
    );

    const send = (text: string) =>
      Effect.sync(() => {
        line.send(text);
      });

    let openedAt: number | undefined;
    let unanswered: readonly number[] = [];
    let hubMs: number | null = null;

    const made = <A>(making: Effect.Effect<A, never, RReport>) =>
      making.pipe(
        Effect.timeoutOption(REPORT_LIMIT_MS),
        Effect.catchDefect(() => Effect.succeedNone),
        Effect.tap((frame) =>
          Option.isSome(frame)
            ? Effect.void
            : say(
                `${options.who}: could not read all of this machine for its report, so it tries again in a minute`
              )
        )
      );

    const reportNow = Effect.gen(function* () {
      const frame = yield* options.report(hubMs);
      const { steady } = yield* moment;
      unanswered = [
        ...unanswered.filter((sentAt) => steady - sentAt < REPORT_MS),
        steady,
      ];
      yield* send(frame);
    });

    const report = Effect.gen(function* () {
      yield* made(reportNow);

      if (options.afterReport !== undefined) {
        const frame = yield* made(options.afterReport);

        if (Option.isSome(frame)) {
          yield* send(frame.value);
        }
      }
    });

    const answer = (down: Down) =>
      Effect.suspend(() => {
        if (!waitsItsTurn(down)) {
          return options.answer(down);
        }

        if (answering.going === MOST_ANSWERS) {
          return Effect.succeed<Up>({
            id: down.id,
            status: 503,
            body: BUSY_BODY,
          });
        }

        answering.going += 1;

        return options.answer(down).pipe(
          Effect.ensuring(
            Effect.sync(() => {
              answering.going -= 1;
            })
          )
        );
      });

    const ping = Effect.suspend(() => {
      if (unansweredPings === MOST_UNANSWERED_PINGS) {
        Queue.offerUnsafe(events, { kind: "ended", end: SILENT });

        return Effect.never;
      }

      if (unansweredPings !== undefined) {
        unansweredPings += 1;
      }

      line.ping();

      return Effect.void;
    });

    const reporting = Effect.forever(
      Effect.sleep(REPORT_MS).pipe(Effect.andThen(ping), Effect.andThen(report))
    );

    const pushing = (options.pushed ?? []).map((next) =>
      Effect.forever(
        Effect.flatMap(next, (pushed) =>
          pushed.kind === "frame" ? send(pushed.text) : report
        )
      )
    );

    for (;;) {
      const event = yield* Queue.take(events);
      waiting -= event.kind === "frame" ? 1 : 0;

      if (event.kind === "ended") {
        const { steady } = yield* moment;

        return {
          kind: "ended",
          end: event.end,
          lastedMs: openedAt === undefined ? 0 : steady - openedAt,
        } satisfies Outcome;
      }

      if (event.kind === "opened") {
        openedAt = (yield* moment).steady;
        yield* say(`${options.who}: reporting to ${options.hub}`);
        yield* options.connected?.(true) ?? Effect.void;
        yield* Effect.forkScoped(
          ping.pipe(
            Effect.andThen(report),
            Effect.andThen(
              Effect.forEach(
                [reporting, ...pushing],
                (each) => Effect.forkScoped(each),
                { discard: true }
              )
            )
          )
        );
      } else if (Option.isSome(Schema.decodeUnknownOption(Heard)(event.text))) {
        const { steady } = yield* moment;
        const [sentAt, ...rest] = unanswered;

        if (sentAt !== undefined) {
          hubMs = steady - sentAt;
          unanswered = rest;
        }
      } else {
        const down = Schema.decodeUnknownOption(Down)(event.text);

        if (Option.isSome(down) && down.value.id.length <= MOST_ID_CHARS) {
          yield* answer(down.value).pipe(
            Effect.flatMap((up) => send(JSON.stringify(up))),
            Effect.forkIn(answering.scope)
          );
        }
      }
    }
  }).pipe(Effect.scoped);

const REFUSED_TOKEN = new Set([401, 403]);

const lost = (hub: string, end: Ended) => {
  if (end.kind === "refused") {
    return `the hub at ${hub} answered ${end.status}`;
  }

  if (end.kind === "unreachable") {
    return `cannot reach the hub at ${hub}`;
  }

  return `lost the hub at ${hub} (${end.code})`;
};

const afterDial = (
  { hub, joinFile, who, rejoin }: Dialing<unknown, unknown>,
  outcome: Outcome,
  attempt: number
) => {
  if (outcome.kind === "no token") {
    return {
      say: `${who}: no join token in ${joinFile}, so this machine cannot report to ${hub}. To join, ${rejoin}`,
      wait: Effect.succeed(MOST_WAIT_MS),
      attempt,
    };
  }

  const { end, lastedMs } = outcome;

  if (end.kind === "refused" && REFUSED_TOKEN.has(end.status)) {
    return {
      say: `${who}: the hub at ${hub} refused this machine's join token. To join again, ${rejoin}`,
      wait: Effect.succeed(MOST_WAIT_MS),
      attempt,
    };
  }

  if (end.kind === "closed" && end.code === REPLACED) {
    return {
      say: `${who}: another connection with this machine's join token took its place at ${hub}, so it waits ${MOST_WAIT_MS / 60_000} minutes before it dials again`,
      wait: Effect.succeed(MOST_WAIT_MS),
      attempt: 0,
    };
  }

  const from = lastedMs >= REPORT_MS ? 0 : attempt;

  return {
    say: `${who}: ${lost(hub, end)}, dialing again`,
    wait: backoff(from),
    attempt: from + 1,
  };
};

/**
 * Holds one socket to the hub for as long as it runs: a report when it opens and each minute after,
 * and an answer to each frame the hub sends. Each report carries how long the hub took to answer
 * the last one it answered on that socket, timed from when it was sent. The hub answers in the
 * order the reports came, so an answer is for the oldest one still without, and one without for a
 * minute is given up on. After the first report, what `pushed` gives goes out as it comes, until
 * the socket drops. A report that cannot be made, or takes minutes, stops none after it. It also
 * pings the hub each minute, just before it makes the report, which the hub's server answers
 * whatever the hub's version. Once it has answered on a socket, two pings in a row with nothing
 * back mean the network lost that socket, which then counts as dropped. A dropped socket is dialed
 * again, sooner at first and later each time it fails, while the requests that came over it go on
 * to their end. A line is said only when it differs from the last.
 */
export const dial = <RReport, RAnswer>(options: Dialing<RReport, RAnswer>) =>
  Effect.gen(function* () {
    const out = yield* Output;
    const answering: Answering = { scope: yield* Effect.scope, going: 0 };
    let said: string | undefined;
    let attempt = 0;

    const say = (line: string) =>
      Effect.suspend(() => {
        if (line === said) {
          return Effect.void;
        }

        said = line;

        return out.log(line);
      });

    yield* options.connected?.(false) ?? Effect.void;

    return yield* Effect.forever(
      Effect.gen(function* () {
        const token = yield* (
          options.token ?? tokenFor(options.hub, options.joinFile)
        );

        const outcome: Outcome = Option.isNone(token)
          ? { kind: "no token" }
          : yield* session(options, token.value, say, answering);

        yield* options.connected?.(false) ?? Effect.void;

        const then = afterDial(options, outcome, attempt);
        yield* say(then.say);
        ({ attempt } = then);
        yield* Effect.sleep(yield* then.wait);
      })
    );
  }).pipe(Effect.scoped);
