import { BindHost } from "@devbox/machine/config.ts";
import { Locations } from "@devbox/machine/locations.ts";
import { snapshotFlags } from "@devbox/machine/machines.ts";
import { Output } from "@devbox/machine/output.ts";
import { requestOf } from "@devbox/machine/signed.ts";
import {
  AGENT_PROTOCOL,
  FromAgent,
  ToAgent,
  WORKSPACE_SOCKET,
} from "@devbox/machine/workspace.ts";
import { Clock, Effect, Option, Queue, Schema } from "effect";
import { Command, Flag } from "effect/cli";
import { constVoid } from "effect/Function";

import { actionsHere, NOT_DONE, refuse } from "./actions.ts";
import type { Action } from "./actions.ts";
import { halfHere } from "./report.ts";
import type { HalfOptions } from "./report.ts";
import { devboxHere } from "./spoke.ts";

/** How often the agent sends devboxd its half. */
export const HALF_MS = 60_000;

/** The longest the agent waits before it dials devboxd again. */
export const MOST_WAIT_MS = 15_000;

const FIRST_WAIT_MS = 1000;

const waitAfter = (attempt: number) =>
  Math.min(MOST_WAIT_MS, FIRST_WAIT_MS * 2 ** attempt);

const HELLO = Schema.encodeSync(FromAgent)({
  kind: "hello",
  protocol: AGENT_PROTOCOL,
});

type Event =
  | { readonly kind: "line"; readonly text: string }
  | { readonly kind: "closed" };

interface Line {
  readonly send: (text: string) => void;
  readonly close: () => void;
}

const connectLines = (socket: string, offer: (event: Event) => void) =>
  Effect.tryPromise(async () => {
    const decoder = new TextDecoder();
    let buffered = "";
    let pending = Buffer.alloc(0);
    let closed = false;

    const flush = (to: Bun.Socket) => {
      if (pending.length > 0) {
        pending = pending.subarray(Math.max(to.write(pending), 0));
      }
    };

    const ended = () => {
      closed = true;
      offer({ kind: "closed" });
    };

    const connection = await Bun.connect({
      unix: socket,
      socket: {
        data: (_, chunk) => {
          buffered += decoder.decode(chunk, { stream: true });
          const lines = buffered.split("\n");
          buffered = lines.pop() ?? "";

          for (const text of lines) {
            offer({ kind: "line", text });
          }
        },
        drain: flush,
        end: (from) => {
          from.end();
          ended();
        },
        close: ended,
        error: ended,
      },
    });

    return {
      send: (text) => {
        if (!closed) {
          pending = Buffer.concat([pending, Buffer.from(`${text}\n`)]);
          flush(connection);
        }
      },
      close: () => {
        connection.end();
      },
    } satisfies Line;
  });

const answerOf = (actions: ReadonlyMap<string, Action>, asked: ToAgent) =>
  Effect.gen(function* () {
    const request = requestOf(asked.body);
    const action = Option.flatMapNullishOr(request, (r) => actions.get(r.do));

    const replied =
      Option.isNone(request) || Option.isNone(action)
        ? refuse(
            400,
            Option.isNone(request)
              ? "the body is not a signed request"
              : NOT_DONE
          )
        : yield* action.value({
            fields: request.value.fields,
            key: asked.key,
            via: "socket",
            hubUrl: Option.some(asked.hubUrl),
          });

    return Schema.encodeSync(FromAgent)({
      id: asked.id,
      status: replied.status,
      body: JSON.stringify(replied.body),
    });
  });

/** What `devbox workspace` runs: the half it reads, and the socket devboxd listens on. */
export interface AgentOptions extends HalfOptions {
  readonly socket: string;
}

/**
 * Holds one connection to devboxd for as long as it runs: its hello first, then its half at once
 * and each minute after, and an answer to each request devboxd forwards, which keeps going when the
 * connection drops before it is sent. A connection that cannot be made or drops is made again after
 * 1 s, then 2, 4, 8 and at most 15, and after 1 s again once one lasted a minute.
 */
