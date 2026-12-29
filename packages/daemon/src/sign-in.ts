import { HOME_VARIABLES } from "@devbox/machine/accounts.ts";
import type { AccountDriver } from "@devbox/machine/accounts.ts";
import { Host } from "@devbox/machine/host.ts";
import type { Ran, Talking } from "@devbox/machine/host.ts";
import { Output } from "@devbox/machine/output.ts";
import { expandHome } from "@devbox/machine/paths.ts";
import {
  isPastedCode,
  isSignInAct,
  NO_ACCOUNT_TO_SIGN_IN,
  NO_SIGN_IN,
  offerIn,
  SIGN_IN_MS,
  SIGN_IN_REFUSED,
} from "@devbox/machine/sign-in.ts";
import type {
  Offer,
  SignInFailure,
  SignInState,
} from "@devbox/machine/sign-in.ts";
import { moment } from "@devbox/machine/signed.ts";
import type { Account } from "@devbox/machine/vitals.ts";
import {
  Effect,
  Exit,
  Fiber,
  Option,
  Queue,
  Schema,
  Semaphore,
  Stream,
  SubscriptionRef,
} from "effect";

import { refuse, reply } from "./actions.ts";
import type { Action } from "./actions.ts";
import { plain } from "./redact.ts";
import { isKnownPlace, tagsHere } from "./same-account.ts";
import { t3BaseDir } from "./t3-reader.ts";
import type { AccountPlace, T3Reader } from "./t3-reader.ts";

/** The most sign-ins that wait at once. One more ends the one that has waited longest. */
export const MOST_AT_ONCE = 3;

/** The longest an answer waits for the agent: devboxd 0.2.0 gives up on it after 4 s. */
export const ANSWER_MS = 2500;

/** How long an agent has to print its link. */
export const LINK_MS = 30_000;

/** How long an agent has to say what it makes of a code. */
export const CHECK_MS = 60_000;

const STATUS_MS = 10_000;

const MOST_SAID = 65_536;

const LOOKS_AT_ONCE = 4;

const COMMANDS = {
  claudeAgent: { status: ["auth", "status"], signIn: ["auth", "login"] },
  codex: { status: ["login", "status"], signIn: ["login", "--device-auth"] },
} as const satisfies Record<
  AccountDriver,
  Readonly<Record<"signIn" | "status", readonly string[]>>
>;

type Stage =
  | Exclude<SignInState, { readonly at: "waiting" }>
  | { readonly at: "waiting"; readonly offer: Offer; readonly endsAt: number };

type Event =
  | { readonly kind: "said"; readonly text: string }
  | { readonly kind: "code"; readonly code: string }
  | { readonly kind: "ended"; readonly code: number };

type Login =
  | {
      readonly kind: "in";
      readonly who: string | null;
      readonly hasOrg: boolean;
    }
  | { readonly kind: "out" }
  | { readonly kind: "unknown"; readonly why: SignInFailure };

interface Turn {
  readonly id: string;
  readonly stage: SubscriptionRef.SubscriptionRef<Stage>;
  readonly events: Queue.Queue<Event>;
  readonly fiber: Fiber.Fiber<unknown>;
}

interface Made {
  readonly at: number;
  readonly steady: number;
  readonly who: string | null;
  readonly isSame: boolean;
}

const OUT_OF_TIME = {
  link: "no-link",
  person: "late",
  answer: "ended",
} as const satisfies Record<string, SignInFailure>;

interface Wait {
  for: keyof typeof OUT_OF_TIME;
  endsAt: number;
  said: string;
}

const failed = (why: SignInFailure) =>
  ({ at: "failed", why }) satisfies SignInState;

const isBusy = ({ at }: Stage) => at === "asking" || at === "checking";

const isOver = ({ at }: Stage) => at === "signed-in" || at === "failed";

const told = (stage: Stage, now: number) =>
  stage.at === "waiting"
    ? ({
        at: "waiting",
        ...stage.offer,
        secondsLeft: Math.max(0, Math.ceil((stage.endsAt - now) / 1000)),
      } satisfies SignInState)
    : stage;

const readable = (said: string) => said.split("\n").map(plain).join("\n");

const ClaudeStatus = Schema.fromJsonString(
  Schema.Struct({
    loggedIn: Schema.Boolean,
    email: Schema.optional(Schema.NullOr(Schema.String)),
    orgId: Schema.optional(Schema.NullOr(Schema.String)),
  })
);

