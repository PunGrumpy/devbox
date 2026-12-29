import { Host } from "@devbox/machine/host.ts";
import { orcaBin } from "@devbox/machine/orca.ts";
import { exists } from "@devbox/machine/paths.ts";
import { Effect, Schema } from "effect";

import { isoOf, readable } from "./said.ts";
import type { Said, Status } from "./said.ts";

const ASK_MS = 1500;
const MOST_ANSWER_BYTES = 4 * 1024 * 1024;

const Text = Schema.optional(Schema.NullOr(Schema.String));

const Answer = Schema.fromJsonString(
  Schema.Struct({
    result: Schema.Struct({ worktrees: Schema.Array(Schema.Unknown) }),
  })
);

const Worktree = Schema.Struct({
  path: Schema.String,
  displayName: Text,
  agents: Schema.optional(Schema.Array(Schema.Unknown)),
});

const Row = Schema.Struct({
  agentType: Schema.String,
  state: Schema.String,
  conversationName: Text,
  displayName: Text,
  hasLivePty: Schema.optional(Schema.NullOr(Schema.Boolean)),
  parentPaneKey: Text,
  stateStartedAt: Schema.optional(Schema.NullOr(Schema.Number)),
  taskTitle: Text,
});

const STATUSES: ReadonlyMap<string, Status> = new Map([
  ["blocked", "waiting"],
  ["waiting", "waiting"],
  ["working", "running"],
  ["done", "idle"],
]);

const AGENTS: ReadonlyMap<string, string> = new Map([["antigravity", "agy"]]);

/** An agent in one of Orca's worktrees. Orca does not say which process it is. */
export interface OrcaAgent extends Said {
  readonly agent: string;
  readonly folder: string;
  /** What Orca calls the worktree. */
  readonly place: string | null;
}

/**
 * The agents Orca runs, by its own command, which signs in to Orca with the token Orca keeps for it.
 * Ask only while an agent runs in Orca, since each answer takes half a second of a core. Orca also
 * tells the prompt and the last message, and this reads neither. On Linux `orca` is a screen reader,
 * so only `orca-ide` is run there.
 */
export const orcaAgents = (data: string) =>
  Effect.gen(function* () {
    const host = yield* Host;
    const own = orcaBin(data);

    const names =
      host.platform === "darwin" ? ["orca-ide", "orca"] : ["orca-ide"];

    const command = (yield* exists(own))
      ? own
      : yield* Effect.flatMap(
          Effect.findFirst(names, (name) => host.which(name)),
          Effect.fromOption
        );

    const { stdout } = yield* host.run([command, "worktree", "ps", "--json"], {
      limitBytes: MOST_ANSWER_BYTES,
      timeoutMs: ASK_MS,
    });

    const { result } = yield* Schema.decodeUnknownEffect(Answer)(stdout);

    return readable(Worktree, result.worktrees).flatMap((worktree) =>
      readable(Row, worktree.agents ?? []).flatMap((row) =>
        row.hasLivePty === false || (row.parentPaneKey ?? null) !== null
          ? []
          : [
              {
                agent: AGENTS.get(row.agentType) ?? row.agentType,
                folder: worktree.path,
                place: worktree.displayName ?? null,
                status: STATUSES.get(row.state) ?? null,
                title:
                  row.conversationName ??
                  row.displayName ??
                  row.taskTitle ??
                  null,
                updatedAt: isoOf(row.stateStartedAt),
              } satisfies OrcaAgent,
            ]
      )
    );
  }).pipe(Effect.catchCause(() => Effect.succeed<readonly OrcaAgent[]>([])));
