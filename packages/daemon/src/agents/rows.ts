import path from "node:path";

import { Effect, Option } from "effect";

import type { ClaudeSession } from "./claude.ts";
import type { Said } from "./said.ts";
import { above, agentNamed } from "./table.ts";
import type { OwnProcess, ProcessHere, ProcessTable } from "./table.ts";
import { whereOf } from "./where.ts";
import type { Where } from "./where.ts";

const READS_AT_ONCE = 16;

const SERVES: ReadonlySet<string> = new Set([
  "acp",
  "app-server",
  "bg-pty-host",
  "bg-spare",
  "daemon",
  "exec-server",
  "mcp",
  "mcp-server",
  "serve",
]);

/** An agent as far as it is known, with what stays on the machine. */
export interface Row extends Said {
  /** What names it on this machine, which the report carries as a hash. */
  readonly key: string;
  readonly agent: string;
  readonly process: ProcessHere | null;
  readonly app: string | null;
  readonly place: string | null;
  readonly folder: string | null;
  readonly account: string | null;
  readonly block: string | null;
  /**
   * Whether what the agent says of itself is this process's own. Codex names no process, so with two
   * in one folder either could be the other.
   */
  readonly isSure: boolean;
  /** Whether it is a Codex terminal, which shows a thread of Codex's own server. */
  readonly showsThread: boolean;
}

const keyOf = ({ pid, started }: ProcessHere) =>
  ["process", pid, started].join("\n");

const FOLDER_FLAG = /^(?:-C|--cd)(?:=(?<folder>.+))?$/u;

const folderOf = ({ folder, words }: OwnProcess) => {
  const at = words.findIndex((word) => FOLDER_FLAG.test(word));

  const chosen =
    FOLDER_FLAG.exec(words[at] ?? "")?.groups?.folder ??
    (at === -1 ? undefined : words[at + 1]);

  return chosen === undefined || folder === null
    ? folder
    : path.resolve(folder, chosen);
};

const isServer = (words: readonly string[]) =>
  words.slice(1).some((word) => SERVES.has(word));

const isHelper = (
  process: ProcessHere,
  where: Where | null,
  speaks: boolean
) => {
  if (where === null) {
    return false;
  }

  if (process.terminal === null) {
    return !speaks || where.app === "t3";
  }

  return (
    where.app === "t3" &&
    (process.parent === where.process.pid ||
      process.terminal === where.process.terminal)
  );
};

const appOf = ({ terminal }: ProcessHere, where: Where | null) =>
  where?.app ?? (terminal === null ? null : "terminal");

const silent = (
  agent: string,
  process: ProcessHere,
  own: OwnProcess,
  where: Where | null
) =>
  ({
    agent,
    process,
    account: null,
    app: appOf(process, where),
    block: null,
    folder: agent === "codex" ? folderOf(own) : own.folder,
    isSure: true,
    key: keyOf(process),
    place: null,
    showsThread:
      agent === "codex" &&
      process.terminal !== null &&
      !own.words.includes("exec"),
    status: null,
    title: null,
    updatedAt: null,
  }) satisfies Row;

const speaking = (row: Row, session: ClaudeSession) =>
  ({
    ...row,
    account: session.account,
    folder: session.folder ?? row.folder,
    status: session.status,
    title: session.title,
    updatedAt: session.updatedAt,
  }) satisfies Row;

/**
 * A row for each process that is an agent, by its name or because it wrote one of `sessions`. An agent
 * that another agent or an app started for itself is a helper and gets none, and neither does what T3
 * Code runs, whose server is `t3Pid`, or a process that serves other programs.
 */
export const rowsOf = (
  table: ProcessTable,
  sessions: readonly ClaudeSession[],
  t3Pid: number | null
) => {
  const byPid = new Map(sessions.map((each) => [each.process.pid, each]));

  const agents = new Map(
    [...table.all.values()].flatMap((each) => {
      const agent = byPid.has(each.pid) ? "claude" : agentNamed(each);

      return agent === null ? [] : [[each.pid, { agent, process: each }]];
    })
  );

  const isStarted = (process: ProcessHere) =>
    byPid.get(process.pid)?.inT3 === true ||
    above(table, process).some(({ pid }) => agents.has(pid));

  return Effect.map(
    Effect.forEach(
      [...agents.values()].filter(({ process }) => !isStarted(process)),
      ({ agent, process }) =>
        Effect.gen(function* () {
          const session = byPid.get(process.pid);
          const own = Option.getOrNull(yield* table.own(process.pid));
          const speaks = session !== undefined;

          if (own === null || (!speaks && isServer(own.words))) {
            return [];
          }

          const where = yield* whereOf(table, process, t3Pid);

          if (isHelper(process, where, speaks)) {
            return [];
          }

          const row = silent(agent, process, own, where);

          return [speaks ? speaking(row, session) : row];
        }),
      { concurrency: READS_AT_ONCE }
    ),
    (rows) => rows.flat()
  );
};