const NO_PROGRAM = 127;

const NO_SUCH_FLAG = 2;

const claudeLogin = (stdout: string) =>
  Option.match(Schema.decodeUnknownOption(ClaudeStatus)(stdout), {
    onNone: () => ({ kind: "unknown", why: "old-agent" }) satisfies Login,
    onSome: ({ email = null, loggedIn, orgId = null }) => {
      const login: Login = loggedIn
        ? {
            kind: "in",
            who: email === null ? null : JSON.stringify([email, orgId]),
            hasOrg: orgId !== null && orgId !== "",
          }
        : { kind: "out" };

      return login;
    },
  });

const codexLogin = ({ code, stderr, stdout }: Ran) => {
  if (code === 0) {
    return { kind: "in", who: null, hasOrg: false } satisfies Login;
  }

  return /not logged in/iu.test(`${stdout}${stderr}`)
    ? ({ kind: "out" } satisfies Login)
    : ({ kind: "unknown", why: "old-agent" } satisfies Login);
};

const loginOf = (driver: AccountDriver, ran: Ran) => {
  if (ran.code === NO_PROGRAM) {
    return { kind: "unknown", why: "no-agent" } satisfies Login;
  }

  return driver === "codex" ? codexLogin(ran) : claudeLogin(ran.stdout);
};

const whoToTag = (login: Login) =>
  login.kind === "in" && login.hasOrg ? login.who : null;

/** Whose sign-ins, and where it reads which accounts there are. */
export interface SignInOptions {
  readonly home: string;
  /** What the lines it says begin with, such as spoke. */
  readonly who: string;
  readonly t3Reader: T3Reader;
}

/**
 * Signs the agent accounts of this machine in for a person at the hub. It runs the agent's own
 * command, passes on the link it prints and hands it the code that comes back. The commands wait in
 * this process and end with its scope. Nothing about one is written down.
 *
 * A hub names an account by its id and nothing else: which agent, home and program that is comes from
 * T3 Code's settings here. It starts only for an account whose agent says nobody is signed in. The
 * one exception is an account it signed in itself a moment ago and found to be the same as another.
 *
 * The `t3Reader` it gives calls an account it signed in signed in until T3 Code has looked again. T3
 * Code asks Claude Code every few minutes at most, and only while somebody has it open. What
 * `t3ReaderFor` gives says too which account each is, by a tag for the hub whose key `hubKey` gives.
 */
