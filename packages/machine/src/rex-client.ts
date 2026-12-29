import path from "node:path";

import {
  Config,
  DateTime,
  Deferred,
  Effect,
  Option,
  Queue,
  Schema,
} from "effect";

import packageJson from "../package.json" with { type: "json" };
import { Host } from "./host.ts";
import { Http } from "./http.ts";
import { dnsKey } from "./vitals.ts";
import type { ProgramState, Rex } from "./vitals.ts";

export const REX_PROTOCOL = "rex.control.v1";

export const MOST_BLOCKS = 20;

const REX_MS = 1500;

const TERMINAL = "com.superlogical.terminal";

type NoArgs = Readonly<Record<string, never>>;

export type BlockRead = "process" | "program_status";

export type RexCall =
  | { readonly method: "server.version"; readonly payload: NoArgs }
  | { readonly method: "server.status"; readonly payload: NoArgs }
  | { readonly method: "session.list"; readonly payload: NoArgs }
  | {
      readonly method: "session.attach_all";
      readonly payload: { readonly event_scope: "session" };
    }
  | {
      readonly method: "session.list_blocks";
      readonly payload: { readonly session_id: string };
    }
  | {
      readonly method: "block.method";
      readonly payload: {
        readonly session_id: string;
        readonly block_id: string;
        readonly method: BlockRead;
        readonly args: NoArgs;
      };
    };

export const rexRequest = (id: string, call: RexCall) =>
  JSON.stringify({ type: "request", id, ...call });

const HELLO = JSON.stringify({
  type: "hello",
  api_revision: 24,
  client: { kind: "other", name: "devbox", version: packageJson.version },
});

const Incoming = Schema.fromJsonString(
  Schema.Union([
    Schema.Struct({
      type: Schema.Literal("welcome"),
      protocol: Schema.Literal(REX_PROTOCOL),
    }),
    Schema.Struct({
      type: Schema.Literal("response"),
      id: Schema.String,
      payload: Schema.optional(Schema.Unknown),
    }),
  ])
);

const Version = Schema.Struct({ rex_version: Schema.String });

const Status = Schema.Struct({
  started_at: Schema.String,
  tailscale: Schema.optional(
    Schema.Struct({
      dns_name: Schema.optional(Schema.String),
      https: Schema.optional(
        Schema.Struct({
          state: Schema.String,
          url: Schema.optional(Schema.String),
        })
      ),
    })
  ),
});

type Status = typeof Status.Type;

const Sessions = Schema.Struct({
  sessions: Schema.NullOr(
    Schema.Array(
      Schema.Struct({
        session_id: Schema.String,
        label: Schema.optional(Schema.String),
      })
    )
  ),
});

const Attached = Schema.Struct({});

const Blocks = Schema.Struct({
  blocks: Schema.NullOr(
    Schema.Array(
      Schema.Struct({
        block_id: Schema.NullOr(Schema.String),
        creator_name: Schema.optional(Schema.String),
      })
    )
  ),
});

const Process = Schema.Struct({
  name: Schema.String,
  pid: Schema.optional(Schema.Unknown),
});

const pidIn = Schema.decodeUnknownOption(Schema.Number);

const Processes = Schema.Struct({
  foreground: Schema.optional(Schema.NullOr(Process)),
  child: Schema.optional(Schema.NullOr(Process)),
});

const Statuses = Schema.Struct({
  records: Schema.Array(
    Schema.Struct({
      state: Schema.String,
      app: Schema.optional(Schema.String),
      effective_app: Schema.optional(Schema.String),
    })
  ),
});

const STATES: ReadonlyMap<string, ProgramState> = new Map([
  ["idle", "idle"],
  ["working", "working"],
  ["done", "done"],
  ["blocked", "blocked"],
  ["error", "failed"],
]);

type Event =
  | { readonly kind: "opened" }
  | { readonly kind: "frame"; readonly text: string }
  | { readonly kind: "ended" };

type Answer = Deferred.Deferred<Option.Option<unknown>>;

