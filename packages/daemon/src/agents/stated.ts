import path from "node:path";

import type { RexHere } from "@devbox/machine/rex-client.ts";
import type { ProgramState } from "@devbox/machine/vitals.ts";
import { Effect, Option } from "effect";

import type { CodexThread } from "./codex.ts";
import type { HerdrAgent } from "./herdr.ts";
import type { OrcaAgent } from "./orca.ts";
import type { Row } from "./rows.ts";
import type { Said, Status } from "./said.ts";
import { above } from "./table.ts";
import type { ProcessTable } from "./table.ts";

const ELSEWHERE = /^(?:ssh|mosh|mosh-client|et)$/u;

const REX_STATUSES = {
  blocked: "waiting",
  done: "idle",
  failed: "failed",
  idle: "idle",
  working: "running",
} satisfies Record<ProgramState, Status>;

const NOTHING_SAID: Said = { status: null, title: null, updatedAt: null };

const AT_WORK: ReadonlySet<Status> = new Set(["waiting", "running"]);

const saidIn = ({ account, status, title, updatedAt }: CodexThread) => ({
  account,
  status,
  title,
  updatedAt,
});

const inBackground = (thread: CodexThread) =>
  ({
    ...saidIn(thread),
    agent: "codex",
    app: null,
    block: null,
    folder: thread.folder,
    isSure: true,
    key: ["codex", thread.id].join("\n"),
    place: null,
    process: null,
    showsThread: false,
  }) satisfies Row;

/**
 * `rows` with what Codex's server says of its threads, each given to a Codex terminal in its folder.
 * A thread at work that no terminal shows is a row of its own, and one at rest is a closed terminal's.
 */
export const withThreads = (
  rows: readonly Row[],
  threads: readonly CodexThread[]
) => {
  const shown = new Set<CodexThread>();

  const showing = [
    ...Map.groupBy(
      rows.filter(({ showsThread }) => showsThread),
      ({ folder }) => folder
    ),
  ].flatMap(([folder, terminals]) => {
    const theirs = threads.filter((thread) => thread.folder === folder);
    const isSure = terminals.length === 1;
    const apps = new Set(terminals.map(({ app }) => app));

    return terminals.map((row, i) => {
      const thread = theirs[i];

      if (thread === undefined) {
        return row;
      }

      shown.add(thread);

      return {
        ...row,
        ...saidIn(thread),
        isSure,
        app: apps.size === 1 ? row.app : null,
      } satisfies Row;
    });
  });

  return [
    ...rows.filter(({ showsThread }) => !showsThread),
    ...showing,
    ...threads.flatMap((thread) =>
      !shown.has(thread) && AT_WORK.has(thread.status)
        ? [inBackground(thread)]
        : []
    ),
  ];
};

interface Stated {
  readonly app: string;
  readonly place: string | null;
  readonly said: Said;
}

const statedBy = (row: Row, { app, place, said }: Stated) => {
  const own = row.isSure ? row : NOTHING_SAID;
  const status = said.status ?? own.status;

  return {
    ...row,
    app,
    place,
    status,
    isSure: true,
    title: said.title ?? own.title,
    updatedAt: said.updatedAt ?? (status === own.status ? own.updatedAt : null),
  } satisfies Row;
};

/**
 * `rows` with what herdr says of each, found by the processes in front in its panes. An agent that only
 * herdr knows is a row of its own, unless it runs on another machine.
 */
export const withHerdr = (
  rows: readonly Row[],
  agents: readonly HerdrAgent[],
  table: ProcessTable
) =>
  Effect.gen(function* () {
    const stated = new Map<Row, Row>();
    const alone: Row[] = [];

    for (const each of agents) {
      const { agent, folder, key, pids, place } = each;
      const front = new Set(pids);
      const by = { place, app: "herdr", said: each };

      const row = rows.find(
        ({ process }) =>
          process !== null &&
          [process, ...above(table, process)].some(({ pid }) => front.has(pid))
      );

      if (row !== undefined) {
        stated.set(row, statedBy(row, by));
        continue;
      }

      const process = pids
        .flatMap((pid) => table.all.get(pid) ?? [])
        .find(({ name }) => !ELSEWHERE.test(path.basename(name)));

      if (
        process !== undefined &&
        Option.isSome(yield* table.own(process.pid))
      ) {
        alone.push({
          ...NOTHING_SAID,
          agent,
          folder,
          place,
          process,
          account: null,
          app: "herdr",
          block: null,
          isSure: true,
          key: ["herdr", key].join("\n"),
          showsThread: false,
          status: each.status,
          title: each.title,
        });
      }
    }

    return [...rows.map((row) => stated.get(row) ?? row), ...alone];
  });

const isIn = (folder: string | null, worktree: string) =>
  folder === worktree || folder?.startsWith(`${worktree}/`) === true;

/**
 * `rows` with what Orca says of each. Orca names no process, so a row is found by its worktree and by
 * which agent it is, the deepest worktree first.
 */
export const withOrca = (
  rows: readonly Row[],
  agents: readonly OrcaAgent[]
) => {
  const stated = new Map<Row, Row>();

  const groups = Map.groupBy(agents, ({ agent, folder }) =>
    [folder, agent].join("\n")
  );

  for (const group of [...groups.values()].toSorted(
    ([a], [b]) => (b?.folder.length ?? 0) - (a?.folder.length ?? 0)
  )) {
    const theirs = rows.filter(
      (row) =>
        row.app === "orca" &&
        !stated.has(row) &&
        row.agent === group[0]?.agent &&
        isIn(row.folder, group[0].folder)
    );

    const isSure = theirs.length === 1 && group.length === 1;

    for (const [i, row] of theirs.entries()) {
      const said = group[i];

      if (said !== undefined) {
        stated.set(
          row,
          statedBy(
            { ...row, isSure: isSure && row.isSure },
            { said, app: "orca", place: said.place }
          )
        );
      }
    }
  }

  return rows.map((row) => stated.get(row) ?? row);
};

/** `rows` with the state and the session Rex gives the terminal each runs in. */
export const withRex = (
  rows: readonly Row[],
  { blocks, rex }: RexHere,
  table: ProcessTable
) => {
  const programs = new Map(
    rex.sessions.flatMap(({ label, programs: some }) =>
      some.map((program) => [program.block, { label, program }] as const)
    )
  );

  return rows.map((row) => {
    const block =
      row.process === null
        ? undefined
        : [row.process, ...above(table, row.process)]
            .map(({ pid }) => blocks.get(pid))
            .find((each) => each !== undefined);

    const found = programs.get(block);

    if (block === undefined || found === undefined) {
      return row;
    }

    const { label, program } = found;

    const status =
      program.status === null ? null : REX_STATUSES[program.status];

    return row.isSure || status !== null
      ? ({
          ...statedBy(row, {
            app: "rex",
            place: label,
            said: { ...NOTHING_SAID, status },
          }),
          block,
        } satisfies Row)
      : row;
  });
};

/** `rows` with the tmux session each is in. */
export const withTmux = (
  rows: readonly Row[],
  sessions: ReadonlyMap<number, string>,
  table: ProcessTable
) =>
  rows.map((row) =>
    row.app === "tmux" && row.isSure && row.process !== null
      ? ({
          ...row,
          place:
            [row.process, ...above(table, row.process)]
              .map(({ pid }) => sessions.get(pid))
              .find((each) => each !== undefined) ?? null,
        } satisfies Row)
      : row
  );