export const signInsHere = ({ home, t3Reader, who }: SignInOptions) =>
  Effect.gen(function* () {
    const scope = yield* Effect.scope;
    const host = yield* Host;
    const out = yield* Output;
    const starting = yield* Semaphore.make(1);
    const turns = new Map<string, Turn>();
    const made = new Map<string, Made>();

    const placesHere = Effect.flatMap(t3BaseDir(home), t3Reader.places).pipe(
      Effect.provideService(Output, out)
    );

    const envOf = ({ dir, driver }: AccountPlace) => {
      const quiet = { BROWSER: "true", NO_COLOR: "1" };

      return dir === null
        ? quiet
        : { ...quiet, [HOME_VARIABLES[driver]]: expandHome(dir, home) };
    };

    const argvOf = (place: AccountPlace, command: "signIn" | "status") => [
      expandHome(place.program, home),
      ...COMMANDS[place.driver][command],
    ];

    const lookAt = (place: AccountPlace) =>
      Effect.map(
        host.run(argvOf(place, "status"), {
          env: envOf(place),
          limitBytes: MOST_SAID,
          timeoutMs: STATUS_MS,
        }),
        (ran) => loginOf(place.driver, ran)
      );

    const tags = yield* tagsHere((place) =>
      Effect.map(lookAt(place), (login) =>
        login.kind === "unknown" ? Option.none() : Option.some(whoToTag(login))
      )
    );

    const sameAs = (place: AccountPlace, id: string | null) =>
      Effect.gen(function* () {
        if (id === null) {
          return Option.none<string>();
        }

        const others = (yield* placesHere).filter(
          (other) =>
            other.driver === place.driver &&
            other.dir !== place.dir &&
            isKnownPlace(other)
        );

        const looked = yield* Effect.forEach(
          others,
          (other) =>
            Effect.map(lookAt(other), (login) =>
              login.kind === "in" && login.who === id ? [other.id] : []
            ),
          { concurrency: LOOKS_AT_ONCE }
        );

        return Option.fromUndefinedOr(looked.flat()[0]);
      });

    const mayRepeat = (id: string, now: number, login: Login) => {
      const last = made.get(id);

      return (
        last?.isSame === true &&
        login.kind === "in" &&
        login.who === last.who &&
        now - last.steady < SIGN_IN_MS
      );
    };

    const signedIn = (place: AccountPlace, login: Login, isNew: boolean) =>
      Effect.gen(function* () {
        const id = login.kind === "in" ? login.who : null;
        const same = isNew ? yield* sameAs(place, id) : Option.none<string>();
        const { steady, wall } = yield* moment;

        made.set(place.id, {
          steady,
          at: wall,
          who: id,
          isSame: Option.isSome(same),
        });
        yield* tags.learn(place, whoToTag(login));

        return Option.match(same, {
          onNone: () => ({ at: "signed-in" }) satisfies Stage,
          onSome: (other) => ({ at: "signed-in", same: other }) satisfies Stage,
        });
      });

    const refusalAt = (place: AccountPlace) =>
      Effect.gen(function* () {
        const login = yield* lookAt(place);

        if (login.kind === "unknown") {
          return failed(login.why);
        }

        return login.kind === "out" ||
          mayRepeat(place.id, (yield* moment).steady, login)
          ? null
          : yield* signedIn(place, login, false);
      });

    const heard = (
      { driver }: AccountPlace,
      stage: Turn["stage"],
      wait: Wait,
      text: string
    ) =>
      Effect.gen(function* () {
        wait.said += text;

        if (wait.said.length > MOST_SAID) {
          return failed("ended");
        }

        const offer = offerIn(driver, readable(wait.said));

        if (offer === "wrong-link") {
          return failed(offer);
        }

        if (offer !== null && wait.for === "link") {
          wait.for = "person";
          wait.endsAt += SIGN_IN_MS - LINK_MS;
          const { endsAt } = wait;
          yield* SubscriptionRef.set(stage, { at: "waiting", endsAt, offer });
        }

        return null;
      });

    const handedOver = (
      place: AccountPlace,
      agent: Talking,
      wait: Wait,
      code: string
    ) =>
      Effect.gen(function* () {
        const refusal = yield* refusalAt(place);

        if (refusal !== null) {
          return refusal;
        }

        wait.for = "answer";
        wait.endsAt = (yield* moment).steady + CHECK_MS;
        yield* agent.say(`${code}\n`);

        return null;
      });

    const ended = (place: AccountPlace, wait: Wait, code: number) =>
      Effect.gen(function* () {
        const login = yield* lookAt(place);
        const isAsBefore = mayRepeat(place.id, (yield* moment).steady, login);

        if (login.kind === "in" && (code === 0 || !isAsBefore)) {
          return yield* signedIn(place, login, true);
        }

        if (wait.for === "answer") {
          return failed("wrong-code");
        }

        return failed(
          wait.for === "link" && code === NO_SUCH_FLAG ? "old-agent" : "ended"
        );
      });

    const attempt = (
      place: AccountPlace,
      { events, stage }: Pick<Turn, "events" | "stage">
    ) =>
      Effect.gen(function* () {
        const refusal = yield* refusalAt(place);

        if (refusal !== null) {
          return refusal;
        }

        const agent = yield* host.talkTo(argvOf(place, "signIn"), {
          env: envOf(place),
          hear: (text) => {
            Queue.offerUnsafe(events, { kind: "said", text });
          },
        });

        yield* Effect.forkScoped(
          Effect.flatMap(agent.ended, (code) =>
            Queue.offer(events, { code, kind: "ended" })
          )
        );

        const wait: Wait = {
          for: "link",
          endsAt: (yield* moment).steady + LINK_MS,
          said: "",
        };

        const after = (event: Event) => {
          if (event.kind === "said") {
            return heard(place, stage, wait, event.text);
          }

          return event.kind === "code"
            ? handedOver(place, agent, wait, event.code)
            : ended(place, wait, event.code);
        };

        for (;;) {
          const event = yield* Effect.timeoutOption(
            Queue.take(events),
            Math.max(0, wait.endsAt - (yield* moment).steady)
          );

          const last = Option.isNone(event)
            ? failed(OUT_OF_TIME[wait.for])
            : yield* after(event.value);

          if (last !== null) {
            return last;
          }
        }
      }).pipe(Effect.scoped);

    const end = (turn: Turn) => Fiber.interrupt(turn.fiber);

    const isRunning = ({ stage }: Turn) =>
      !isOver(SubscriptionRef.getUnsafe(stage));

    const start = (place: AccountPlace) =>
      Effect.gen(function* () {
        const { id } = place;
        const stage = yield* SubscriptionRef.make<Stage>({ at: "asking" });
        const events = yield* Queue.unbounded<Event>();
        const before = turns.get(id);
        turns.delete(id);
        const running = [...turns.values()].filter(isRunning);

        const ending = [
          ...(before === undefined ? [] : [before]),
          ...running.slice(0, Math.max(0, running.length - MOST_AT_ONCE + 1)),
        ];

        const fiber = yield* Effect.forEach(ending, end, {
          discard: true,
          concurrency: "unbounded",
        }).pipe(
          Effect.andThen(
            out.log(`${who}: the hub asked to sign the agent account ${id} in`)
          ),
          Effect.andThen(attempt(place, { events, stage })),
          Effect.onExit((exit) =>
            Effect.gen(function* () {
              const last = Exit.isSuccess(exit)
                ? exit.value
                : failed("stopped");

              const how =
                last.at === "failed"
                  ? `is not signed in: ${last.why}`
                  : "is signed in";

              yield* SubscriptionRef.set(stage, last);
              yield* out.log(`${who}: the agent account ${id} ${how}`);
            })
          ),
          Effect.forkIn(scope)
        );

        const turn = { events, fiber, id, stage } satisfies Turn;
        turns.set(id, turn);

        return turn;
      }).pipe(starting.withPermits(1));

    const answer = ({ stage }: Turn) =>
      Effect.gen(function* () {
        yield* SubscriptionRef.changes(stage).pipe(
          Stream.filter((now) => !isBusy(now)),
          Stream.runHead,
          Effect.timeoutOption(ANSWER_MS)
        );

        return reply(200, {
          signIn: told(
            yield* SubscriptionRef.get(stage),
            (yield* moment).steady
          ),
        });
      });

    const signIn: Action = ({ fields: { act, name = "", token } }) =>
      Effect.gen(function* () {
        if (
          !isSignInAct(act) ||
          (act === "code") !== (token !== undefined) ||
          (token !== undefined && !isPastedCode(token))
        ) {
          return refuse(400, SIGN_IN_REFUSED);
        }

        if (act === "start") {
          const place = (yield* placesHere).find(({ id }) => id === name);

          return place === undefined || place.home === "own"
            ? refuse(404, NO_ACCOUNT_TO_SIGN_IN)
            : yield* answer(yield* start(place));
        }

        const turn = turns.get(name);

        if (turn === undefined) {
          return refuse(404, NO_SIGN_IN);
        }

        if (token !== undefined) {
          const wasTaken = yield* SubscriptionRef.modify(turn.stage, (now) =>
            now.at === "waiting" && now.offer.driver === "claudeAgent"
              ? [true, { at: "checking" } satisfies Stage]
              : [false, now]
          );

          if (wasTaken) {
            yield* Queue.offer(turn.events, { code: token, kind: "code" });
          }
        }

        const { at } = yield* SubscriptionRef.get(turn.stage);

        if (act === "stop" && at !== "checking") {
          yield* Effect.forkIn(end(turn), scope);
          yield* SubscriptionRef.changes(turn.stage).pipe(
            Stream.filter(isOver),
            Stream.runHead,
            Effect.timeoutOption(ANSWER_MS)
          );
        }

        return yield* answer(turn);
      });

    const isNews = (account: Account) => {
      const at = made.get(account.id)?.at;

      return (
        at !== undefined &&
        (account.checkedAt === null || Date.parse(account.checkedAt) < at)
      );
    };

    const reader: T3Reader = {
      ...t3Reader,
      accounts: (baseDir) =>
        Effect.map(
          t3Reader.accounts(baseDir),
          Option.map((found) => ({
            ...found,
            on: found.on.map((account) =>
              isNews(account) ? { ...account, signedIn: true } : account
            ),
          }))
        ),
    };

    return {
      signIn,
      t3Reader: reader,
      t3ReaderFor: (hubKey: () => string | undefined) =>
        tags.tagged(reader, hubKey),
    };
  });