const connect = (url: string) =>
  Effect.gen(function* () {
    const http = yield* Http;
    const events = yield* Queue.unbounded<Event>();

    const line = yield* Effect.acquireRelease(
      http.dial(
        url,
        { protocol: REX_PROTOCOL },
        {
          opened: () => {
            Queue.offerUnsafe(events, { kind: "opened" });
          },
          frame: (text) => {
            Queue.offerUnsafe(events, { kind: "frame", text });
          },
          ended: () => {
            Queue.offerUnsafe(events, { kind: "ended" });
          },
        }
      ),
      (dialed) =>
        Effect.sync(() => {
          dialed.close();
        })
    );

    const welcomed: Effect.Effect<boolean> = Effect.flatMap(
      Queue.take(events),
      (event) => {
        if (event.kind === "ended") {
          return Effect.succeed(false);
        }

        if (event.kind === "opened") {
          line.send(HELLO);

          return welcomed;
        }

        return Option.exists(
          Schema.decodeUnknownOption(Incoming)(event.text),
          (message) => message.type === "welcome"
        )
          ? Effect.succeed(true)
          : welcomed;
      }
    );

    if (!(yield* welcomed)) {
      return Option.none();
    }

    const pending = new Map<string, Answer>();

    const deliver = (event: Event) => {
      if (event.kind === "ended") {
        for (const answer of pending.values()) {
          Deferred.doneUnsafe(answer, Effect.succeed(Option.none()));
        }

        pending.clear();

        return;
      }

      if (event.kind === "frame") {
        Option.map(
          Schema.decodeUnknownOption(Incoming)(event.text),
          (message) => {
            const answer =
              message.type === "response" ? pending.get(message.id) : undefined;

            if (answer !== undefined && message.type === "response") {
              pending.delete(message.id);
              Deferred.doneUnsafe(
                answer,
                Effect.succeed(Option.fromUndefinedOr(message.payload))
              );
            }
          }
        );
      }
    };

    yield* Effect.forkScoped(
      Effect.forever(
        Effect.flatMap(Queue.take(events), (event) =>
          Effect.sync(() => {
            deliver(event);
          })
        )
      )
    );

    let sent = 0;

    return Option.some(<A>(call: RexCall, reply: Schema.Decoder<A>) =>
      Effect.gen(function* () {
        sent += 1;
        const id = String(sent);
        const answer: Answer = yield* Deferred.make<Option.Option<unknown>>();
        pending.set(id, answer);
        line.send(rexRequest(id, call));
        const payload = yield* Deferred.await(answer);

        return yield* Effect.fromOption(
          Option.flatMap(payload, Schema.decodeUnknownOption(reply))
        );
      })
    );
  });

type Call = <A>(
  call: RexCall,
  reply: Schema.Decoder<A>
) => Effect.Effect<A, unknown>;

const NO_ARGS: NoArgs = {};

const blockRead = (sessionId: string, blockId: string, method: BlockRead) =>
  ({
    method: "block.method",
    payload: {
      method,
      session_id: sessionId,
      block_id: blockId,
      args: NO_ARGS,
    },
  }) satisfies RexCall;

const programOf = (call: Call, sessionId: string, blockId: string) =>
  Effect.gen(function* () {
    const [processes, statuses] = yield* Effect.all(
      [
        Effect.option(
          call(blockRead(sessionId, blockId, "process"), Processes)
        ),
        Effect.option(
          call(blockRead(sessionId, blockId, "program_status"), Statuses)
        ),
      ],
      { concurrency: 2 }
    );

    const record = Option.flatMap(statuses, (s) =>
      Option.fromUndefinedOr(s.records[0])
    );

    return Option.map(
      Option.flatMap(processes, (p) =>
        Option.fromNullishOr(p.foreground ?? p.child)
      ),
      (running) => ({
        pid: Option.getOrNull(pidIn(running.pid)),
        program: {
          block: blockId,
          name: path.basename(running.name),
          status: Option.match(record, {
            onNone: () => null,
            onSome: (r) => STATES.get(r.state) ?? "idle",
          }),
          app: Option.getOrNull(
            Option.flatMap(record, (r) =>
              Option.fromUndefinedOr(r.effective_app ?? r.app)
            )
          ),
        },
      })
    );
  });

const terminalsIn = (call: Call, sessionId: string) =>
  call(
    { method: "session.list_blocks", payload: { session_id: sessionId } },
    Blocks
  ).pipe(
    Effect.map(({ blocks }) =>
      (blocks ?? []).flatMap((b) =>
        b.block_id !== null && b.creator_name === TERMINAL
          ? [{ sessionId, blockId: b.block_id }]
          : []
      )
    ),
    Effect.orElseSucceed(() => [])
  );

const hostOf = (url: string) => {
  try {
    return new URL(url).hostname;
  } catch {
    return null;
  }
};

