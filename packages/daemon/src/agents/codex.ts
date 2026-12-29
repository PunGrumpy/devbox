import path from "node:path";

import { Http } from "@devbox/machine/http.ts";
import { Effect, FileSystem, Option, Queue, Schema } from "effect";

import { isoOf } from "./said.ts";
import type { AgentHome, Said, Status } from "./said.ts";

const ASK_MS = 1500;
const MOST_LOADED = 200;

const T3_CODE = /^t3/iu;

const Incoming = Schema.fromJsonString(
  Schema.Struct({
    id: Schema.optional(Schema.Unknown),
    result: Schema.optional(Schema.Unknown),
  })
);

const Loaded = Schema.Struct({ data: Schema.Array(Schema.String) });

const Read = Schema.Struct({
  thread: Schema.Struct({
    id: Schema.String,
    cwd: Schema.optional(Schema.NullOr(Schema.String)),
    ephemeral: Schema.optional(Schema.NullOr(Schema.Boolean)),
    name: Schema.optional(Schema.NullOr(Schema.String)),
    originator: Schema.optional(Schema.NullOr(Schema.String)),
    parentThreadId: Schema.optional(Schema.NullOr(Schema.String)),
    status: Schema.Struct({
      type: Schema.String,
      activeFlags: Schema.optional(Schema.Array(Schema.String)),
    }),
    updatedAt: Schema.optional(Schema.NullOr(Schema.Number)),
  }),
});

const WAITING_FLAGS: ReadonlySet<string> = new Set([
  "waitingOnApproval",
  "waitingOnUserInput",
]);

const STATUSES: ReadonlyMap<string, Status> = new Map([
  ["active", "running"],
  ["systemError", "failed"],
  ["idle", "idle"],
]);

const statusOf = ({
  activeFlags = [],
  type,
}: (typeof Read.Type)["thread"]["status"]) =>
  type === "active" && activeFlags.some((flag) => WAITING_FLAGS.has(flag))
    ? ("waiting" satisfies Status)
    : (STATUSES.get(type) ?? null);

/** A thread Codex's own background server holds open. It does not say which terminal shows it. */
export interface CodexThread extends Said {
  readonly id: string;
  readonly folder: string | null;
  readonly account: string | null;
}

const isForAnother = ({
  ephemeral,
  originator,
  parentThreadId,
}: (typeof Read.Type)["thread"]) =>
  ephemeral === true ||
  (parentThreadId ?? null) !== null ||
  T3_CODE.test(originator ?? "");

const NO_THREADS: readonly CodexThread[] = [];

type Asked = readonly [
  method: string,
  params: Readonly<Record<string, Schema.Json>>,
];

const asking = (url: string) =>
  Effect.gen(function* () {
    const http = yield* Http;
    const events = yield* Queue.unbounded<string | null>();
    const heard = Effect.flatMap(Queue.take(events), Effect.fromNullishOr);
    let sent = 0;

    const line = yield* Effect.acquireRelease(
      http.dial(
        url,
        {},
        {
          opened: () => {
            Queue.offerUnsafe(events, "");
          },
          frame: (text) => {
            Queue.offerUnsafe(events, text);
          },
          ended: () => {
            Queue.offerUnsafe(events, null);
          },
        }
      ),
      (dialed) =>
        Effect.sync(() => {
          dialed.close();
        })
    );

    yield* heard;

    const tell = (method: string) => {
      line.send(JSON.stringify({ method }));
    };

    const ask = (questions: readonly Asked[]) =>
      Effect.gen(function* () {
        const ids = questions.map(([method, params]) => {
          sent += 1;
          line.send(JSON.stringify({ id: sent, method, params }));

          return sent;
        });

        const answers = new Map<unknown, unknown>();

        while (answers.size < ids.length) {
          const text = yield* heard;

          Option.map(Schema.decodeUnknownOption(Incoming)(text), (answer) => {
            if (ids.some((id) => id === answer.id)) {
              answers.set(answer.id, answer.result);
            }
          });
        }

        return ids.map((id) => answers.get(id));
      });

    return { ask, tell };
  });

const threadsAt = (socket: string, account: string | null) =>
  Effect.gen(function* () {
    const { ask, tell } = yield* asking(`ws+unix://${socket}:/`);

    yield* ask([
      [
        "initialize",
        {
          capabilities: null,
          clientInfo: { name: "devbox", title: "devbox", version: "1" },
        },
      ],
    ]);

    tell("initialized");

    const [listed] = yield* ask([["thread/loaded/list", {}]]);

    const ids = Option.match(Schema.decodeUnknownOption(Loaded)(listed), {
      onNone: () => [],
      onSome: ({ data }) => data.slice(0, MOST_LOADED),
    });

    const read = yield* ask(
      ids.map((threadId) => ["thread/read", { threadId, includeTurns: false }])
    );

    return read.flatMap((answer) =>
      Option.match(Schema.decodeUnknownOption(Read)(answer), {
        onNone: () => [],
        onSome: ({ thread }) =>
          isForAnother(thread)
            ? []
            : [
                {
                  account,
                  id: thread.id,
                  folder: thread.cwd ?? null,
                  status: statusOf(thread.status),
                  title: thread.name ?? null,
                  updatedAt: isoOf((thread.updatedAt ?? Number.NaN) * 1000),
                } satisfies CodexThread,
              ],
      })
    );
  }).pipe(
    Effect.scoped,
    Effect.timeoutOption(ASK_MS),
    Effect.map(Option.getOrElse(() => NO_THREADS)),
    Effect.catchCause(() => Effect.succeed(NO_THREADS))
  );

/**
 * The threads the Codex server of each of `homes` holds open, the one that changed last first. It
 * leaves out a helper's, one Codex keeps for itself, such as to name another, and T3 Code's. It asks
 * nothing where no server listens, and reads no message.
 */
export const codexThreads = (homes: readonly AgentHome[]) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;

    const found = yield* Effect.forEach(
      homes,
      ({ account, dir }) => {
        const socket = path.join(
          dir,
          "app-server-control",
          "app-server-control.sock"
        );

        return Effect.flatMap(
          fs.exists(socket).pipe(Effect.orElseSucceed(() => false)),
          (isThere) =>
            isThere ? threadsAt(socket, account) : Effect.succeed(NO_THREADS)
        );
      },
      { concurrency: "unbounded" }
    );

    return found
      .flat()
      .toSorted((a, b) => (b.updatedAt ?? "").localeCompare(a.updatedAt ?? ""));
  });
