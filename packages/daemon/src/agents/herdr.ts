import path from "node:path";

import { Config, Effect, FileSystem, Option, Schema } from "effect";

import { readable } from "./said.ts";
import type { Said, Status } from "./said.ts";

const ASK_MS = 1500;
const ASKS_AT_ONCE = 8;
const MOST_PANES = 200;
const MOST_ANSWER_BYTES = 4 * 1024 * 1024;

const Text = Schema.optional(Schema.NullOr(Schema.String));

const Agent = Schema.Struct({
  agent: Schema.String,
  agent_status: Text,
  cwd: Text,
  foreground_cwd: Text,
  name: Text,
  title: Text,
  pane_id: Schema.String,
  workspace_id: Text,
});

const Snapshot = Schema.fromJsonString(
  Schema.Struct({
    result: Schema.Struct({
      snapshot: Schema.Struct({
        agents: Schema.Array(Schema.Unknown),
        workspaces: Schema.optional(Schema.Array(Schema.Unknown)),
      }),
    }),
  })
);

const Workspace = Schema.Struct({
  workspace_id: Schema.String,
  label: Text,
});

const Running = Schema.fromJsonString(
  Schema.Struct({
    result: Schema.Struct({
      process_info: Schema.Struct({
        foreground_processes: Schema.Array(
          Schema.Struct({ pid: Schema.Number })
        ),
      }),
    }),
  })
);

const STATUSES: ReadonlyMap<string, Status> = new Map([
  ["blocked", "waiting"],
  ["working", "running"],
  ["done", "idle"],
  ["idle", "idle"],
]);

/** An agent in a herdr pane. */
export interface HerdrAgent extends Said {
  readonly agent: string;
  readonly folder: string | null;
  /** The label of its workspace. */
  readonly place: string | null;
  /** The pane, and the herdr it is in. */
  readonly key: string;
  /** The processes in front in its pane. */
  readonly pids: readonly number[];
}

const NO_AGENTS: readonly HerdrAgent[] = [];
const NO_PIDS: readonly number[] = [];

const askOnce = (
  socket: string,
  method: string,
  params: Readonly<Record<string, string>>
) =>
  Effect.tryPromise(async (signal) => {
    const chunks: Uint8Array[] = [];
    let size = 0;
    const { promise, resolve } = Promise.withResolvers<string>();

    const done = () => {
      resolve(Buffer.concat(chunks).toString("utf-8"));
    };

    const connection = await Bun.connect({
      unix: socket,
      socket: {
        close: done,
        data: (from, chunk) => {
          chunks.push(Uint8Array.from(chunk));
          size += chunk.byteLength;

          if (chunk.includes("\n") || size > MOST_ANSWER_BYTES) {
            from.end();
            done();
          }
        },
        error: done,
      },
    });

    signal.addEventListener("abort", () => {
      connection.end();
      done();
    });
    connection.write(`${JSON.stringify({ id: "devbox", method, params })}\n`);

    return await promise;
  });

const agentsAt = (socket: string) =>
  Effect.gen(function* () {
    const { result } = yield* Effect.flatMap(
      askOnce(socket, "session.snapshot", {}),
      Schema.decodeUnknownEffect(Snapshot)
    );

    const labels = new Map(
      readable(Workspace, result.snapshot.workspaces ?? []).map((each) => [
        each.workspace_id,
        each.label ?? null,
      ])
    );

    return yield* Effect.forEach(
      readable(Agent, result.snapshot.agents).slice(0, MOST_PANES),
      (each) =>
        askOnce(socket, "pane.process_info", { pane_id: each.pane_id }).pipe(
          Effect.flatMap(Schema.decodeUnknownEffect(Running)),
          Effect.map((ran) =>
            ran.result.process_info.foreground_processes.map(({ pid }) => pid)
          ),
          Effect.orElseSucceed(() => NO_PIDS),
          Effect.map(
            (pids) =>
              ({
                pids,
                agent: each.agent,
                folder: each.foreground_cwd ?? each.cwd ?? null,
                key: [socket, each.pane_id].join("\n"),
                place: labels.get(each.workspace_id ?? "") ?? null,
                status: STATUSES.get(each.agent_status ?? "") ?? null,
                title: each.name ?? each.title ?? null,
                updatedAt: null,
              }) satisfies HerdrAgent
          )
        ),
      { concurrency: ASKS_AT_ONCE }
    );
  }).pipe(
    Effect.timeoutOption(ASK_MS),
    Effect.map(Option.getOrElse(() => NO_AGENTS)),
    Effect.catchCause(() => Effect.succeed(NO_AGENTS))
  );

/**
 * The agents herdr knows, in each of its sessions that runs. It asks herdr's own socket two questions,
 * each on a connection of its own, since herdr closes one after its answer. It takes no terminal's
 * title, which a shell may set to the user and the path.
 */
export const herdrAgents = (home: string) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;

    const config = Option.getOrElse(
      yield* Effect.orDie(Config.option(Config.String("XDG_CONFIG_HOME"))),
      () => path.join(home, ".config")
    );

    const dir = path.join(config, "herdr");
    const sessions = path.join(dir, "sessions");

    const names = yield* fs
      .readDirectory(sessions)
      .pipe(Effect.orElseSucceed(() => []));

    const found = yield* Effect.forEach(
      [dir, ...names.map((name) => path.join(sessions, name))].map((each) =>
        path.join(each, "herdr.sock")
      ),
      (socket) =>
        Effect.flatMap(
          fs.exists(socket).pipe(Effect.orElseSucceed(() => false)),
          (isThere) => (isThere ? agentsAt(socket) : Effect.succeed(NO_AGENTS))
        ),
      { concurrency: ASKS_AT_ONCE }
    );

    return found.flat();
  });