const dnsNameOf = (status: Status) => {
  const name =
    status.tailscale?.dns_name ??
    (status.tailscale?.https?.url === undefined
      ? null
      : hostOf(status.tailscale.https.url));

  return name === null || name === "" ? null : dnsKey(name);
};

/** Rex on this machine, and the block each process in its terminals runs in, by its pid. */
export interface RexHere {
  readonly rex: Rex;
  readonly blocks: ReadonlyMap<number, string>;
}

const read = (url: string, addressOf: (status: Status) => string | null) =>
  Effect.gen(function* () {
    const connected = yield* connect(url);

    if (Option.isNone(connected)) {
      return Option.none<RexHere>();
    }

    const call: Call = connected.value;
    const none = { payload: NO_ARGS } as const;

    const [version, status, listed] = yield* Effect.all(
      [
        call({ method: "server.version", ...none }, Version),
        call({ method: "server.status", ...none }, Status),
        call({ method: "session.list", ...none }, Sessions),
      ],
      { concurrency: "unbounded" }
    );

    const startedAt = yield* Effect.fromOption(
      DateTime.make(status.started_at)
    );

    const sessions = listed.sessions ?? [];

    yield* Effect.ignore(
      call(
        { method: "session.attach_all", payload: { event_scope: "session" } },
        Attached
      )
    );

    const terminals = yield* Effect.forEach(
      sessions.slice(0, MOST_BLOCKS),
      (s) => terminalsIn(call, s.session_id),
      { concurrency: "unbounded" }
    );

    const chosen = terminals.flat().slice(0, MOST_BLOCKS);

    const programs = yield* Effect.forEach(
      chosen,
      (t) =>
        Effect.map(programOf(call, t.sessionId, t.blockId), (found) =>
          Option.toArray(found).map((each) => ({
            ...each,
            sessionId: t.sessionId,
          }))
        ),
      { concurrency: "unbounded" }
    ).pipe(Effect.map((each) => each.flat()));

    const rex = {
      version: version.rex_version,
      startedAt: DateTime.formatIso(startedAt),
      sessions: sessions.map((s) => ({
        id: s.session_id,
        label: s.label ?? null,
        programs: programs.flatMap((p) =>
          p.sessionId === s.session_id ? [p.program] : []
        ),
      })),
      address: addressOf(status),
      dnsName: dnsNameOf(status),
    } satisfies Rex;

    return Option.some({
      rex,
      blocks: new Map(
        programs.flatMap(({ pid, program }) =>
          pid === null ? [] : [[pid, program.block] as const]
        )
      ),
    } satisfies RexHere);
  }).pipe(
    Effect.scoped,
    Effect.timeoutOption(REX_MS),
    Effect.map(Option.flatten),
    Effect.catchCause(() => Effect.succeed(Option.none<RexHere>()))
  );

export const rexAt = (dns: string) =>
  Effect.map(
    read(`wss://${dns}/api/control`, () => `https://${dns}`),
    Option.match({ onNone: () => null, onSome: ({ rex }) => rex })
  );

const tailnetAddress = (status: Status) => {
  const https = status.tailscale?.https;

  return https?.state === "available" ? (https.url ?? null) : null;
};

const env = (name: string) => Effect.orDie(Config.option(Config.String(name)));

export const rexSockets = (home: string) =>
  Effect.gen(function* () {
    const host = yield* Host;
    const own = yield* env("REX_RUNTIME_DIR");
    const runtime = yield* env("XDG_RUNTIME_DIR");
    const state = yield* env("XDG_STATE_HOME");

    const dirs = Option.match(own, {
      onSome: (dir) => [dir],
      onNone: () => [
        ...Option.toArray(Option.map(runtime, (dir) => path.join(dir, "rex"))),
        `/run/user/${host.uid}/rex`,
        path.join(
          Option.getOrElse(state, () => path.join(home, ".local", "state")),
          "rex",
          "run"
        ),
      ],
    });

    return [...new Set(dirs.map((dir) => path.join(dir, "server.sock")))];
  });

/** What Rex on this machine says and which process each of its terminals runs, or null while none answers. */
export const rexHere = (home: string) =>
  Effect.gen(function* () {
    for (const socket of yield* rexSockets(home)) {
      const rex = yield* read(
        `ws+unix://${socket}:/api/control`,
        tailnetAddress
      );

      if (Option.isSome(rex)) {
        return rex.value;
      }
    }

    return null;
  });
