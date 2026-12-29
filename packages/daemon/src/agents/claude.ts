import path from "node:path";

import { Effect, FileSystem, Option, Schema } from "effect";

import { isoOf } from "./said.ts";
import type { AgentHome, Said, Status } from "./said.ts";
import type { ProcessHere, ProcessTable } from "./table.ts";

const FILE = /^(?<pid>\d+)\.json$/u;

const T3_CODE = "t3-code";

const Session = Schema.fromJsonString(
  Schema.Struct({
    procStart: Schema.optional(Schema.NullOr(Schema.String)),
    startedAt: Schema.optional(Schema.NullOr(Schema.Number)),
    cwd: Schema.optional(Schema.NullOr(Schema.String)),
    entrypoint: Schema.optional(Schema.NullOr(Schema.String)),
    name: Schema.optional(Schema.NullOr(Schema.String)),
    nameSource: Schema.optional(Schema.NullOr(Schema.String)),
    status: Schema.optional(Schema.NullOr(Schema.String)),
    updatedAt: Schema.optional(Schema.NullOr(Schema.Number)),
    statusUpdatedAt: Schema.optional(Schema.NullOr(Schema.Number)),
  })
);

const STATUSES: ReadonlyMap<string, Status> = new Map([
  ["waiting", "waiting"],
  ["busy", "running"],
  ["idle", "idle"],
]);

/** A Claude Code session whose process runs. */
export interface ClaudeSession extends Said {
  readonly process: ProcessHere;
  readonly folder: string | null;
  readonly account: string | null;
  /** Whether T3 Code runs it, so it is one of T3 Code's threads or its helpers. */
  readonly inT3: boolean;
}

/**
 * The Claude Code sessions that run from `homes`, by the file each writes for its process. Claude
 * Code leaves the file of one that was killed, so a session counts only while the very process that
 * wrote it runs. `userHome` is the folder a derived name would give the user's name away for.
 */
export const claudeSessions = (
  homes: readonly AgentHome[],
  table: ProcessTable,
  userHome: string
) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;

    const sessionsOf = ({ account, dir }: AgentHome) =>
      Effect.gen(function* () {
        const sessions = path.join(dir, "sessions");

        const files = yield* fs
          .readDirectory(sessions)
          .pipe(Effect.orElseSucceed(() => []));

        const live = files.flatMap((file) => {
          const process = table.all.get(Number(FILE.exec(file)?.groups?.pid));

          return process === undefined ? [] : [{ file, process }];
        });

        const read = yield* Effect.forEach(live, ({ file, process }) =>
          fs.readFileString(path.join(sessions, file)).pipe(
            Effect.option,
            Effect.map((text) =>
              Option.match(
                Option.flatMap(text, Schema.decodeUnknownOption(Session)),
                {
                  onNone: () => [],
                  onSome: (session) => [{ process, session }],
                }
              )
            )
          )
        );

        return read.flat().flatMap(({ process, session }) => {
          const wrote = {
            started: session.procStart ?? null,
            startedAt: session.startedAt ?? null,
          };

          if (!table.isSame(process, wrote)) {
            return [];
          }

          const folder = session.cwd ?? null;

          const namesUser =
            session.nameSource === "derived" && folder === userHome;

          return [
            {
              account,
              folder,
              process,
              inT3: session.entrypoint === T3_CODE,
              status: STATUSES.get(session.status ?? "") ?? null,
              title: namesUser ? null : (session.name ?? null),
              updatedAt: isoOf(session.statusUpdatedAt ?? session.updatedAt),
            } satisfies ClaudeSession,
          ];
        });
      });

    return (yield* Effect.forEach(homes, sessionsOf, {
      concurrency: "unbounded",
    })).flat();
  });