export const agent = (options: AgentOptions) =>
  Effect.gen(function* () {
    const out = yield* Output;
    const answers = yield* Effect.scope;

    const all = yield* actionsHere({
      home: options.home,
      who: "workspace",
      untrust: constVoid,
    });

    const actions: ReadonlyMap<string, Action> = new Map(
      [...all].filter(([name]) => name !== "leave")
    );

    let said: string | undefined;

    const say = (line: string) =>
      Effect.suspend(() => {
        if (line === said) {
          return Effect.void;
        }

        said = line;

        return out.log(line);
      });

    const sendHalf = (line: Line) =>
      Effect.flatMap(halfHere(options), (half) =>
        Option.match(half, {
          onNone: () =>
            say(
              "workspace: the half is longer than devboxd takes even without its runs, so it sent none"
            ),
          onSome: (text) =>
            Effect.sync(() => {
              line.send(text);
            }),
        })
      );

    const session = Effect.gen(function* () {
      const events = yield* Queue.unbounded<Event>();

      const line = yield* Effect.acquireRelease(
        connectLines(options.socket, (event) => {
          Queue.offerUnsafe(events, event);
        }),
        (opened) => Effect.sync(opened.close)
      );

      const openedAt = yield* Clock.currentTimeMillis;
      line.send(HELLO);
      yield* say(`workspace: connected to devboxd at ${options.socket}`);
      yield* Effect.forkScoped(
        Effect.forever(
          sendHalf(line).pipe(Effect.andThen(Effect.sleep(HALF_MS)))
        )
      );

      for (;;) {
        const event = yield* Queue.take(events);

        if (event.kind === "closed") {
          return (yield* Clock.currentTimeMillis) - openedAt;
        }

        const asked = Schema.decodeUnknownOption(ToAgent)(event.text);

        if (Option.isSome(asked)) {
          yield* answerOf(actions, asked.value).pipe(
            Effect.flatMap((text) =>
              Effect.sync(() => {
                line.send(text);
              })
            ),
            Effect.forkIn(answers)
          );
        }
      }
    }).pipe(Effect.scoped, Effect.option);

    let attempt = 0;

    return yield* Effect.forever(
      Effect.gen(function* () {
        const lasted = yield* session;

        if (Option.exists(lasted, (ms) => ms >= HALF_MS)) {
          attempt = 0;
        }

        yield* say(
          Option.isSome(lasted)
            ? `workspace: lost devboxd at ${options.socket}, dialing again`
            : `workspace: cannot reach devboxd at ${options.socket}, dialing again`
        );
        yield* Effect.sleep(waitAfter(attempt));
        attempt += 1;
      })
    );
  }).pipe(Effect.scoped);

/** `devbox workspace`, which reports `version` as the devbox it runs. */
export const workspace = (version: string) =>
  Command.make(
    "workspace",
    {
      t3: snapshotFlags.t3,
      t3Port: snapshotFlags.t3Port,
      t3Host: Flag.String("t3-host").pipe(
        Flag.withDescription(
          "address T3 Code answers on here (default 127.0.0.1)"
        ),
        Flag.withSchema(BindHost),
        Flag.withDefault("127.0.0.1")
      ),
      socket: Flag.String("socket").pipe(
        Flag.withDescription(
          `the socket devboxd takes the workspace on (default ${WORKSPACE_SOCKET})`
        ),
        Flag.withDefault(WORKSPACE_SOCKET)
      ),
    },
    ({ t3, t3Port, t3Host, socket }) =>
      Effect.gen(function* () {
        const { home } = yield* Locations;
        const devbox = yield* devboxHere(version);

        return yield* agent({ socket, home, devbox, t3, t3Port, t3Host });
      })
  ).pipe(
    Command.withDescription(
      "Answer devboxd for this user: send it what only this user can read each minute, and take the requests it forwards from a hub it verified"
    )
  );
