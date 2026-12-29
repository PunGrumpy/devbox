import { Host } from "@devbox/machine/host.ts";
import { Effect } from "effect";

import { above } from "./table.ts";
import type { ProcessHere, ProcessTable } from "./table.ts";

const ASK_MS = 1000;

const APPS: readonly (readonly [app: string, named: RegExp])[] = [
  ["t3", /^t3$|\/T3 Code[^/]*\.app\//u],
  ["rex", /^rex$|\/Rex\.app\//u],
  ["herdr", /^herdr$|\/herdr$/u],
  ["orca", /(?:^orca-(?:agents|terminal-h|ide))|(?:\/Orca\.app\/)/u],
  ["tmux", /^tmux(?:$|:)|\/tmux$/u],
  ["zellij", /^zellij$|\/zellij$/u],
  ["screen", /^screen$|\/screen$/iu],
  ["capy", /^capy$|\/capy$/u],
  ["cursor", /^cursor$|\/Cursor\.app\/|\/\.cursor-server\//u],
  ["vscode", /^code$|\/Visual Studio Code\.app\/|\/\.vscode-server\//u],
  ["zed", /^zed(?:-editor)?$|\/Zed\.app\/|\/\.zed_server\//u],
];

const NODE = /^(?:node|MainThread)$/u;

const appCalled = (name: string) =>
  APPS.find(([, named]) => named.test(name))?.[0] ?? null;

/** The app a process runs in, and the process of that app. */
export interface Where {
  readonly app: string;
  readonly process: ProcessHere;
}

/**
 * The app `process` runs in, by the names of the processes it runs under, the nearest first, or null
 * where none is an app devbox knows. An editor's server is a `node`, so its program's path tells it.
 */
export const whereOf = (
  table: ProcessTable,
  process: ProcessHere,
  t3Pid: number | null
) =>
  Effect.gen(function* () {
    for (const each of above(table, process)) {
      const app =
        each.pid === t3Pid
          ? "t3"
          : (appCalled(each.name) ??
            (NODE.test(each.name)
              ? appCalled((yield* table.programOf(each.pid)) ?? "")
              : null));

      if (app !== null) {
        return { app, process: each } satisfies Where;
      }
    }

    return null;
  });

/** The session of the user's own tmux each pane is in, by the pid of the pane's shell. */
export const tmuxSessions = Effect.gen(function* () {
  const host = yield* Host;

  const { code, stdout } = yield* host.run(
    ["tmux", "list-panes", "-a", "-F", "#{pane_pid} #{session_name}"],
    { timeoutMs: ASK_MS }
  );

  return new Map(
    code === 0
      ? stdout.split("\n").flatMap((line) => {
          const found = /^(?<pid>\d+) (?<name>.+)$/u.exec(line)?.groups;

          return found?.name === undefined
            ? []
            : [[Number(found.pid), found.name] as const];
        })
      : []
  );
});
